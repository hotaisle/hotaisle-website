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
import type { ModelChoice } from '@/lib/fit-directory.ts';
import type { FitModel, LookupModel, WeightSummary } from '@/lib/fit-models.ts';
import {
	MODEL_REFRESH_MESSAGE,
	MODEL_REVISION,
	presetModel,
	repositoryId,
} from '@/lib/fit-models.ts';
import type { ToolCalling } from '@/lib/fit-tools.ts';
import { presetTools, recipeTools, TOOL_LABELS } from '@/lib/fit-tools.ts';
import { demoPath } from '@/lib/inference-recipes.ts';
import type { FitEstimate, FitSettings, MemoryEstimate } from '@/lib/model-fit.ts';
import {
	contextOptions,
	DEFAULT_CONTEXT,
	DEFAULT_SEQUENCES,
	estimateFit,
	formatGB,
	GB,
	MAX_SEQUENCES,
} from '@/lib/model-fit.ts';
import {
	memoryExplanation,
	memorySummary,
	mixedCacheNote,
	recipeAssumptions,
	recipeMemory,
	weightFiles,
} from '@/lib/recipe-memory.ts';
import type { RecipeLink, ServingRecipe } from '@/lib/serving-recipes.ts';
import {
	benchmarkHost,
	benchmarkMethod,
	formatThroughput,
	launchChange,
	measuredMemory,
	nodeLabel,
	parseRecipeURL,
	recipeName,
	recipeRuntime,
	recipeSummary,
	SGLANG_BROWSE,
	SGLANG_ROOT,
	testedBuild,
	testStatus,
	VLLM_BROWSE,
	WORLDFLOW_MODEL,
	WORLDFLOW_POSTER,
	WORLDFLOW_START,
} from '@/lib/serving-recipes.ts';
import { renderParameters, setupHint } from '@/scripts/command-parameters.ts';
import { renderInstruction } from '@/scripts/copy-command.ts';
import { initializeFitAnalytics } from '@/scripts/fit-analytics.ts';
import { element } from '@/scripts/fit-element.ts';
import { initializeModelDirectory } from '@/scripts/model-directory.ts';
import { setupModelSearch, testedDate } from '@/scripts/model-picker.ts';
import { RENTAL_OPTIONS } from '@/scripts/rental-attribution.ts';
import { clearSglangParams, setupSglangPlayground } from '@/scripts/sglang-playground.ts';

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
const CUSTOM_MODEL: ModelChoice = {
	id: 'custom',
	value: '',
	label: '',
	detail: '',
	checkpoint: '',
};
const DIRECTORY_SUFFIX = /\/?(?:[?#].*)?$/u;
type Selection = LookupModel | ServingRecipe;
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

function catalogRecipe(choice?: ModelChoice) {
	return choice && choice.id !== CUSTOM_MODEL.id && URL.canParse(choice.value)
		? choice.id
		: undefined;
}

function lookupHelp(input: string) {
	if (input.replace(DIRECTORY_SUFFIX, '') === SGLANG_BROWSE) {
		return COOKBOOK_HELP;
	}
	return input === VLLM_BROWSE ? BROWSE_HELP : INVALID_ID;
}

function isLookupModel(model: Partial<LookupModel> | undefined, id: string): model is LookupModel {
	if (
		typeof model?.id !== 'string' ||
		model.id.toLowerCase() !== id.toLowerCase() ||
		typeof model.revision !== 'string' ||
		!MODEL_REVISION.test(model.revision)
	) {
		return false;
	}
	if ('weightBytes' in model) {
		return positiveInteger(model.weightBytes);
	}
	if (
		!('tied' in model) ||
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
	const { hybrid, linear, mlaBytesPerTokenPerGpu, window } = checkpoint;
	if (window !== undefined) {
		return (
			hybrid === undefined &&
			linear === undefined &&
			mlaBytesPerTokenPerGpu === undefined &&
			positiveInteger(window?.layers) &&
			positiveInteger(window.headDim) &&
			positiveInteger(window.kvHeads) &&
			positiveInteger(window.tokens)
		);
	}
	if (mlaBytesPerTokenPerGpu !== undefined) {
		return (
			hybrid === undefined && linear === undefined && positiveInteger(mlaBytesPerTokenPerGpu)
		);
	}
	if (
		hybrid !== undefined &&
		(linear !== undefined || !positiveInteger(hybrid?.bytesPerTokenPerGpu))
	) {
		return false;
	}
	const state = hybrid ?? linear;
	return (
		state === undefined ||
		(positiveInteger(state?.stateBytesPerRequest) && positiveInteger(state.stateHeads))
	);
}

function renderMemory(doc: Document, fit: MemoryEstimate) {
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
	tool: ServingRecipe['engine'] | 'curl' | 'vLLM Router' | 'SGLang Router'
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

function renderTools(doc: Document, tools?: ToolCalling) {
	const badge = element(doc, 'tools');
	badge.hidden = !tools;
	badge.textContent = tools ? TOOL_LABELS[tools] : '';
	const help = element(doc, 'cloud-tools');
	if (tools === 'omp') {
		help.textContent = 'Selecting omp enables tool calling in cloud-init.';
	} else if (tools === 'enabled') {
		help.textContent = 'This recipe already enables tool calling.';
	} else {
		help.textContent = 'Chat only: this launch does not enable tool calling.';
	}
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
	const omp = element<HTMLInputElement>(doc, 'cloud-omp');
	const button = element<HTMLButtonElement>(doc, 'cloud-copy');
	const view = element<HTMLAnchorElement>(doc, 'cloud-view');
	const download = element<HTMLAnchorElement>(doc, 'cloud-download');
	section.hidden = !(path && supportsCloudInit(gpus));
	if (section.hidden || !path) {
		section.open = false;
		omp.onchange = null;
		view.removeAttribute('href');
		download.removeAttribute('href');
		delete button.dataset.copyCommandText;
		element(doc, 'cloud-use').textContent = '';
		element(doc, 'cloud-start').textContent = '';
		return;
	}
	const rank = node === undefined ? '' : `-node-${node}`;
	const file = `${checkpoint.split('/')[1]}${rank}`;
	const updateLinks = () => {
		const href = omp.checked ? `${path}&omp=1` : path;
		view.href = href;
		download.href = href;
		download.download = `${file}${omp.checked ? '-omp' : ''}.yaml`;
		button.dataset.copyCommandText = `${FIT_ORIGIN}${href}`;
		delete button.dataset.copyStatus;
		const feedback = button.querySelector('[data-copy-feedback]');
		if (feedback) {
			feedback.textContent = '';
		}
	};
	omp.onchange = updateLinks;
	updateLinks();
	element(doc, 'cloud-use').textContent = cloudInitUsage();
	const start = element(doc, 'cloud-start');
	if (node === undefined) {
		const instructions =
			checkpoint === WORLDFLOW_MODEL
				? WORLDFLOW_START
				: cloudInitStart(presetModel(checkpoint)?.gated);
		renderInstruction(start, manualSetup ?? instructions);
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

function renderRental(doc: Document, gpus: number | null, type?: 'estimate' | 'recipe') {
	const link = element<HTMLAnchorElement>(doc, 'rent-link');
	const option = RENTAL_OPTIONS.find(({ count }) => Number(count) === gpus);
	element(doc, 'rent').hidden = !option;
	if (option && type) {
		link.href = option.href;
		link.dataset.resultType = type;
	} else {
		link.removeAttribute('href');
		delete link.dataset.resultType;
	}
}

function renderWeightsOnly(doc: Document, model: WeightSummary) {
	renderRental(doc, null);
	renderTitle(doc, { label: `${formatGB(model.weightBytes / GB)} of model weights`, gpus: null });
	element(doc, 'terms').textContent = 'MI300X compatibility: unverified';
	element(doc, 'rate').textContent = '';
	element(doc, 'launch').hidden = true;
	renderCommand(doc, 'command', '', 'vLLM');
	renderCommand(doc, 'check', '', 'curl');
	renderCloudInit(doc, undefined, model.id, null);
}

function renderResult(doc: Document, model: FitModel, settings: FitSettings) {
	const fit = estimateFit(model, settings);
	renderTitle(doc, fit.title);
	renderRental(doc, fit.command ? fit.title.gpus : null, 'estimate');
	element(doc, 'terms').textContent = fit.terms;
	element(doc, 'rate').textContent = fit.rate;
	element(doc, 'launch').hidden = !fit.command;
	element(doc, 'actions').hidden = !fit.command;
	const preset = fit.command && presetModel(model.id);
	renderTools(doc, preset ? presetTools(preset.id, fit) : undefined);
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

function post(
	site: Window,
	form: HTMLFormElement,
	data: Record<string, unknown>,
	signal: AbortSignal
) {
	return site.fetch(form.action, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		mode: 'same-origin',
		redirect: 'error',
		referrerPolicy: 'origin',
		body: JSON.stringify(data),
		signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
	});
}

async function lookupModel(
	site: Window,
	form: HTMLFormElement,
	id: string,
	example: boolean,
	signal: AbortSignal,
	page?: URL
): Promise<Selection | string> {
	const preset = !page && presetModel(id);
	if (preset) {
		return preset;
	}
	const failure = page ? RECIPE_FAILURE : LOOKUP_FAILURE;
	try {
		const lookup = page
			? { recipe: page.href, example, supportsWindow: true }
			: {
					model: id,
					supportsCheckpoints: true,
					supportsMla: true,
					supportsLinear: true,
					supportsWindow: true,
					supportsWeightsOnly: true,
				};
		const response = await post(site, form, lookup, signal);
		if (response.status === 429) {
			return RATE_LIMIT;
		}
		if (response.status === 422) {
			const { error } = await response.json();
			return typeof error === 'string' ? error : failure;
		}
		if (response.ok) {
			const { model, recipe }: { model?: Partial<LookupModel>; recipe?: ServingRecipe } =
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

function sharedOption(params: URLSearchParams, key: string) {
	const values = params.getAll(key);
	return values.length === 1 ? values[0] : undefined;
}

function setOption(params: URLSearchParams, key: string, value: string | number | false) {
	if (value) {
		params.set(key, String(value));
	} else if (params.has(key)) {
		params.delete(key);
	}
}

function replaceLink(site: Window, url: URL) {
	if (url.href !== site.location.href) {
		site.history.replaceState(site.history.state, '', url.href);
	}
}

function saveModel(site: Window, choice?: ModelChoice) {
	const url = new URL(site.location.href);
	const params = url.searchParams;
	setOption(params, 'model', choice?.id ?? false);
	setOption(params, 'recipe', choice?.id === CUSTOM_MODEL.id && choice.value);
	clearSglangParams(params);
	for (const key of ['engine', 'precision', 'context', 'sequences', 'node', 'omp']) {
		params.delete(key);
	}
	if (legacyModel(url.hash) !== null) {
		url.hash = '';
	}
	replaceLink(site, url);
}

// A cookbook variant may differ from the menu's pinned boot file. Only replay a
// canonical SGLang link for a cookbook ID or template already in the picker.
function cookbookChoice(choices: ModelChoice[], link?: RecipeLink) {
	if (link?.engine !== 'SGLang') {
		return;
	}
	const base = link.template ? link.page.href : `${SGLANG_ROOT}${link.id}`;
	if (choices.some(({ value }) => value === base)) {
		return { ...CUSTOM_MODEL, value: link.page.href, live: true };
	}
}

function pastedChoice(choices: ModelChoice[], id: string, recipe?: RecipeLink) {
	// Pasting a vLLM URL requests the live command, not a pinned snapshot of it.
	const canonical = recipe?.page.href ?? presetModel(id)?.id;
	const liveOnly = recipe?.engine === 'vLLM' && !recipe.template;
	return (
		choices.find(({ value, live }) => value === canonical && (!liveOnly || live)) ??
		cookbookChoice(choices, recipe)
	);
}

function restoreModel(site: Window, choices: ModelChoice[], initial?: string) {
	const url = new URL(site.location.href);
	const id = sharedOption(url.searchParams, 'model');
	const legacy = legacyModel(url.hash);
	const matches = (choice: ModelChoice) =>
		id === undefined ? choice.value === legacy : choice.id === id;
	const shared = matches(CUSTOM_MODEL) ? CUSTOM_MODEL : choices.find(matches);
	if (!shared) {
		return choices.find((choice) => choice.value === initial) ?? CUSTOM_MODEL;
	}
	if (legacy !== null) {
		url.hash = '';
		url.searchParams.set('model', shared.id);
		replaceLink(site, url);
	}
	if (id === CUSTOM_MODEL.id) {
		const value = sharedOption(url.searchParams, 'recipe');
		const recipe = parseRecipeURL(value);
		if (recipe && recipe.page.href === value) {
			return cookbookChoice(choices, recipe) ?? CUSTOM_MODEL;
		}
	}
	return shared;
}

function setupModelPicker(
	doc: Document,
	site: Window,
	analytics: ReturnType<typeof initializeFitAnalytics>,
	select: (value?: Selection, selection?: FitSelection) => void
) {
	const search = element<HTMLInputElement>(doc, 'model');
	const choices: ModelChoice[] = JSON.parse(search.dataset.choices ?? '[]');
	const recipes: ModelPage['recipes'] = search.dataset.recipes
		? JSON.parse(search.dataset.recipes)
		: [];
	let current = restoreModel(site, choices, search.dataset.initial);
	const display = setupModelSearch(
		search,
		choices,
		(choice) => choose(choice),
		(choice) => analytics.search(catalogRecipe(choice))
	);
	const selectGuide = initializeModelDirectory(doc, (id) =>
		analytics.search(catalogRecipe(choices.find((choice) => choice.id === id)))
	);
	const configurations = doc.querySelector<HTMLFieldSetElement>('#fit-configuration');
	const options = configurations?.querySelectorAll('input');
	const form = element<HTMLFormElement>(doc, 'lookup');
	const repo = element<HTMLInputElement>(doc, 'repo');
	const configure = setupSglangPlayground(doc, site, repo, select);
	const status = element(doc, 'lookup-status');
	const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
	const controls = element(doc, 'options');
	const output = element(doc, 'output');
	let pending: AbortController | undefined;
	const setPending = (request?: AbortController) => {
		pending = request;
		const busy = !!request;
		// Keep the original card height across superseding requests, even after
		// removing the previous benchmark and build. Only a committed result releases it.
		if (
			busy &&
			!output.style.minHeight &&
			!doc.documentElement.hasAttribute('data-fit-restore')
		) {
			output.style.minHeight = `${output.getBoundingClientRect().height}px`;
			renderRecipeStatus(doc);
		}
		if (busy) {
			renderRental(doc, null);
		}
		controls.toggleAttribute('inert', busy);
		output.toggleAttribute('inert', busy);
		output.setAttribute('aria-busy', String(busy));
		if (button) {
			button.disabled = busy;
		}
	};
	const displayChoice = (choice?: ModelChoice) => {
		current = choice ?? CUSTOM_MODEL;
		display(choice);
		selectGuide?.(current.id);
		if (current.value || !choice) {
			repo.value = current.value;
		}
		if (configurations && options) {
			let matched = false;
			for (const option of options) {
				option.checked = option.value === current.value;
				matched ||= option.checked;
			}
			configurations.hidden = !matched;
		}
		return URL.canParse(current.value);
	};
	const resetLookup = () => {
		analytics.recipe();
		if (pending) {
			pending.abort();
			setPending();
		}
		status.textContent = '';
		repo.setAttribute('aria-invalid', 'false');
		repo.removeAttribute('aria-describedby');
	};
	const localRecipe = () => recipes.find(({ selection }) => selection === current.value);
	const choose = (choice?: ModelChoice, userSelected = true) => {
		resetLookup();
		const isRecipe = displayChoice(choice);
		if (userSelected) {
			saveModel(site, choice);
		}
		const local = localRecipe();
		if (isRecipe && !local) {
			// Restoring a shared URL needs the recipe, but isn't a user selection.
			void runLookup(userSelected);
			return;
		}
		const source = local ? 'recipe' : 'preset';
		const model = configure(local?.recipe, !!current.value) ?? presetModel(current.value);
		select(model, userSelected && choice ? source : undefined);
		if (local) {
			analytics.recipe(catalogRecipe(choice));
		}
	};
	repo.addEventListener('input', () => {
		const params = new URLSearchParams(site.location.search);
		if (current.value || !params.has('model') || params.has('recipe')) {
			choose(CUSTOM_MODEL);
		} else {
			resetLookup();
			configure(undefined, false);
			select();
		}
	});
	for (const option of options ?? []) {
		const choice = choices.find(({ value }) => value === option.value);
		if (choice) {
			option.addEventListener('change', () => choose(choice));
		}
	}
	const invalid = (message: string) => {
		repo.setAttribute('aria-invalid', 'true');
		repo.setAttribute('aria-describedby', status.id);
		status.textContent = message;
	};
	const showError = (message: string, recipe?: RecipeLink) => {
		if (LOOKUP_ERRORS.has(message)) {
			status.textContent = message;
		} else {
			invalid(message);
		}
		if (recipe?.engine === 'vLLM') {
			const link = doc.createElement('a');
			link.href = recipe.page.href;
			link.className = 'underline underline-offset-4';
			link.textContent = 'Open the original vLLM recipe';
			status.append(' ', link);
		}
	};
	const startLookup = (userSelected: boolean, recipe?: RecipeLink) => {
		status.textContent = recipe ? `Loading ${recipe.engine} recipe…` : 'Loading model details…';
		if (!userSelected) {
			return;
		}
		const source = recipe ? 'recipe' : 'hugging_face';
		analytics.lookup(source, 'started');
		return source;
	};
	repo.addEventListener('invalid', () => {
		analytics.lookup('unknown', 'invalid');
		invalid(INVALID_ID);
	});
	const finishLookup = (
		result: Selection | string,
		choice: ModelChoice | undefined,
		source: ReturnType<typeof startLookup>,
		recipe?: RecipeLink
	) => {
		setPending();
		if (typeof result === 'string') {
			analytics.recipe(catalogRecipe(choice), true);
			configure(undefined, false);
			select();
			if (source) {
				analytics.lookup(source, result === RATE_LIMIT ? 'rate_limited' : 'error');
			}
			showError(result, recipe);
			return;
		}
		status.textContent = '';
		if (source) {
			analytics.lookup(source, 'success');
		}
		if (choice && !current.value) {
			displayChoice(choice);
			saveModel(site, choice);
		}
		select('commands' in result ? configure(result, !!current.value) : result, source);
		if ('commands' in result) {
			analytics.recipe(catalogRecipe(choice));
		}
	};
	const lookupChoice = (id: string, userSelected: boolean, recipe?: RecipeLink) => {
		if (current.value) {
			return current;
		}
		const choice = pastedChoice(choices, id, recipe);
		if (userSelected) {
			analytics.search(catalogRecipe(choice));
		}
		return choice;
	};
	const runLookup = async (userSelected: boolean) => {
		if (!button || button.disabled) {
			return;
		}
		const input = current.value || repo.value.trim();
		const recipe = parseRecipeURL(input);
		const id = recipe?.id ?? repositoryId(input);
		if (!id) {
			if (userSelected) {
				analytics.lookup('unknown', 'invalid');
			}
			invalid(lookupHelp(input));
			repo.focus();
			return;
		}
		if (localRecipe()) {
			choose(current, false);
			return;
		}
		resetLookup();
		const request = new AbortController();
		setPending(request);
		const source = startLookup(userSelected, recipe);
		const choice = lookupChoice(id, userSelected, recipe);
		element(doc, 'loading-name').textContent = choice?.checkpoint || id;
		// A pinned boot file is keyed by recipe ID, not by variant.
		const example = !!choice && !recipe?.page.hash && !choice.live;
		const result = await lookupModel(site, form, id, example, request.signal, recipe?.page);
		if (request.signal.aborted) {
			return;
		}
		finishLookup(result, choice, source, recipe);
	};
	form.addEventListener('submit', (event) => {
		event.preventDefault();
		void runLookup(true);
	});
	choose(current, false);
}

function setChoice(doc: Document, name: string, value?: string) {
	const fixed = element(doc, `${name}-fixed`);
	element(doc, `${name}-options`).hidden = !!value;
	fixed.hidden = !value;
	fixed.textContent = value ?? '';
}

function updateContextOptions(
	context: HTMLSelectElement,
	model: Pick<FitModel, 'maxContext'>,
	requested?: string
) {
	const sizes = contextOptions(model);
	const previous = Number(context.value) || DEFAULT_CONTEXT;
	const restored = requested && sizes.find((size) => String(size) === requested);
	context.replaceChildren(
		...sizes.map((size) => {
			const option = context.ownerDocument.createElement('option');
			option.textContent = `${size.toLocaleString('en-US')} tokens`;
			option.value = String(size);
			return option;
		})
	);
	context.value = String(
		restored ||
			(sizes.includes(previous) ? previous : Math.min(DEFAULT_CONTEXT, model.maxContext))
	);
}

function renderCacheLabel(doc: Document, recurrent: boolean) {
	const label = recurrent ? 'Cache and state' : 'KV cache';
	element(doc, 'label-cache').textContent = label;
	element(doc, 'hint-label-cache').textContent = label;
}

function renderRecipeMemory(doc: Document, recipe: ServingRecipe) {
	const { memory } = recipe;
	const measured = element(doc, 'measured-memory');
	measured.textContent = measuredMemory(recipe);
	measured.hidden = !measured.textContent;
	element(doc, 'memory-explanation').textContent = memoryExplanation(recipe);
	const files = element<HTMLAnchorElement>(doc, 'weight-files');
	const url = weightFiles(recipe);
	files.hidden = !url;
	if (url) {
		files.href = url;
	} else {
		files.removeAttribute('href');
	}
	const layout = memory?.layout;
	if (layout) {
		element(doc, 'estimate-only').hidden = true;
		element(doc, 'estimate-note').textContent = recipeAssumptions(recipe);
		renderCacheLabel(doc, !!(layout.hybrid || layout.linear));
	}
}

function setupModelOptions(doc: Document) {
	const weightNote = element(doc, 'weight-note');
	const cacheNote = element(doc, 'cache-note');
	const defaultWeightNote = weightNote.textContent;
	const defaultCacheNote = cacheNote.textContent;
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
		renderCacheLabel(doc, !!(checkpoint?.hybrid || checkpoint?.linear));
		if (checkpoint?.linear || checkpoint?.window) {
			cacheNote.textContent = mixedCacheNote(checkpoint);
		} else if (checkpoint?.mlaBytesPerTokenPerGpu) {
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

function renderRecipeStatus(doc: Document, recipe?: ServingRecipe) {
	const tested = element(doc, 'tested');
	tested.textContent = testStatus(recipe);
	tested.hidden = !recipe?.testedVersion;
	const date = element<HTMLTimeElement>(doc, 'tested-date');
	if (tested.getAttribute('aria-expanded') === 'true') {
		date.hidePopover();
	}
	if (recipe?.testedAt) {
		date.dateTime = recipe.testedAt;
		date.textContent = testedDate(recipe.testedAt);
	} else {
		date.removeAttribute('datetime');
		date.textContent = '';
	}
	const change = element(doc, 'launch-change');
	change.textContent = launchChange(recipe);
	change.hidden = !change.textContent;
	renderTools(doc, recipe && recipeTools(recipe));
	const benchmark = recipe?.benchmark;
	element(doc, 'benchmark').hidden = !benchmark;
	element(doc, 'benchmark-build').textContent = benchmark ? testedBuild(recipe) : '';
	if (!benchmark) {
		return;
	}
	element(doc, 'benchmark-host').textContent = benchmarkHost(benchmark);
	element(doc, 'benchmark-details').textContent = benchmarkMethod(benchmark);
	const body = element<HTMLTableSectionElement>(doc, 'benchmark-rates');
	let index = 0;
	for (const [count, rate] of Object.entries(benchmark.outputTokensPerSecond)) {
		if (index === body.childElementCount) {
			const header = doc.createElement('th');
			header.scope = 'row';
			body.insertRow().append(header, doc.createElement('td'));
		}
		const [requests, throughput] = body.children[index].children;
		requests.textContent = count;
		throughput.id = `fit-throughput-${count}`;
		throughput.textContent = formatThroughput(rate);
		index += 1;
	}
	while (body.childElementCount > index) {
		body.deleteRow(-1);
	}
}

function renderRecipe(doc: Document, recipe: ServingRecipe, sharedNode?: string) {
	const { commands, engine, gpus } = recipe;
	const cluster = commands.length > 1;
	const { title, rate, terms, checkLabel, startLabel } = recipeSummary(recipe);
	renderTitle(doc, title);
	const name = recipeName(recipe);
	element(doc, 'recipe-heading').textContent = `Run the ${name} recipe`;
	const note = element(doc, 'recipe-note');
	renderInstruction(note, recipe.note ?? '');
	note.hidden = !recipe.note;
	element(doc, 'rate').textContent = rate;
	const disaggregated = engine === 'SGLang' && !!recipe.routerCommand;
	renderRental(doc, rate && !cluster && !disaggregated ? gpus : null, 'recipe');
	element(doc, 'terms').textContent = disaggregated
		? `Per worker · Two machines required · ${terms}`
		: terms;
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
	node.selectedIndex = Math.max(
		0,
		commands.findIndex((_, index) => String(index) === sharedNode)
	);
	const showMachine = () => {
		const index = node.selectedIndex;
		element(doc, 'serve-label').textContent = cluster
			? `${node.options[index].textContent} · ${startLabel}`
			: startLabel;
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
	element(doc, 'verify-label').textContent = disaggregated
		? 'Check from the router host'
		: checkLabel;
	showMachine();
	element(doc, 'router-setup').hidden = !recipe.routerCommand;
	if (recipe.routerCommand) {
		const router = disaggregated ? 'SGLang Router' : 'vLLM Router';
		element(doc, 'sglang-router').hidden = !disaggregated;
		element(doc, 'vllm-router').hidden = disaggregated;
		element(doc, 'router-label').textContent = `Start ${router}`;
		renderCommand(doc, 'router', recipe.routerCommand, router);
	}
	renderCommand(doc, 'verify', recipe.checkCommand, 'curl');
}

function showCheckpoint(doc: Document, model?: Selection) {
	const checkpoint = model && 'commands' in model ? model.checkpoint : model?.id;
	const worldflow = checkpoint === WORLDFLOW_MODEL;
	const id = checkpoint?.toLowerCase();
	for (const notice of doc.querySelectorAll<HTMLElement>('[data-fit-license]')) {
		notice.hidden = notice.dataset.fitLicense !== id;
	}
	const heading = doc.querySelector('#fit-heading');
	const title = checkpoint?.split('/')[1] ?? 'Inference';
	const sample = element(doc, 'sample');
	// Both the guide title and the video license notice can shift a focused picker.
	const site = doc.defaultView;
	const search = element(doc, 'model');
	const top =
		site?.scrollY &&
		doc.activeElement === search &&
		((heading && heading.textContent !== title) || sample.hidden === worldflow)
			? search.getBoundingClientRect().top
			: undefined;
	const video = sample.querySelector('video');
	if (worldflow) {
		if (video && !video.hasAttribute('poster')) {
			video.poster = WORLDFLOW_POSTER;
		}
		element<HTMLDetailsElement>(doc, 'cloud-init').open = true;
	} else if (!sample.hidden) {
		video?.pause();
		element<HTMLDetailsElement>(doc, 'cloud-init').open = false;
	}
	sample.hidden = !worldflow;
	element(doc, 'intro').hidden = worldflow;
	element(doc, 'video-intro').hidden = !worldflow;
	element(doc, 'demo').hidden = worldflow;
	element(doc, 'cloud-omp-option').hidden = worldflow;
	if (worldflow) {
		element<HTMLInputElement>(doc, 'cloud-omp').checked = false;
	}
	if (heading && heading.textContent !== title) {
		heading.textContent = title;
	}
	if (top !== undefined) {
		const delta = search.getBoundingClientRect().top - top;
		if (delta) {
			site?.scrollBy({ top: delta, behavior: 'instant' });
		}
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
	const omp = element<HTMLInputElement>(doc, 'cloud-omp');
	const tested = element<HTMLInputElement>(doc, 'tested-first');
	const node = element<HTMLSelectElement>(doc, 'node');
	const settingsPanel = element(doc, 'settings');
	const workload = element(doc, 'workload');
	const recipePanel = element(doc, 'recipe');
	const result = element(doc, 'result');
	const cloudInit = element(doc, 'cloud-init');
	const params = new URLSearchParams(site.location.search);
	tested.checked = sharedOption(params, 'tested') === '1';
	omp.checked = sharedOption(params, 'omp') === '1';
	tested.addEventListener('change', () => {
		const url = new URL(site.location.href);
		setOption(url.searchParams, 'tested', tested.checked && 1);
		replaceLink(site, url);
	});
	context.value = String(DEFAULT_CONTEXT);
	const updateOptions = setupModelOptions(doc);
	for (const badge of doc.querySelectorAll<HTMLElement>('.fit-tested[data-tested-at]')) {
		if (badge.dataset.testedAt) {
			badge.title = testedDate(badge.dataset.testedAt);
		}
	}
	const triggers = calculator.querySelectorAll<HTMLButtonElement>('button[popovertarget]');
	for (const trigger of triggers) {
		const hint = doc.querySelector<HTMLElement>(`#${trigger.getAttribute('popovertarget')}`);
		if (hint) {
			setupHint(trigger, hint);
		}
	}
	const analytics = initializeFitAnalytics(calculator, site);
	let selected: FitModel | undefined;
	let recipe: ServingRecipe | undefined;
	let latest: { fit: FitEstimate; engine: FitSettings['engine'] } | undefined;
	const saveSettings = () => {
		const url = new URL(site.location.href);
		const query = url.searchParams;
		const sizing = !workload.hidden;
		const editable = !(settingsPanel.hidden || selected?.checkpoint);
		const cloud = !(result.hidden || cloudInit.hidden);
		const layout = selected ?? recipe?.memory?.layout;
		const defaultContext = Math.min(DEFAULT_CONTEXT, layout?.maxContext ?? DEFAULT_CONTEXT);
		setOption(query, 'engine', editable && sglang.checked && 'sglang');
		setOption(query, 'precision', editable && fp8.checked && 'fp8');
		setOption(
			query,
			'context',
			sizing && Number(context.value) !== defaultContext && context.value
		);
		setOption(
			query,
			'sequences',
			sizing && Number(sequences.value) !== DEFAULT_SEQUENCES && sequences.value
		);
		setOption(
			query,
			'node',
			!recipePanel.hidden && node.selectedIndex > 0 && node.selectedIndex
		);
		setOption(query, 'omp', cloud && omp.checked && 1);
		replaceLink(site, url);
	};
	omp.addEventListener('change', saveSettings);
	node.addEventListener('change', saveSettings);
	const recordResult = (selectedEngine = false) => {
		if (latest) {
			analytics.result(latest.fit, latest.engine, selectedEngine);
		}
	};
	const render = () => {
		latest = undefined;
		element(doc, 'count').textContent = sequences.value;
		result.hidden = !(selected || recipe);
		element(doc, 'wait').hidden = !result.hidden;
		if (recipe) {
			const fit = recipeMemory(recipe, Number(context.value), Number(sequences.value));
			element(doc, 'memory-summary').textContent = memorySummary(recipe, fit);
			if (fit) {
				renderMemory(doc, fit);
			}
			return;
		}
		if (!selected) {
			renderRental(doc, null);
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
	const restoreEstimate = (model?: Pick<FitModel, 'maxContext'>) => {
		const query = new URLSearchParams(site.location.search);
		const size = sharedOption(query, 'context');
		if (model) {
			// A private checkpoint's context limit is known only after manual submission.
			updateContextOptions(context, model, size);
		} else if (sharedOption(query, 'model') === CUSTOM_MODEL.id && !query.has('recipe')) {
			for (const option of context.options) {
				if (option.value === size) {
					context.value = size;
					break;
				}
			}
		} else {
			return;
		}
		const count = sharedOption(query, 'sequences');
		const requests = Number(count);
		if (count === String(requests) && positiveInteger(requests) && requests <= MAX_SEQUENCES) {
			sequences.value = count;
		}
		if (recipe) {
			return;
		}
		if (sharedOption(query, 'engine') === 'sglang') {
			sglang.checked = true;
		}
		if (sharedOption(query, 'precision') === 'fp8') {
			fp8.checked = true;
		}
	};
	const showRecipe = (model: ServingRecipe) => {
		const sharedNode =
			model.commands.length > 1
				? sharedOption(new URLSearchParams(site.location.search), 'node')
				: undefined;
		renderRecipe(doc, model, sharedNode);
		renderRecipeMemory(doc, model);
		if (model.memory?.layout) {
			restoreEstimate(model.memory.layout);
		}
		render();
	};
	setupModelPicker(doc, site, analytics, (model, selection) => {
		if (model && selection) {
			analytics.select(selection);
		}
		doc.documentElement.removeAttribute('data-fit-restore');
		element(doc, 'output').style.removeProperty('min-height');
		showCheckpoint(doc, model);
		const isRecipe = !!model && 'commands' in model;
		const weightsOnly = !!model && 'weightBytes' in model;
		const fixed = isRecipe || weightsOnly;
		recipe = isRecipe ? model : undefined;
		renderRecipeStatus(doc, recipe);
		recipePanel.hidden = !isRecipe;
		element(doc, 'recipe-instructions').hidden = !isRecipe;
		element(doc, 'console').hidden = !isRecipe;
		element(doc, 'recipe-memory').hidden = !recipe || recipe.port === null;
		element(doc, 'model-notes').hidden = isRecipe;
		element(doc, 'workload-note').hidden = !isRecipe;
		workload.hidden = fixed && !recipe?.memory?.layout;
		element(doc, 'memory').hidden = workload.hidden;
		element(doc, 'weights-only').hidden = !weightsOnly;
		settingsPanel.hidden = fixed;
		element(doc, 'estimate').hidden = fixed;
		selected = fixed ? undefined : model;
		element<HTMLAnchorElement>(doc, 'demo').href = demoPath(selected?.id);
		if (fixed) {
			element(doc, 'actions').hidden = true;
			if (isRecipe) {
				showRecipe(model);
			} else {
				latest = undefined;
				result.hidden = false;
				element(doc, 'wait').hidden = true;
				renderWeightsOnly(doc, model);
			}
			saveSettings();
			return;
		}
		updateOptions(model);
		restoreEstimate(model);
		render();
		if (model) {
			saveSettings();
		}
		// Don't count the initial render as a user selection.
		if (selection) {
			recordResult();
		}
	});
	const fields = [sglang, element(doc, 'vllm'), fp8, element(doc, 'bf16'), context, sequences];
	const update = () => {
		render();
		saveSettings();
	};
	for (const field of fields) {
		field.addEventListener('input', update);
		// Range inputs render continuously. Only count the committed setting.
		field.addEventListener('change', () =>
			recordResult(field === sglang || field.id === 'fit-vllm')
		);
	}
	cloudInit.removeAttribute('inert');
	calculator.dataset.ready = 'true';
	calculator.removeAttribute('inert');
}
