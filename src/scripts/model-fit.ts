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
	FIT_MODELS,
	MODEL_REFRESH_MESSAGE,
	MODEL_REVISION,
	presetModel,
	repositoryId,
} from '@/lib/fit-models.ts';
import { demoLink, MACHINE_SETUP } from '@/lib/inference-recipes.ts';
import { inlineCode } from '@/lib/inline-code.ts';
import type { FitEstimate, FitSettings } from '@/lib/model-fit.ts';
import {
	contextOptions,
	DEFAULT_CONTEXT,
	estimateFit,
	formatGB,
	mi300xRental,
} from '@/lib/model-fit.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import { parseRecipeURL, SGLANG_BROWSE, VLLM_BROWSE } from '@/lib/serving-recipes.ts';
import { addInlineCopy } from '@/scripts/copy-command.ts';
import { trackSiteEvent } from '@/scripts/site-analytics.ts';

const SEND_SUCCESS = 'Setup sent. Check your inbox for the configuration and commands.';
const SEND_FAILURE = 'We couldn’t confirm delivery. Try again or copy the commands above.';
const RATE_LIMIT = 'Too many attempts. Wait a minute and try again.';
const LOOKUP_FAILURE = 'Hugging Face is unavailable. Try again or select a preset.';
const RECIPE_FAILURE = 'We couldn’t load this recipe. Try again later.';
const LOOKUP_ERRORS = new Set([RATE_LIMIT, LOOKUP_FAILURE, RECIPE_FAILURE, MODEL_REFRESH_MESSAGE]);
const INVALID_ID =
	'Paste a Hugging Face model ID or URL, a vLLM recipe or an SGLang Cookbook link.';
const BROWSE_HELP = 'Open a model in the catalog, select MI300X and paste the model page URL here.';
const COOKBOOK_HELP =
	'Search for “mi300x” in the SGLang Cookbook, open a model and paste its URL here.';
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

function setupMemoryHints(doc: Document) {
	for (const key of MEMORY_KEYS) {
		const bar = element(doc, `bar-${key}`);
		const hint = element(doc, `hint-${key}`);
		hint.addEventListener('beforetoggle', ({ newState }) => {
			// Browsers without hint support treat it as manual, disabling light dismiss.
			if (newState === 'open' && hint.popover === 'manual') {
				hint.popover = 'auto';
			}
		});
		hint.addEventListener('toggle', ({ newState }) => {
			bar.setAttribute('aria-expanded', String(newState === 'open'));
		});
	}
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

function renderCommand(doc: Document, id: string, command: string) {
	const button = element(doc, `${id}-copy`);
	if (button.dataset.copyCommandText === command) {
		return;
	}
	element(doc, id).textContent = command;
	button.dataset.copyCommandText = command;
	delete button.dataset.copyStatus;
	button.textContent = 'Copy';
}

function renderInstruction(target: HTMLElement, text: string) {
	if (!text.includes('`')) {
		target.textContent = text;
		return;
	}
	const parts = inlineCode(text, (command) => {
		const code = target.ownerDocument.createElement('code');
		code.textContent = command;
		addInlineCopy(code);
		return code;
	});
	target.replaceChildren(...parts);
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
	element(doc, 'name').textContent = model.id;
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
	element(doc, 'email-label').textContent =
		`Email me this setup and the ${fit.engineName} commands`;
	element(doc, 'instructions').textContent = fit.instructions;
	renderInstruction(element(doc, 'launch-note'), fit.launchNote);
	renderCommand(doc, 'command', fit.command);
	renderCommand(doc, 'check', fit.checkCommand);
	element(doc, 'gated').hidden = !model.gated;
	renderMemory(doc, fit);
	return preset ? { model: preset.id, revision: preset.revision, ...settings } : null;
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

async function sendSetup(site: Window, form: HTMLFormElement, data: Record<string, unknown>) {
	try {
		const response = await post(site, form, data);
		if (response.status === 429) {
			return RATE_LIMIT;
		}
		if (response.status === 409) {
			return 'The model changed or is unavailable. Reload the model before sending.';
		}
		if (response.status === 400) {
			return 'Check your email address and model settings.';
		}
		const result: unknown = await response.json();
		if (
			response.ok &&
			typeof result === 'object' &&
			result &&
			'accepted' in result &&
			result.accepted === true
		) {
			return null;
		}
	} catch {
		return SEND_FAILURE;
	}
	return SEND_FAILURE;
}

function setupEmail(doc: Document, site: Window) {
	const form = element<HTMLFormElement>(doc, 'email-form');
	const email = element<HTMLInputElement>(doc, 'email');
	const fax = element<HTMLInputElement>(doc, 'fax');
	const status = element(doc, 'email-status');
	const button = form.querySelector('button');
	let setup: ReturnType<typeof renderResult> = null;
	let pending = false;
	const setStatus = (message: string, success = false) => {
		status.toggleAttribute('data-success', success);
		status.textContent = message;
	};
	const reset = () => {
		setStatus('');
		if (button) {
			button.disabled = pending;
		}
	};
	email.addEventListener('input', () => {
		email.setAttribute('aria-invalid', 'false');
		email.setAttribute('aria-describedby', 'fit-email-help');
		reset();
	});
	email.addEventListener('invalid', () => {
		email.setAttribute('aria-invalid', 'true');
		email.setAttribute('aria-describedby', 'fit-email-help fit-email-status');
		setStatus('Enter an email address like you@example.com.');
	});
	form.addEventListener('submit', async (event) => {
		event.preventDefault();
		if (!(setup && button) || button.disabled || pending || !form.reportValidity()) {
			return;
		}
		const selected = setup;
		pending = true;
		button.disabled = true;
		email.readOnly = true;
		setStatus('Sending your setup…');
		const error = await sendSetup(site, form, {
			...selected,
			email: email.value.trim(),
			fax: fax.value,
		});
		pending = false;
		email.readOnly = false;
		button.disabled = selected === setup && !error;
		if (!error) {
			trackSiteEvent(site, {
				name: 'model_fit_email_sent',
				placement: site.location.pathname === '/' ? 'home' : 'will_it_fit',
			});
		}
		if (selected === setup) {
			setStatus(error ?? SEND_SUCCESS, !error);
		}
	});
	return (next: typeof setup) => {
		setup = next;
		form.hidden = !next;
		reset();
	};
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

function setupModelPicker(doc: Document, site: Window, select: (value?: Selection) => void) {
	const menu = element<HTMLSelectElement>(doc, 'model');
	const paste = element<HTMLButtonElement>(doc, 'paste');
	const form = element<HTMLFormElement>(doc, 'lookup');
	const repo = element<HTMLInputElement>(doc, 'repo');
	const status = element(doc, 'lookup-status');
	const button = form.querySelector('button');
	let version = 0;
	const clear = () => {
		version += 1;
		status.textContent = '';
		repo.setAttribute('aria-invalid', 'false');
		repo.removeAttribute('aria-describedby');
		if (button) {
			button.disabled = false;
		}
		select(presetModel(menu.value));
	};
	const choose = () => {
		const featured = URL.canParse(menu.value);
		form.hidden = !!menu.value && !featured;
		paste.hidden = !form.hidden;
		clear();
		if (featured) {
			repo.value = menu.value;
			form.requestSubmit();
		} else if (!form.hidden) {
			repo.focus();
		}
	};
	paste.addEventListener('click', () => {
		menu.value = '';
		choose();
	});
	menu.addEventListener('change', choose);
	repo.addEventListener('input', () => {
		menu.value = '';
		clear();
	});
	const invalid = (message: string) => {
		repo.setAttribute('aria-invalid', 'true');
		repo.setAttribute('aria-describedby', status.id);
		status.textContent = message;
	};
	repo.addEventListener('invalid', () => invalid(INVALID_ID));
	form.addEventListener('submit', async (event) => {
		event.preventDefault();
		if (!button || button.disabled) {
			return;
		}
		const input = repo.value.trim();
		const recipe = parseRecipeURL(input);
		const id = recipe?.id ?? repositoryId(input);
		if (!id) {
			invalid(lookupHelp(input));
			repo.focus();
			return;
		}
		clear();
		const current = version;
		button.disabled = true;
		status.textContent = recipe ? `Loading ${recipe.engine} recipe…` : 'Loading model details…';
		const result = await lookupModel(site, form, id, menu.value === input, recipe?.page);
		if (current !== version) {
			return;
		}
		button.disabled = false;
		if (typeof result === 'string') {
			if (LOOKUP_ERRORS.has(result)) {
				status.textContent = result;
			} else {
				invalid(result);
			}
			return;
		}
		status.textContent = '';
		select(result);
	});
	menu.value = site.location.hash === '#serving-recipes' ? '' : FIT_MODELS[0].id;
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
	const { commands, engine, gpus, runtime } = recipe;
	const cluster = commands.length > 1;
	const rental = cluster ? null : mi300xRental(gpus);
	element(doc, 'name').textContent = recipe.checkpoint;
	renderTitle(doc, { label: gpus ? `${engine} recipe:` : 'vLLM-Omni on MI300X', gpus });
	element(doc, 'recipe-heading').textContent = `Run the ${engine} recipe`;
	element(doc, 'serve-label').textContent = `Start ${engine}`;
	const note = element(doc, 'recipe-note');
	renderInstruction(note, recipe.note ?? '');
	note.hidden = !recipe.note;
	element(doc, 'rate').textContent = rental?.rate ?? '';
	element(doc, 'terms').textContent =
		rental?.terms ??
		(cluster
			? `${commands.length} machines · Confirm cluster availability and pricing before renting.`
			: 'Check GPU requirements in the original recipe before renting.');
	element<HTMLAnchorElement>(doc, 'source').href = recipe.source;
	element(doc, 'trust').hidden = !recipe.trustRemoteCode;
	element(doc, 'cluster').hidden = !cluster;
	element(doc, 'runtime').textContent =
		runtime === 'Docker'
			? `${MACHINE_SETUP} Start the server over SSH and leave it running while you test the model in a second SSH session.`
			: `Run the commands over SSH with ROCm and ${runtime} installed.`;
	const node = element<HTMLSelectElement>(doc, 'node');
	element(doc, 'node-picker').hidden = !cluster;
	node.replaceChildren(
		...commands.map((_, index) => {
			const option = doc.createElement('option');
			option.textContent = index ? `Worker ${index}` : 'Head node';
			option.value = String(index);
			return option;
		})
	);
	node.selectedIndex = 0;
	const showMachine = () => {
		const index = node.selectedIndex;
		renderCommand(doc, 'serve', commands[index]);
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
	element(doc, 'verify-label').textContent = cluster
		? 'Check from the head node'
		: 'Check from another SSH session';
	showMachine();
	element(doc, 'router-setup').hidden = !recipe.routerCommand;
	if (recipe.routerCommand) {
		renderCommand(doc, 'router', recipe.routerCommand);
	}
	renderCommand(doc, 'verify', recipe.checkCommand);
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
	const updateEmail = setupEmail(doc, site);
	const updateOptions = setupModelOptions(doc);
	setupMemoryHints(doc);
	let selected: FitModel | undefined;
	const render = () => {
		element(doc, 'count').textContent = sequences.value;
		element(doc, 'result').hidden = !selected;
		element(doc, 'wait').hidden = !!selected;
		const checkpoint = selected?.checkpoint;
		const useSglang = checkpoint ? !!checkpoint.sglang : sglang.checked;
		const useFp8 = checkpoint ? !!checkpoint.sglang : fp8.checked;
		const settings: FitSettings = {
			engine: useSglang ? 'sglang' : 'vllm',
			precision: useFp8 ? 'fp8' : 'bf16',
			context: Number(context.value),
			sequences: Number(sequences.value),
		};
		updateEmail(selected ? renderResult(doc, selected, settings) : null);
	};
	setupModelPicker(doc, site, (model) => {
		const isRecipe = !!model && 'commands' in model;
		element(doc, 'recipe').hidden = !isRecipe;
		element(doc, 'recipe-instructions').hidden = !isRecipe;
		element(doc, 'settings').hidden = isRecipe;
		element(doc, 'demo').hidden = isRecipe;
		element(doc, 'estimate').hidden = isRecipe;
		if (isRecipe) {
			element(doc, 'actions').hidden = true;
			selected = undefined;
			updateEmail(null);
			element(doc, 'result').hidden = false;
			element(doc, 'wait').hidden = true;
			renderRecipe(doc, model);
			return;
		}
		selected = model;
		updateOptions(model);
		const demo = demoLink(model?.id);
		element<HTMLAnchorElement>(doc, 'demo').href = demo.path;
		element(doc, 'demo-name').textContent = demo.label;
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
	});
	const fields = [sglang, element(doc, 'vllm'), fp8, element(doc, 'bf16'), context, sequences];
	for (const field of fields) {
		field.addEventListener('input', render);
	}
	calculator.dataset.ready = 'true';
	calculator.removeAttribute('inert');
}
