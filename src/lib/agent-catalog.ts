import type { ModelPage } from '@/lib/fit-catalog.ts';
import { MODEL_PAGES } from '@/lib/fit-catalog.ts';
import {
	FIT_ORIGIN,
	modelCloudInitPath,
	recipeCloudInitPath,
	supportsCloudInit,
} from '@/lib/fit-cloud-init.ts';
import { presetModel } from '@/lib/fit-models.ts';
import {
	DEMO_VERIFICATION_SCOPE,
	RECIPES,
	recipePath,
	recipeURL,
} from '@/lib/inference-recipes.ts';
import { inlineCode } from '@/lib/inline-code.ts';
import {
	contextOptions,
	DEFAULT_FIT_SETTINGS,
	ENGINES,
	estimateFit,
	MAX_SEQUENCES,
	parseSettings,
} from '@/lib/model-fit.ts';
import { parseRecipeURL, recipeRuntime } from '@/lib/serving-recipes.ts';
import { pinnedRevision } from '@/worker/recipe-commands.ts';

const GPU = 'AMD MI300X';
const PAGE_SIZE = 10;
const WHITESPACE = /\s+/u;
const UNKNOWN_MODEL = 'Use an exact slug or checkpoint from hotaisle_search_models.';
const NO_RECIPE =
	'No reviewed recipe for this engine. Check recipeEngines or use hotaisle_estimate_fit if canEstimate is true.';
const GATED =
	'Get Hugging Face approval before renting. Enter a read-only token only on the machine over SSH, never in chat, a URL or YAML.';
const REMOTE_CODE =
	'This recipe runs publisher code. Review the pinned revision and proceed only if you trust it.';

const CATALOG = MODEL_PAGES.map((page) => {
	const { slug, checkpoint, recipes, url } = page;
	const demo = RECIPES.find((item) => item.model === checkpoint);
	const preset = presetModel(checkpoint);
	const recipeEngines = recipes.map(({ recipe }) => recipe.engine.toLowerCase());
	if (demo) {
		recipeEngines.push('demo');
	}
	return {
		page,
		demo,
		preset,
		info: { slug, checkpoint, url: `${FIT_ORIGIN}${url}` },
		recipeEngines,
		searchText: `${slug} ${checkpoint} ${recipeEngines.join(' ')}`.toLowerCase(),
	};
});

export function searchModels(query: string, offset: number) {
	const terms = query.trim().toLowerCase().split(WHITESPACE);
	const matches = query
		? CATALOG.filter(({ searchText }) => terms.every((term) => searchText.includes(term)))
		: CATALOG;
	const end = offset + PAGE_SIZE;
	const models = matches.slice(offset, end).map(({ info, preset, recipeEngines }) => ({
		...info,
		canEstimate: !!preset,
		...(preset && { maxContext: preset.maxContext }),
		recipeEngines,
	}));
	return { models, total: matches.length, nextOffset: end < matches.length ? end : null };
}

function findModel(model: string) {
	const id = model.trim().toLowerCase();
	return CATALOG.find(({ info }) => info.slug === id || info.checkpoint.toLowerCase() === id);
}

const calculatorUrl = (model: string) =>
	`${FIT_ORIGIN}/will-it-fit#${new URLSearchParams({ model })}`;

function cloudInit(path: string, manual: boolean) {
	return {
		cloudInitUrl: `${FIT_ORIGIN}${path}`,
		automaticStart: !manual,
		setup: manual
			? 'Review the YAML before use. It prepares the VM but requires manual startup over SSH.'
			: 'Review the YAML before use. The VM downloads the model and starts the server on boot.',
	};
}

export function estimateModel(model: string, options: Record<string, unknown>) {
	const entry = findModel(model);
	if (!entry) {
		return { error: UNKNOWN_MODEL };
	}
	const { info, preset } = entry;
	if (!preset) {
		return { error: 'No local memory estimate for this checkpoint. Use hotaisle_get_recipe.' };
	}
	const settings = parseSettings(preset, { ...DEFAULT_FIT_SETTINGS, ...options });
	if (!settings) {
		return {
			error: `Choose vllm or sglang, bf16 or fp8, 1–${MAX_SEQUENCES} sequences and a context of ${contextOptions(preset).join(', ')} tokens.`,
		};
	}
	const fit = estimateFit(preset, settings);
	const { gpus } = fit.title;
	const { capacity, weights, cache, reserve, remaining } = fit;
	const gated = !!preset.gated;
	const warnings = gated ? [GATED] : [];
	if (fit.launchNote) {
		warnings.push(fit.launchNote);
	}
	return {
		...info,
		...settings,
		revision: preset.revision,
		calculatorUrl: calculatorUrl(preset.id),
		gpu: GPU,
		fits: gpus !== null,
		gpus,
		...(gpus === null && { largestCompatibleGpus: fit.gpus }),
		memoryGB: { capacity, weights, cache, reserve, remaining },
		estimateNote: fit.estimateNote,
		gated,
		warnings,
		...(supportsCloudInit(gpus)
			? cloudInit(modelCloudInitPath(preset, settings), gated)
			: {
					cloudInitUrl: null,
					automaticStart: false,
					setup: gpus
						? 'Review the manual SSH setup in the calculator with these settings.'
						: null,
				}),
	};
}

function recipeSetup({ recipe, selection }: ModelPage['recipes'][number], gated: boolean) {
	// The YAML endpoint takes only an example ID, not a cookbook variant. A fragment
	// selects different weights; dropping it would silently boot the default model.
	const link = parseRecipeURL(selection);
	if (link && !link.page.hash && recipe.commands.length === 1 && supportsCloudInit(recipe.gpus)) {
		return cloudInit(
			recipeCloudInitPath(link.id, 0),
			gated || recipe.trustRemoteCode || !!recipe.sourceSetup
		);
	}
	return { cloudInitUrl: null, automaticStart: false, setup: recipeRuntime(recipe) };
}

export function getRecipe(
	model: string,
	engine: 'vllm' | 'sglang' | 'demo'
): Record<string, unknown> {
	const entry = findModel(model);
	if (!entry) {
		return { error: UNKNOWN_MODEL };
	}
	const { info, page, preset, demo } = entry;
	if (engine === 'demo') {
		if (!demo) {
			return { error: NO_RECIPE };
		}
		return {
			...info,
			engine,
			revision: demo.revision,
			gpu: GPU,
			gpus: 1,
			task: demo.task,
			minutes: demo.minutes,
			url: `${FIT_ORIGIN}${recipePath(demo)}`,
			cloudInitUrl: recipeURL(demo),
			automaticStart: true,
			setup: 'Review the YAML before use. After downloading the weights, the VM starts vLLM in a network-isolated container. Verify isolation over SSH.',
			warnings: [
				DEMO_VERIFICATION_SCOPE,
				'The VM does not expire. Release it to stop billing.',
			],
		};
	}
	const selected = page.recipes.find((item) => item.recipe.engine === ENGINES[engine].name);
	if (!selected) {
		return { error: NO_RECIPE };
	}
	const { recipe, selection } = selected;
	const { gpus, commands, trustRemoteCode, note } = recipe;
	const gated = !!preset?.gated;
	const warnings = gated ? [GATED] : [];
	if (trustRemoteCode) {
		warnings.push(REMOTE_CODE);
	}
	if (commands.length > 1) {
		warnings.push(
			'Use an isolated private network and start the head node before the workers.'
		);
	}
	if (note) {
		warnings.push(inlineCode(note, () => 'the check in the model guide').join(''));
	}
	return {
		...info,
		engine,
		revision: pinnedRevision(info.checkpoint),
		sourceUrl: recipe.source,
		calculatorUrl: calculatorUrl(selection),
		gpu: GPU,
		gpus,
		machines: commands.length,
		gated,
		trustRemoteCode,
		sourceBuild: !!recipe.sourceSetup,
		warnings,
		...recipeSetup(selected, gated),
	};
}
