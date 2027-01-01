import type { FitSelection } from '@/lib/fit-analytics.ts';
import type { ModelPage } from '@/lib/fit-catalog.ts';
import { batchViews } from '@/lib/fit-chart-data.ts';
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
import type { BenchmarkUpdates, ThroughputUpdate } from '@/lib/fit-history.ts';
import {
	benchmarkContext,
	benchmarkRates,
	ENERGY_METHOD,
	measurementDate,
} from '@/lib/fit-history.ts';
import { LAUNCH_BLOCKED, launchBlocked, recipeBlocked } from '@/lib/fit-launch.ts';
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
	checkpointUrl,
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
	isDisaggregated,
	launchWarning,
	measuredMemory,
	nodeLabel,
	parseRecipeURL,
	recipeName,
	recipePrompt,
	recipeRuntime,
	recipeSummary,
	replayCommand,
	SGLANG_BROWSE,
	SGLANG_ROOT,
	testedBuild,
	testStatus,
	VLLM_BROWSE,
	WORLDFLOW_MODEL,
	WORLDFLOW_POSTER,
	WORLDFLOW_START,
} from '@/lib/serving-recipes.ts';
import { checkpointLabel, GGUF_UNAVAILABLE, ggufVariant } from '@/lib/step-gguf.ts';
import { renderParameters, setupHint } from '@/scripts/command-parameters.ts';
import { renderInstruction } from '@/scripts/copy-command.ts';
import { initializeFitAnalytics } from '@/scripts/fit-analytics.ts';
import { showChart } from '@/scripts/fit-charts.ts';
import { setupConfigurations } from '@/scripts/fit-configurations.ts';
import { element } from '@/scripts/fit-element.ts';
import { setupRecipeHistory } from '@/scripts/fit-history.ts';
import { rememberDisclosure, replaceLink, setOption, sharedOption } from '@/scripts/fit-url.ts';
import { showValidation } from '@/scripts/fit-validation.ts';
import { initializeModelDirectory } from '@/scripts/model-directory.ts';
import { setupModelSearch, testedDate } from '@/scripts/model-picker.ts';
import { RENTAL_OPTIONS } from '@/scripts/rental-attribution.ts';
import { clearSglangParams, setupSglangPlayground } from '@/scripts/sglang-playground.ts';

const RATE_LIMIT = 'Too many attempts. Wait a minute and try again.';
const LOOKUP_FAILURE = 'Hugging Face is unavailable. Try again or select a preset.';
const RECIPE_FAILURE = 'We couldn’t load this recipe. Try again later.';
const LOOKUP_ERRORS = new Set([RATE_LIMIT, LOOKUP_FAILURE, RECIPE_FAILURE, MODEL_REFRESH_MESSAGE]);
const BLOCKED_LAUNCHES = new Set([LAUNCH_BLOCKED, GGUF_UNAVAILABLE]);
const WEIGHT_LIMITATIONS: Record<string, string> = {
	'OpenUncensored/GLM-5.4-Uncensored':
		'In our MI300X test, the Transformers version bundled with vLLM didn’t recognize the glm_loop architecture.',
	'OpenUncensored/NemoChonk-Nano-95B-A7B-Uncensored':
		'In our MI300X test, the vLLM build didn’t support mistral5 quantization on ROCm.',
};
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
	tool?: ServingRecipe['engine'] | 'curl' | 'vLLM Router' | 'SGLang Router'
) {
	const button = element(doc, `${id}-copy`);
	const code = element(doc, id);
	// Server-rendered commands already have copy text but no interactive parameters.
	if (button.dataset.copyCommandText === command && code.firstElementChild) {
		return;
	}
	if (tool) {
		renderParameters(code, element(doc, `${id}-hints`), command, tool);
	} else {
		code.textContent = command;
	}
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
	element(doc, 'terms').textContent =
		WEIGHT_LIMITATIONS[model.id] ?? 'MI300X compatibility: unverified';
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

function validatedRecipe(recipe?: ServingRecipe) {
	if (recipe?.checkpoint && recipe.engine && recipeBlocked(recipe)) {
		return LAUNCH_BLOCKED;
	}
	return recipe?.commands?.length &&
		recipe.checkpoint &&
		recipe.checkCommand &&
		recipe.engine &&
		recipe.source
		? recipe
		: MODEL_REFRESH_MESSAGE;
}

// Only a build-time selection can opt into a reviewed launch. A pasted URL or
// a response from the live recipe service must still pass the stock launch guard.
async function lookupExperiment(site: Window, choice: ModelChoice, signal: AbortSignal) {
	const base = `/recipe-launch/${choice.id}`;
	try {
		const response = await site.fetch(`${base}.json`, { signal, redirect: 'error' });
		if (response.ok) {
			const recipe: ServingRecipe = await response.json();
			if (
				recipe.checkpoint === choice.checkpoint &&
				recipe.source === choice.value &&
				recipe.launcher === `${base}.sh` &&
				recipe.manualOnly &&
				Array.isArray(recipe.commands) &&
				recipe.commands.length === 1 &&
				recipe.testedAt === choice.testedAt &&
				recipe.checkCommand
			) {
				return recipe;
			}
		}
	} catch {
		return RECIPE_FAILURE;
	}
	return MODEL_REFRESH_MESSAGE;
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
				return validatedRecipe(recipe);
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

function saveModel(site: Window, choice?: ModelChoice, fromDirectory = false) {
	const url = new URL(site.location.href);
	const params = url.searchParams;
	setOption(params, 'model', choice?.id ?? false);
	setOption(params, 'recipe', choice?.id === CUSTOM_MODEL.id && choice.value);
	clearSglangParams(params);
	for (const key of [
		'engine',
		'precision',
		'context',
		'sequences',
		'node',
		'omp',
		'open',
		'closed',
		'historyPage',
		'historyFilter',
		'replay',
	]) {
		params.delete(key);
	}
	if (fromDirectory || legacyModel(url.hash) !== null) {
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
	if (recipe?.engine === 'vLLM' && !recipe.template) {
		// The parser can append the default hardware after an explicit variant.
		const page = new URL(recipe.page);
		page.searchParams.sort();
		return choices.find(({ value, live }) => live && value === page.href);
	}
	const canonical = recipe?.page.href ?? presetModel(id)?.id;
	if (!canonical) {
		const key = id.toLowerCase();
		return choices.find(({ lookup, value }) => lookup && value.toLowerCase() === key);
	}
	return (
		choices.find(({ value, experimental }) => !experimental && value === canonical) ??
		cookbookChoice(choices, recipe)
	);
}

function restoreModel(site: Window, choices: ModelChoice[], initial?: string) {
	const url = new URL(site.location.href);
	const id = sharedOption(url.searchParams, 'model');
	const legacy = legacyModel(url.hash);
	const matches = (choice: ModelChoice) =>
		id === undefined ? choice.value === legacy : choice.id === id;
	let shared = matches(CUSTOM_MODEL) ? CUSTOM_MODEL : choices.find(matches);
	// Published weights links predate the vLLM guide and have no engine prefix.
	if (!shared && id?.startsWith('openuncensored-')) {
		shared = choices.find((choice) => choice.id === `vllm-${id}`);
	}
	if (!shared) {
		return choices.find((choice) => choice.value === initial) ?? CUSTOM_MODEL;
	}
	if (legacy !== null) {
		url.hash = '';
	}
	if (legacy !== null || shared.id !== id) {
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

function connectGuides(
	doc: Document,
	choices: ModelChoice[],
	select: (choice: ModelChoice) => void
) {
	const directory = doc.querySelector<HTMLElement>('[data-model-directory]');
	const view = doc.defaultView;
	directory?.addEventListener('click', (event) => {
		if (
			event.defaultPrevented ||
			event.button !== 0 ||
			event.metaKey ||
			event.ctrlKey ||
			event.altKey ||
			event.shiftKey
		) {
			return;
		}
		const target = view && event.target instanceof view.Element ? event.target : null;
		const link = target?.closest<HTMLAnchorElement>('.fit-guide > a[href]');
		if (
			!link ||
			link.target ||
			link.hasAttribute('download') ||
			link.origin !== view?.location.origin
		) {
			return;
		}
		const id =
			link.dataset.modelChoice ??
			new URL(link.href).searchParams.get('model') ??
			link.parentElement?.querySelector<HTMLElement>('[data-model-choice]')?.dataset
				.modelChoice;
		const choice = choices.find((entry) => entry.id === id);
		if (choice) {
			event.preventDefault();
			select(choice);
		}
	});
}

function setupModelPicker(
	calculator: HTMLElement,
	site: Window,
	analytics: ReturnType<typeof initializeFitAnalytics>,
	onSelect: (value?: Selection, selection?: FitSelection, blockedId?: string) => void
) {
	const doc = calculator.ownerDocument;
	const sections = calculator.querySelectorAll<HTMLDetailsElement>(
		'details[id^="fit-"]:not(#fit-history details)'
	);
	let disclosures: AbortController | undefined;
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
	const showConfigurations = setupConfigurations(doc, choices, (choice) => choose(choice));
	const showHistory = setupRecipeHistory(doc, site);
	let chart: AbortController | undefined;
	const select = (value?: Selection, selection?: FitSelection, blockedId?: string) => {
		disclosures?.abort();
		showConfigurations(current, value);
		const recipe = value && 'commands' in value ? value : undefined;
		const updates =
			recipe?.benchmark && recipe.testedAt === current.testedAt
				? current.benchmarks
				: undefined;
		chart?.abort();
		chart = renderRecipeStatus(doc, recipe, updates);
		const panel = element(doc, 'validation');
		panel.replaceChildren();
		const validation =
			recipe?.testedAt && recipe.testedAt === current.testedAt
				? current.validation
				: undefined;
		panel.hidden = !validation;
		if (validation) {
			renderMeasurementDate(doc, validation.at);
			showValidation(panel, validation);
		}
		onSelect(value, selection, blockedId);
		// Apply the shared state after the model's automatic expansions, not during them.
		disclosures = new AbortController();
		for (const section of sections) {
			const key = section.id.slice(4);
			// Sizing can switch a bare-metal estimate to a VM without reselecting the model.
			if (
				key !== 'cloud-init' &&
				(section.hidden || section.firstElementChild?.hasAttribute('hidden'))
			) {
				continue;
			}
			const automatic =
				key === 'sizing' ||
				key === 'playground' ||
				key === 'cloud-init' ||
				key === 'import';
			rememberDisclosure(section, key, disclosures.signal, automatic && section.open);
		}
	};
	const custom = element<HTMLDetailsElement>(doc, 'import');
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
			chart?.abort();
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
		disclosures?.abort();
		current = choice ?? CUSTOM_MODEL;
		display(choice);
		if (!custom.contains(doc.activeElement)) {
			custom.open = current.id === CUSTOM_MODEL.id;
		}
		selectGuide?.(current.id);
		if (current.value || !choice) {
			repo.value = current.value;
		}
		showConfigurations(current);
		if (current.checkpoint) {
			showHistory(current);
		} else {
			showHistory();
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
	// A pasted cookbook URL can share its source with a different, reviewed launcher.
	const localRecipe = () =>
		current.id === CUSTOM_MODEL.id
			? undefined
			: recipes.find(({ selection }) => selection === current.value);
	const choose = (choice?: ModelChoice, userSelected = true, fromDirectory = false) => {
		resetLookup();
		const isRecipe = displayChoice(choice);
		if (userSelected) {
			saveModel(site, choice, fromDirectory);
		}
		if (current.blocked) {
			configure(undefined, false);
			select(undefined, undefined, current.checkpoint);
			status.textContent = current.blockedReason ?? LAUNCH_BLOCKED;
			return;
		}
		const local = localRecipe();
		if ((isRecipe || current.lookup) && !local) {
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
	if (selectGuide) {
		connectGuides(doc, choices, (choice) => {
			choose(choice, true, true);
			const workspace = element(doc, 'workspace');
			workspace.focus({ preventScroll: true });
			workspace.scrollIntoView({ block: 'start' });
		});
	}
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
	const invalid = (message: string) => {
		custom.open = true;
		repo.setAttribute('aria-invalid', 'true');
		repo.setAttribute('aria-describedby', status.id);
		status.textContent = message;
	};
	const showError = (message: string, recipe?: RecipeLink) => {
		const blocked = BLOCKED_LAUNCHES.has(message);
		if (blocked || LOOKUP_ERRORS.has(message)) {
			status.textContent = message;
		} else {
			invalid(message);
		}
		if (recipe?.engine === 'vLLM' && !blocked && !current.blocked) {
			const link = doc.createElement('a');
			link.href = recipe.page.href;
			link.className = 'underline underline-offset-4';
			link.textContent = 'Open the original vLLM recipe';
			status.append(' ', link);
		}
	};
	const startLookup = (userSelected: boolean, recipe?: RecipeLink) => {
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
	const rejectLookup = (
		message: string,
		checkpoint: string,
		source: ReturnType<typeof startLookup>,
		recipe?: RecipeLink
	) => {
		configure(undefined, false);
		const failedId =
			current.checkpoint || (BLOCKED_LAUNCHES.has(message) ? checkpoint : undefined);
		select(undefined, undefined, failedId);
		analytics.recipe(catalogRecipe(current), true);
		if (source) {
			analytics.lookup(source, message === RATE_LIMIT ? 'rate_limited' : 'error');
		}
		showError(message, recipe);
	};
	const acceptLookup = (result: Selection, source: ReturnType<typeof startLookup>) => {
		if (source) {
			analytics.lookup(source, 'success');
		}
		select('commands' in result ? configure(result, !!current.value) : result, source);
		if ('commands' in result) {
			analytics.recipe(catalogRecipe(current));
		}
	};
	const lookupChoice = (id: string, userSelected: boolean, recipe?: RecipeLink) => {
		if (current.value) {
			return current;
		}
		const choice = pastedChoice(choices, id, recipe);
		if (choice && choice.id !== CUSTOM_MODEL.id) {
			displayChoice(choice);
			saveModel(site, choice);
			if (userSelected) {
				analytics.search(catalogRecipe(choice));
			}
		}
		return choice;
	};
	const runLookup = async (userSelected: boolean) => {
		if (!button || button.disabled) {
			return;
		}
		const input = current.value || repo.value.trim();
		const recipe = parseRecipeURL(input);
		const id = recipe?.id ?? ggufVariant(input)?.checkpoint ?? repositoryId(input);
		if (!id) {
			if (userSelected) {
				analytics.lookup('unknown', 'invalid');
			}
			invalid(lookupHelp(input));
			repo.focus();
			return;
		}
		if (current.blocked || localRecipe()) {
			choose(current, false);
			return;
		}
		await requestLookup(id, userSelected, recipe);
	};
	const requestLookup = async (id: string, userSelected: boolean, recipe?: RecipeLink) => {
		resetLookup();
		const choice = lookupChoice(id, userSelected, recipe);
		if (choice?.blocked) {
			choose(choice, false);
			return;
		}
		const request = new AbortController();
		setPending(request);
		const source = startLookup(userSelected, recipe);
		const checkpoint = choice?.checkpoint || id;
		element(doc, 'loading-name').textContent = checkpointLabel(checkpoint);
		// A pinned boot file is keyed by recipe ID, not by variant.
		const example = !!choice && !recipe?.page.hash && !choice.live;
		const result = choice?.experimental
			? await lookupExperiment(site, choice, request.signal)
			: await lookupModel(site, form, id, example, request.signal, recipe?.page);
		if (request.signal.aborted) {
			return;
		}
		setPending();
		if (typeof result === 'string') {
			rejectLookup(result, checkpoint, source, recipe);
			return;
		}
		// Never put arbitrary cookbook parameters into browser history before validation.
		if (choice?.id === CUSTOM_MODEL.id && !current.value) {
			displayChoice(choice);
			saveModel(site, choice);
		}
		acceptLookup(result, source);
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
		element(doc, 'estimate-only').hidden =
			!model?.checkpoint || launchBlocked(model.id, checkpoint?.sglang ? 'sglang' : 'vllm');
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

function renderMeasurementDate(doc: Document, at?: string) {
	const date = element<HTMLTimeElement>(doc, 'tested-date');
	if (at) {
		date.dateTime = at;
		date.textContent = measurementDate(at);
	} else {
		date.removeAttribute('datetime');
		date.textContent = '';
	}
}

function renderRecipeStatus(doc: Document, recipe?: ServingRecipe, updates?: BenchmarkUpdates) {
	const alternative = updates?.testedLauncher;
	const launch = element(doc, 'tested-launch');
	if (alternative || !launch.hidden) {
		launch.hidden = !alternative;
		const script = element<HTMLAnchorElement>(doc, 'tested-script');
		if (alternative) {
			script.href = alternative.path;
		} else {
			script.removeAttribute('href');
		}
		element(doc, 'tested-serve-label').textContent = alternative
			? `Start ${testedBuild(recipe)} · Tested`
			: '';
		renderCommand(doc, 'tested-serve', alternative?.command ?? '');
	}
	const tested = element(doc, 'tested');
	tested.textContent = testStatus(recipe);
	tested.hidden = !recipe?.testedVersion;
	renderMeasurementDate(doc, updates?.retest.at ?? recipe?.testedAt);
	const change = element(doc, 'launch-change');
	change.textContent = launchWarning(recipe);
	change.hidden = !change.textContent;
	renderTools(doc, recipe && recipeTools(recipe));
	const benchmark = recipe?.benchmark;
	element(doc, 'benchmark').hidden = !benchmark;
	element(doc, 'benchmark-build').textContent = benchmark ? testedBuild(recipe) : '';
	element(doc, 'benchmark-context').textContent = benchmarkContext(benchmark?.workload);
	element(doc, 'benchmark-host').textContent = benchmark
		? benchmarkHost(benchmark, updates?.retest.bareMetal)
		: '';
	element(doc, 'benchmark-details').textContent = benchmark ? benchmarkMethod(benchmark) : '';
	const rates = benchmark ? benchmarkRates(benchmark, updates) : [];
	const energy = updates?.retest.energy;
	renderRates(doc, rates, energy);
	if (!rates.length) {
		return;
	}
	const chart = new AbortController();
	showChart(element(doc, 'benchmark-chart'), batchViews(rates, energy), chart.signal);
	return chart;
}

function renderRates(
	doc: Document,
	rates: ThroughputUpdate['throughput'],
	energy?: ThroughputUpdate['energy']
) {
	element(doc, 'power-heading').hidden = !energy;
	element(doc, 'energy-heading').hidden = !energy;
	element(doc, 'energy-method').textContent = energy ? ENERGY_METHOD : '';
	const body = element(doc, 'benchmark-rates');
	let index = 0;
	for (const [count, rate] of rates) {
		let row = body.children[index];
		if (!row) {
			row = doc.createElement('tr');
			const header = doc.createElement('th');
			header.scope = 'row';
			row.append(header, doc.createElement('td'));
			body.append(row);
		}
		if (energy && row.childElementCount === 2) {
			row.append(doc.createElement('td'), doc.createElement('td'));
		}
		const [requests, throughput, power, joules] = row.children;
		requests.textContent = String(count);
		throughput.id = `fit-throughput-${count}`;
		throughput.textContent = rate;
		if (energy) {
			power.textContent = energy[count]?.watts ?? '—';
			joules.textContent = energy[count]?.joulesPerToken ?? '—';
		} else if (power) {
			power.remove();
			joules.remove();
		}
		index += 1;
	}
	while (body.childElementCount > index) {
		body.children[index].remove();
	}
}

function renderReplay(doc: Document, { replay }: Pick<ServingRecipe, 'replay'>) {
	const panel = element<HTMLDetailsElement>(doc, 'replay');
	const point = element<HTMLSelectElement>(doc, 'replay-point');
	panel.hidden = !replay;
	panel.open = false;
	point.onchange = null;
	if (!replay) {
		return;
	}
	element(doc, 'replay-instructions').textContent = replay.instructions;
	element(doc, 'replay-label').textContent = replay.unit;
	point.replaceChildren(
		...replay.points.map(({ concurrency }) => {
			const option = doc.createElement('option');
			option.textContent = String(concurrency);
			return option;
		})
	);
	point.disabled = replay.points.length === 1;
	const requested = sharedOption(new URLSearchParams(doc.location.search), 'replay');
	const selected = replay.points.findIndex(
		({ concurrency }) => String(concurrency) === requested
	);
	point.selectedIndex = Math.max(0, selected);
	const showPoint = () => {
		const index = point.selectedIndex;
		const { url, date, outputPerGpu } = replay.points[index];
		element<HTMLAnchorElement>(doc, 'replay-source').href = url;
		element(doc, 'replay-rate').textContent =
			` (${date}): ${formatThroughput(outputPerGpu)} output tokens/s per GPU`;
		renderCommand(doc, 'client', replayCommand(replay, index));
	};
	point.onchange = showPoint;
	showPoint();
}

function renderRecipePrompt(doc: Document, recipe?: ServingRecipe) {
	const panel = element<HTMLDetailsElement>(doc, 'ai-prompt');
	const copy = element(doc, 'prompt-copy');
	const prompt = recipe && recipePrompt(recipe);
	panel.hidden = !recipe;
	if (copy.dataset.copyCommandText === prompt) {
		return;
	}
	panel.open = false;
	renderCommand(doc, 'prompt', prompt ?? '');
	if (!prompt) {
		delete copy.dataset.copyCommandText;
	}
}

function renderRecipe(doc: Document, recipe: ServingRecipe, sharedNode?: string) {
	const { commands, engine, gpus } = recipe;
	const cluster = commands.length > 1;
	const { title, rate, terms, checkLabel, startLabel } = recipeSummary(recipe);
	renderTitle(doc, title);
	const name = recipeName(recipe);
	element(doc, 'recipe-heading').textContent = `View ${name} launch commands`;
	const note = element(doc, 'recipe-note');
	renderInstruction(note, recipe.note ?? '');
	note.hidden = !recipe.note;
	element(doc, 'rate').textContent = rate;
	const disaggregated = isDisaggregated(recipe);
	renderRental(doc, rate && !cluster && !disaggregated ? gpus : null, 'recipe');
	element(doc, 'terms').textContent = disaggregated
		? `Per worker · Two machines required · ${terms}`
		: terms;
	element<HTMLAnchorElement>(doc, 'source').href = recipe.source;
	const launcher = element<HTMLAnchorElement>(doc, 'launcher');
	launcher.hidden = !recipe.launcher;
	if (recipe.launcher) {
		launcher.href = recipe.launcher;
	} else {
		launcher.removeAttribute('href');
	}
	element(doc, 'trust').hidden = !recipe.trustRemoteCode;
	element(doc, 'recipe-gated').hidden = !presetModel(recipe.checkpoint)?.gated;
	element(doc, 'cluster').hidden = !cluster;
	element(doc, 'runtime').textContent = recipeRuntime(recipe);
	const node = element<HTMLSelectElement>(doc, 'node');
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
			recipe.trustRemoteCode ? REMOTE_CODE_START : undefined,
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
	renderReplay(doc, recipe);
}

function showSample(doc: Document, sample: HTMLElement, worldflow: boolean) {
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
}

function checkpointSource(checkpoint: string, model?: Selection) {
	if (model && 'modelScopeRevision' in model && model.modelScopeRevision) {
		return `https://modelscope.cn/models/${checkpoint}/files?Revision=${model.modelScopeRevision}`;
	}
	if (model && 'weightBytes' in model) {
		return (
			ggufVariant(checkpoint)?.source ?? `${checkpointUrl(checkpoint)}/tree/${model.revision}`
		);
	}
	return checkpointUrl(checkpoint);
}

function showCheckpoint(doc: Document, model?: Selection, blockedId?: string) {
	const checkpoint = model && 'commands' in model ? model.checkpoint : (model?.id ?? blockedId);
	const worldflow = checkpoint === WORLDFLOW_MODEL;
	const id = checkpoint?.toLowerCase();
	for (const notice of doc.querySelectorAll<HTMLElement>('[data-fit-license]')) {
		notice.hidden = notice.dataset.fitLicense !== id;
	}
	const heading = doc.querySelector('#fit-heading');
	const display = checkpoint && checkpointLabel(checkpoint);
	const title = display?.split('/')[1] ?? 'Inference';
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
	showSample(doc, sample, worldflow);
	const hideOmp =
		worldflow || !!blockedId || !!(model && 'commands' in model && model.manualOnly);
	element(doc, 'cloud-omp-option').hidden = hideOmp;
	if (hideOmp) {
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
	if (checkpoint && display) {
		const name = element<HTMLAnchorElement>(doc, 'name');
		name.textContent = display;
		name.href = checkpointSource(checkpoint, model);
	}
}

function clearRecipeCommands(doc: Document, node: HTMLSelectElement, recipe: ServingRecipe) {
	node.onchange = null;
	renderCommand(doc, 'serve', '');
	renderCommand(doc, 'verify', '');
	if (recipe.routerCommand) {
		renderCommand(doc, 'router', '');
	}
	if (recipe.replay) {
		renderReplay(doc, {});
		renderCommand(doc, 'client', '');
	}
}

function setupSizing(doc: Document, workload: HTMLElement, settings: HTMLElement) {
	const sizing = element<HTMLDetailsElement>(doc, 'sizing');
	const toggle = element(doc, 'sizing-toggle');
	return (adjustable: boolean, changed: boolean, shared: boolean) => {
		const moved = adjustable !== (workload.parentElement === sizing);
		if (moved && adjustable) {
			toggle.after(workload);
		} else if (moved) {
			settings.after(workload);
		}
		if (changed || moved) {
			toggle.hidden = !adjustable;
			sizing.open = !adjustable || shared;
		}
	};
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
	const replayPoint = element<HTMLSelectElement>(doc, 'replay-point');
	const settingsPanel = element(doc, 'settings');
	const workload = element(doc, 'workload');
	const recipePanel = element<HTMLDetailsElement>(doc, 'recipe');
	const showSizing = setupSizing(doc, workload, settingsPanel);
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
		setOption(
			query,
			'replay',
			!!recipe?.replay && replayPoint.selectedIndex > 0 && replayPoint.value
		);
		setOption(query, 'omp', cloud && omp.checked && 1);
		replaceLink(site, url);
	};
	omp.addEventListener('change', saveSettings);
	node.addEventListener('change', saveSettings);
	replayPoint.addEventListener('change', saveSettings);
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
			element(doc, 'actions').hidden = true;
			element(doc, 'launch').hidden = true;
			renderCommand(doc, 'command', '');
			renderCommand(doc, 'check', '');
			renderCloudInit(doc, undefined, '', null);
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
	const setRecipe = (next?: ServingRecipe) => {
		if (!next && recipe) {
			clearRecipeCommands(doc, node, recipe);
		}
		const changed = recipe?.source !== next?.source;
		if (changed) {
			recipePanel.open = false;
		}
		recipe = next;
		const adjustable = !!recipe?.memory?.layout;
		const query = adjustable && new URLSearchParams(site.location.search);
		showSizing(adjustable, changed, query && (query.has('context') || query.has('sequences')));
		recipePanel.hidden = !recipe;
		renderRecipePrompt(doc, recipe);
		element(doc, 'recipe-instructions').hidden = !recipe;
		element(doc, 'rental').hidden = !recipe;
		element(doc, 'node-picker').hidden = !recipe || recipe.commands.length <= 1;
		element(doc, 'recipe-memory').hidden = !recipe || (recipe.port === null && !recipe.memory);
		element(doc, 'model-notes').hidden = !!recipe;
	};
	setupModelPicker(calculator, site, analytics, (model, selection, blockedId) => {
		if (model && selection) {
			analytics.select(selection);
		}
		doc.documentElement.removeAttribute('data-fit-restore');
		element(doc, 'output').style.removeProperty('min-height');
		const isRecipe = !!model && 'commands' in model;
		showCheckpoint(doc, model, blockedId);
		const weightsOnly = !!model && 'weightBytes' in model;
		const fixed = isRecipe || weightsOnly;
		setRecipe(isRecipe ? model : undefined);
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
