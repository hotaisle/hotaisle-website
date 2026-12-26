import type { FitSelection } from '@/lib/fit-analytics.ts';
import type { ModelPage } from '@/lib/fit-catalog.ts';
import {
	cloudInitStart,
	cloudInitUsage,
	FIT_ORIGIN,
	modelCloudInitPath,
	REMOTE_CODE_START,
	recipeCloudInitPath,
	supportsCloudInit,
} from '@/lib/fit-cloud-init.ts';
import type { FitModel } from '@/lib/fit-models.ts';
import {
	MODEL_REFRESH_MESSAGE,
	MODEL_REVISION,
	presetModel,
	repositoryId,
} from '@/lib/fit-models.ts';
import { demoLink } from '@/lib/inference-recipes.ts';
import type { FitEstimate, FitSettings } from '@/lib/model-fit.ts';
import { contextOptions, DEFAULT_CONTEXT, estimateFit, formatGB } from '@/lib/model-fit.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import {
	nodeLabel,
	parseRecipeURL,
	recipeRuntime,
	recipeSummary,
	SGLANG_BROWSE,
	VLLM_BROWSE,
} from '@/lib/serving-recipes.ts';
import { renderParameters, setupHint } from '@/scripts/command-parameters.ts';
import { renderInstruction } from '@/scripts/copy-command.ts';
import { initializeFitAnalytics } from '@/scripts/fit-analytics.ts';

const RATE_LIMIT = 'Too many attempts. Wait a minute and try again.';
const LOOKUP_FAILURE = 'Hugging Face is unavailable. Try again or select a preset.';
const RECIPE_FAILURE = 'We couldn’t load this recipe. Try again later.';
const LOOKUP_ERRORS = new Set([RATE_LIMIT, LOOKUP_FAILURE, RECIPE_FAILURE, MODEL_REFRESH_MESSAGE]);
const INVALID_ID =
	'Paste a Hugging Face model ID or URL, a vLLM recipe or an SGLang Cookbook link.';
const BROWSE_HELP = 'Open a model in the catalog, select MI300X and paste the model page URL here.';
const COOKBOOK_HELP =
	'Search for “mi300x” in the SGLang Cookbook, open a model and paste its URL here.';
const CUSTOM_MODEL_HASH = '#serving-recipes';
const DIRECTORY_SUFFIX = /\/?(?:[?#].*)?$/u;
type Selection = FitModel | ServingRecipe;
const MEMORY_KEYS = ['weights', 'cache', 'reserve', 'remaining'] as const;
const DIMENSIONS = [
	'headDim',
	'heads',
	'hidden',
	'kvHeads',
	'layers',
	'maxContext',
	'vocab',
] as const;

const positiveInteger = (value: unknown) =>
	typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

function lookupHelp(input: string) {
	if (input.replace(DIRECTORY_SUFFIX, '') === SGLANG_BROWSE) {
		return COOKBOOK_HELP;
	}
	return input === VLLM_BROWSE ? BROWSE_HELP : INVALID_ID;
}

function isLookupModel(model: Partial<FitModel> | undefined, id: string): model is FitModel {
	if (
		typeof model?.id !== 'string' ||
		model.id.toLowerCase() !== id.toLowerCase() ||
		typeof model.revision !== 'string' ||
		!MODEL_REVISION.test(model.revision) ||
		typeof model.tied !== 'boolean' ||
		!DIMENSIONS.every((key) => positiveInteger(model[key]))
	) {
		return false;
	}
	if (model.checkpoint === undefined) {
		return 'parameters' in model && positiveInteger(model.parameters);
	}
	const { checkpoint } = model;
	if (!positiveInteger(checkpoint?.bytes) || typeof checkpoint.precision !== 'string') {
		return false;
	}
	const { hybrid, mlaBytesPerTokenPerGpu } = checkpoint;
	if (mlaBytesPerTokenPerGpu !== undefined) {
		return hybrid === undefined && positiveInteger(mlaBytesPerTokenPerGpu);
	}
	return (
		hybrid === undefined ||
		(positiveInteger(hybrid?.bytesPerTokenPerGpu) &&
			positiveInteger(hybrid.stateBytesPerRequest) &&
			positiveInteger(hybrid.stateHeads))
	);
}

function element<T extends HTMLElement = HTMLElement>(doc: Document, id: string): T {
	const node = doc.querySelector<T>(`#fit-${id}`);
	if (!node) {
		throw new Error(`Missing model calculator element: ${id}`);
	}
	return node;
}

function renderMemory(doc: Document, fit: FitEstimate) {
	const used = fit.weights + fit.cache + fit.reserve;
	element(doc, 'total').textContent = `${formatGB(used)} of ${fit.capacity} GB`;
	// When the model overflows, the bar scales to demand but percentages still refer to hardware.
	const scale = Math.max(fit.capacity, used);
	for (const key of MEMORY_KEYS) {
		const amount = formatGB(fit[key]);
		element(doc, `value-${key}`).textContent = amount;
		const bar = element(doc, `bar-${key}`);
		bar.hidden = fit[key] <= 0;
		if (bar.hidden) {
			continue;
		}
		bar.style.width = `${(100 * fit[key]) / scale}%`;
		const share = (100 * fit[key]) / fit.capacity;
		element(doc, `detail-${key}`).textContent =
			`${amount} · ${share < 0.05 ? '<0.1' : share.toFixed(1)}% of ${fit.capacity} GB`;
	}
	element(doc, 'label-remaining').textContent = fit.remaining < 0 ? 'Short by' : 'Headroom';
	element(doc, 'value-remaining').classList.toggle('text-destructive', fit.remaining < 0);
}

function renderCommand(
	doc: Document,
	id: string,
	command: string,
	tool: ServingRecipe['engine'] | 'curl' | 'vLLM Router'
) {
	const button = element(doc, `${id}-copy`);
	const code = element(doc, id);
	// Server-rendered commands already have copy text but no interactive parameters.
	if (button.dataset.copyCommandText === command && code.firstElementChild) {
		return;
	}
	renderParameters(code, element(doc, `${id}-hints`), command, tool);
	button.dataset.copyCommandText = command;
	delete button.dataset.copyStatus;
	button.textContent = 'Copy';
}

function renderCloudInit(
	doc: Document,
	path: string | undefined,
	checkpoint: string,
	gpus: number | null,
	manualSetup?: string,
	node?: number
) {
	const section = element<HTMLDetailsElement>(doc, 'cloud-init');
	const button = element<HTMLButtonElement>(doc, 'cloud-copy');
	const view = element<HTMLAnchorElement>(doc, 'cloud-view');
	const download = element<HTMLAnchorElement>(doc, 'cloud-download');
	section.hidden = !(path && supportsCloudInit(gpus));
	if (section.hidden || !path) {
		section.open = false;
		view.removeAttribute('href');
		download.removeAttribute('href');
		delete button.dataset.copyCommandText;
		element(doc, 'cloud-use').textContent = '';
		element(doc, 'cloud-start').textContent = '';
		return;
	}
	view.href = path;
	download.href = path;
	const rank = node === undefined ? '' : `-node-${node}`;
	download.download = `${checkpoint.split('/')[1]}${rank}.yaml`;
	button.dataset.copyCommandText = `${FIT_ORIGIN}${path}`;
	delete button.dataset.copyStatus;
	const feedback = button.querySelector('[data-copy-feedback]');
	if (feedback) {
		feedback.textContent = '';
	}
	element(doc, 'cloud-use').textContent = cloudInitUsage();
	const start = element(doc, 'cloud-start');
	if (node === undefined) {
		renderInstruction(start, manualSetup ?? cloudInitStart(presetModel(checkpoint)?.gated));
		return;
	}
	const role = node ? 'worker 1' : 'the head node';
	renderInstruction(
		start,
		`This file is for ${role}. Select each machine above to get both files. On a private network, run \`sudo hotaisle-fit\` on each machine and enter the head IP and local interface.`
	);
}

function renderTitle(doc: Document, { label, gpus }: FitEstimate['title']) {
	const prefix = element(doc, 'title-label');
	const hardware = element(doc, 'hardware');
	if (prefix.textContent !== label) {
		prefix.textContent = label;
	}
	if (hardware.firstElementChild?.textContent === gpus?.toString()) {
		return;
	}
	if (gpus === null) {
		hardware.replaceChildren();
		return;
	}
	const count = doc.createElement('strong');
	count.className = 'fit-count-changed';
	count.textContent = String(gpus);
	hardware.replaceChildren(' ', count, ' × MI300X');
}

function renderResult(doc: Document, model: FitModel, settings: FitSettings) {
	const fit = estimateFit(model, settings);
	renderTitle(doc, fit.title);
	element(doc, 'terms').textContent = fit.terms;
	element(doc, 'rate').textContent = fit.rate;
	element(doc, 'launch').hidden = !fit.command;
	element(doc, 'actions').hidden = !fit.command;
	const preset = fit.command && presetModel(model.id);
	renderCloudInit(
		doc,
		preset ? modelCloudInitPath(preset, settings) : undefined,
		model.id,
		fit.gpus
	);
	element(doc, 'contact').hidden = fit.remaining >= 0;
	element(doc, 'estimate-note').textContent = fit.estimateNote;
	element(doc, 'launch-summary').textContent = `View ${fit.engineName} launch commands`;
	element(doc, 'command-label').textContent = `Start ${fit.engineName}`;
	element(doc, 'instructions').textContent = fit.instructions;
	renderInstruction(element(doc, 'launch-note'), fit.launchNote);
	renderCommand(doc, 'command', fit.command, fit.engineName);
	renderCommand(doc, 'check', fit.checkCommand, 'curl');
	element(doc, 'gated').hidden = !model.gated;
	renderMemory(doc, fit);
	return fit;
}

function post(site: Window, form: HTMLFormElement, data: Record<string, unknown>) {
	return site.fetch(form.action, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		mode: 'same-origin',
		redirect: 'error',
		referrerPolicy: 'origin',
		body: JSON.stringify(data),
		signal: AbortSignal.timeout(20_000),
	});
}

async function lookupModel(
	site: Window,
	form: HTMLFormElement,
	id: string,
	example: boolean,
	page?: URL
): Promise<Selection | string> {
	const preset = !page && presetModel(id);
	if (preset) {
		return preset;
	}
	const failure = page ? RECIPE_FAILURE : LOOKUP_FAILURE;
	try {
		const lookup = page
			? { recipe: page.href, example }
			: { model: id, supportsCheckpoints: true, supportsMla: true };
		const response = await post(site, form, lookup);
		if (response.status === 429) {
			return RATE_LIMIT;
		}
		if (response.status === 422) {
			const { error } = await response.json();
			return typeof error === 'string' ? error : failure;
		}
		if (response.ok) {
			const { model, recipe }: { model?: Partial<FitModel>; recipe?: ServingRecipe } =
				await response.json();
			if (page) {
				return recipe?.commands?.length &&
					recipe.checkpoint &&
					recipe.checkCommand &&
					recipe.engine &&
					recipe.source
					? recipe
					: MODEL_REFRESH_MESSAGE;
			}
			return isLookupModel(model, id) ? model : MODEL_REFRESH_MESSAGE;
		}
	} catch {
		return failure;
	}
	return failure;
}

function legacyModel(hash: string) {
	if (hash === CUSTOM_MODEL_HASH) {
		return '';
	}
	if (hash.startsWith('#model=')) {
		return new URLSearchParams(hash.slice(1)).get('model') || null;
	}
	return null;
}

function saveModel(site: Window, menu: HTMLSelectElement) {
	const id = menu.options[menu.selectedIndex]?.dataset.model;
	if (!id) {
		return;
	}
	const url = new URL(site.location.href);
	url.searchParams.set('model', id);
	if (legacyModel(url.hash) !== null) {
		url.hash = '';
	}
	site.history.replaceState(site.history.state, '', url.href);
}

function restoreModel(site: Window, menu: HTMLSelectElement) {
	const { hash, search } = site.location;
	const id = new URLSearchParams(search).get('model');
	const legacy = legacyModel(hash);
	menu.value = menu.querySelector('option[selected]')?.getAttribute('value') ?? menu.value;
	if (id === null && legacy === null) {
		return;
	}
	// Only a known picker option can trigger a lookup from a shared link.
	for (const option of menu.options) {
		const matches = id === null ? option.value === legacy : option.dataset.model === id;
		if (matches) {
			menu.value = option.value;
			if (legacy !== null) {
				saveModel(site, menu);
			}
			return;
		}
	}
}

function setupModelPicker(
	doc: Document,
	site: Window,
	analytics: ReturnType<typeof initializeFitAnalytics>,
	select: (value?: Selection, selection?: FitSelection) => void
) {
	const menu = element<HTMLSelectElement>(doc, 'model');
	const recipes: ModelPage['recipes'] = menu.dataset.recipes
		? JSON.parse(menu.dataset.recipes)
		: [];
	const configurations = doc.querySelector<HTMLFieldSetElement>('#fit-configuration');
	const options = configurations?.querySelectorAll('input');
	const paste = element<HTMLButtonElement>(doc, 'paste');
	const form = element<HTMLFormElement>(doc, 'lookup');
	const repo = element<HTMLInputElement>(doc, 'repo');
	const status = element(doc, 'lookup-status');
	const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
	let version = 0;
	const clear = (selection?: FitSelection, recipe?: ServingRecipe) => {
		version += 1;
		status.textContent = '';
		repo.setAttribute('aria-invalid', 'false');
		repo.removeAttribute('aria-describedby');
		if (button) {
			button.disabled = false;
		}
		if (configurations && options) {
			let matched = false;
			for (const option of options) {
				option.checked = option.value === menu.value;
				matched ||= option.checked;
			}
			configurations.hidden = !matched;
		}
		select(recipe ?? presetModel(menu.value), selection);
	};
	const localRecipe = () => recipes.find(({ selection }) => selection === menu.value);
	const choose = (userSelected = false) => {
		if (userSelected) {
			saveModel(site, menu);
		}
		const featured = URL.canParse(menu.value);
		form.hidden = !!menu.value && !featured;
		paste.hidden = !form.hidden;
		const local = localRecipe();
		const source = local ? 'recipe' : 'preset';
		clear(userSelected ? source : undefined, local?.recipe);
		if (featured) {
			repo.value = menu.value;
			if (!local) {
				form.requestSubmit();
			}
		} else if (!form.hidden) {
			repo.focus();
		}
	};
	const editModel = () => {
		if (!menu.value) {
			clear();
			return;
		}
		menu.value = '';
		choose(true);
	};
	paste.addEventListener('click', editModel);
	repo.addEventListener('input', editModel);
	menu.addEventListener('change', () => choose(true));
	for (const option of options ?? []) {
		option.addEventListener('change', () => {
			menu.value = option.value;
			choose(true);
		});
	}
	const invalid = (message: string) => {
		repo.setAttribute('aria-invalid', 'true');
		repo.setAttribute('aria-describedby', status.id);
		status.textContent = message;
	};
	const showError = (message: string) => {
		if (LOOKUP_ERRORS.has(message)) {
			status.textContent = message;
		} else {
			invalid(message);
		}
	};
	repo.addEventListener('invalid', () => {
		analytics.lookup('unknown', 'invalid');
		invalid(INVALID_ID);
	});
	form.addEventListener('submit', async (event) => {
		event.preventDefault();
		if (!button || button.disabled) {
			return;
		}
		const input = repo.value.trim();
		const recipe = parseRecipeURL(input);
		const id = recipe?.id ?? repositoryId(input);
		if (!id) {
			analytics.lookup('unknown', 'invalid');
			invalid(lookupHelp(input));
			repo.focus();
			return;
		}
		if (localRecipe()) {
			choose(true);
			return;
		}
		clear();
		const current = version;
		button.disabled = true;
		status.textContent = recipe ? `Loading ${recipe.engine} recipe…` : 'Loading model details…';
		const source = recipe ? 'recipe' : 'hugging_face';
		analytics.lookup(source, 'started');
		// A pinned boot file is keyed by recipe ID, not by SGLang variant.
		const example = menu.value === input && !recipe?.page.hash;
		const result = await lookupModel(site, form, id, example, recipe?.page);
		if (current !== version) {
			return;
		}
		button.disabled = false;
		if (typeof result === 'string') {
			analytics.lookup(source, result === RATE_LIMIT ? 'rate_limited' : 'error');
			showError(result);
			return;
		}
		status.textContent = '';
		analytics.lookup(source, 'success');
		select(result, source);
	});
	restoreModel(site, menu);
	choose();
}

function setChoice(doc: Document, name: string, value?: string) {
	const fixed = element(doc, `${name}-fixed`);
	element(doc, `${name}-options`).hidden = !!value;
	fixed.hidden = !value;
	fixed.textContent = value ?? '';
}

function setupModelOptions(doc: Document) {
	const weightNote = element(doc, 'weight-note');
	const cacheNote = element(doc, 'cache-note');
	const defaultWeightNote = weightNote.textContent;
	const defaultCacheNote = cacheNote.textContent;
	const cacheLabel = element(doc, 'label-cache');
	const cacheHintLabel = element(doc, 'hint-label-cache');
	return (model?: FitModel) => {
		const checkpoint = model?.checkpoint;
		if (model?.checkpoint) {
			const card = element<HTMLAnchorElement>(doc, 'model-card');
			card.href = `https://huggingface.co/${model.id}`;
		}
		element(doc, 'engine').hidden = !!checkpoint && !checkpoint.sglang;
		setChoice(doc, 'engine', checkpoint?.sglang ? 'SGLang' : undefined);
		setChoice(doc, 'precision', checkpoint?.precision);
		element(doc, 'estimate-only').hidden = !checkpoint;
		weightNote.textContent = checkpoint
			? 'We use the published safetensors file sizes. Unpacking weights may require more memory.'
			: defaultWeightNote;
		cacheLabel.textContent = checkpoint?.hybrid ? 'Cache and state' : 'KV cache';
		cacheHintLabel.textContent = cacheLabel.textContent;
		if (checkpoint?.mlaBytesPerTokenPerGpu) {
			cacheNote.textContent =
				'Each GPU holds a copy of the compressed BF16 KV cache. We count FP8 index keys only for layers that build their own index, as in SGLang. Speculative decoding is excluded.';
		} else if (checkpoint?.hybrid) {
			cacheNote.textContent =
				'For text only, we count the FP8 keys, values and index per token, plus recurrent state per request. Images and speculative decoding are excluded.';
		} else {
			cacheNote.textContent = defaultCacheNote;
		}
	};
}

function renderRecipe(doc: Document, recipe: ServingRecipe) {
	const { commands, engine, gpus } = recipe;
	const cluster = commands.length > 1;
	const { title, rate, terms, checkLabel } = recipeSummary(recipe);
	renderTitle(doc, title);
	element(doc, 'recipe-heading').textContent = `Run the ${engine} recipe`;
	const start = `Start ${engine}`;
	const note = element(doc, 'recipe-note');
	renderInstruction(note, recipe.note ?? '');
	note.hidden = !recipe.note;
	element(doc, 'rate').textContent = rate;
	element(doc, 'terms').textContent = terms;
	element<HTMLAnchorElement>(doc, 'source').href = recipe.source;
	element(doc, 'trust').hidden = !recipe.trustRemoteCode;
	element(doc, 'recipe-gated').hidden = !presetModel(recipe.checkpoint)?.gated;
	element(doc, 'cluster').hidden = !cluster;
	element(doc, 'runtime').textContent = recipeRuntime(recipe);
	const node = element<HTMLSelectElement>(doc, 'node');
	element(doc, 'node-picker').hidden = !cluster;
	node.replaceChildren(
		...commands.map((_, index) => {
			const option = doc.createElement('option');
			option.textContent = nodeLabel(index);
			option.value = String(index);
			return option;
		})
	);
	node.selectedIndex = 0;
	const showMachine = () => {
		const index = node.selectedIndex;
		element(doc, 'serve-label').textContent = cluster
			? `${node.options[index].textContent} · ${start}`
			: start;
		renderCommand(doc, 'serve', commands[index], engine);
		renderCloudInit(
			doc,
			recipe.example && recipeCloudInitPath(recipe.example, index),
			recipe.checkpoint,
			gpus,
			recipe.sourceSetup ?? (recipe.trustRemoteCode ? REMOTE_CODE_START : undefined),
			cluster ? index : undefined
		);
	};
	node.onchange = showMachine;
	element(doc, 'verify-label').textContent = checkLabel;
	showMachine();
	element(doc, 'router-setup').hidden = !recipe.routerCommand;
	if (recipe.routerCommand) {
		renderCommand(doc, 'router', recipe.routerCommand, 'vLLM Router');
	}
	renderCommand(doc, 'verify', recipe.checkCommand, 'curl');
}

function showCheckpoint(doc: Document, model?: Selection) {
	const checkpoint = model && 'commands' in model ? model.checkpoint : model?.id;
	const heading = doc.querySelector('#fit-heading');
	if (heading) {
		heading.textContent = checkpoint?.split('/')[1] ?? 'Inference';
	}
	if (checkpoint) {
		const name = element<HTMLAnchorElement>(doc, 'name');
		name.textContent = checkpoint;
		name.href = `https://huggingface.co/${checkpoint}`;
	}
}

export function initializeModelFit(doc: Document) {
	const calculator = doc.querySelector<HTMLElement>('[data-fit-calculator]');
	const site = doc.defaultView;
	if (!(calculator && site) || calculator.dataset.ready) {
		return;
	}
	const context = element<HTMLSelectElement>(doc, 'context');
	const sequences = element<HTMLInputElement>(doc, 'sequences');
	const fp8 = element<HTMLInputElement>(doc, 'fp8');
	const sglang = element<HTMLInputElement>(doc, 'sglang');
	context.value = String(DEFAULT_CONTEXT);
	const updateOptions = setupModelOptions(doc);
	const triggers = calculator.querySelectorAll<HTMLButtonElement>('button[popovertarget]');
	for (const trigger of triggers) {
		const hint = doc.querySelector<HTMLElement>(`#${trigger.getAttribute('popovertarget')}`);
		if (hint) {
			setupHint(trigger, hint);
		}
	}
	const analytics = initializeFitAnalytics(calculator, site);
	let selected: FitModel | undefined;
	let latest: { fit: FitEstimate; engine: FitSettings['engine'] } | undefined;
	const recordResult = (selectedEngine = false) => {
		if (latest) {
			analytics.result(latest.fit, latest.engine, selectedEngine);
		}
	};
	const render = () => {
		latest = undefined;
		element(doc, 'count').textContent = sequences.value;
		element(doc, 'result').hidden = !selected;
		element(doc, 'wait').hidden = !!selected;
		if (!selected) {
			return;
		}
		const { checkpoint } = selected;
		const useSglang = checkpoint ? !!checkpoint.sglang : sglang.checked;
		const useFp8 = checkpoint ? !!checkpoint.sglang : fp8.checked;
		const settings: FitSettings = {
			engine: useSglang ? 'sglang' : 'vllm',
			precision: useFp8 ? 'fp8' : 'bf16',
			context: Number(context.value),
			sequences: Number(sequences.value),
		};
		latest = { fit: renderResult(doc, selected, settings), engine: settings.engine };
	};
	setupModelPicker(doc, site, analytics, (model, selection) => {
		if (model && selection) {
			analytics.select(selection);
		}
		showCheckpoint(doc, model);
		const isRecipe = !!model && 'commands' in model;
		element(doc, 'recipe').hidden = !isRecipe;
		element(doc, 'recipe-instructions').hidden = !isRecipe;
		element(doc, 'settings').hidden = isRecipe;
		element(doc, 'estimate').hidden = isRecipe;
		selected = isRecipe ? undefined : model;
		const demo = demoLink(selected?.id);
		element<HTMLAnchorElement>(doc, 'demo').href = demo.href;
		element(doc, 'demo-name').textContent = demo.label;
		if (isRecipe) {
			element(doc, 'actions').hidden = true;
			latest = undefined;
			element(doc, 'result').hidden = false;
			element(doc, 'wait').hidden = true;
			renderRecipe(doc, model);
			return;
		}
		updateOptions(model);
		if (model) {
			const previous = Number(context.value) || DEFAULT_CONTEXT;
			const sizes = contextOptions(model);
			context.replaceChildren(
				...sizes.map((size) => {
					const option = doc.createElement('option');
					option.textContent = `${size.toLocaleString('en-US')} tokens`;
					option.value = String(size);
					return option;
				})
			);
			context.value = String(
				sizes.includes(previous) ? previous : Math.min(DEFAULT_CONTEXT, model.maxContext)
			);
		}
		render();
		// Don't count the initial render as a user selection.
		if (selection) {
			recordResult();
		}
	});
	const fields = [sglang, element(doc, 'vllm'), fp8, element(doc, 'bf16'), context, sequences];
	for (const field of fields) {
		field.addEventListener('input', render);
		// Range inputs render continuously. Only count the committed setting.
		field.addEventListener('change', () =>
			recordResult(field === sglang || field.id === 'fit-vllm')
		);
	}
	calculator.dataset.ready = 'true';
	calculator.removeAttribute('inert');
}
