import launchers from '@/data/recipes/launchers.json';
import type { ModelPage } from '@/lib/fit-catalog.ts';
import { fitSelectionId, MODEL_PAGES } from '@/lib/fit-catalog.ts';
import {
	FIT_ORIGIN,
	modelCloudInitPath,
	recipeCloudInitPath,
	supportsCloudInit,
} from '@/lib/fit-cloud-init.ts';
import { LAUNCH_BLOCKED, launchBlocked, recipeBlocked } from '@/lib/fit-launch.ts';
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
	estimateFit,
	MAX_SEQUENCES,
	parseSettings,
} from '@/lib/model-fit.ts';
import { PENANCE_BASE, PENANCE_MODEL } from '@/lib/penance.ts';
import {
	launchWarning,
	measuredMemory,
	recipeRuntime,
	WORLDFLOW_MODEL,
} from '@/lib/serving-recipes.ts';
import { ggufVariant } from '@/lib/step-gguf.ts';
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

type RecipeChoice = ModelPage['recipes'][number];

// Agent tools describe the manual launch at calculatorUrl. Never give them the
// upstream command or its automatic boot settings when a guide replaces it.
const manualGuides = new Map(
	Object.entries(launchers).flatMap(([id, pin]) =>
		'guide' in pin ? [[id, pin.guide] as const] : []
	)
);

function agentChoice(choice: RecipeChoice) {
	const { recipe, selection } = choice;
	const id = fitSelectionId(selection);
	const guide = manualGuides.get(id);
	if (!guide) {
		return choice;
	}
	return {
		selection,
		recipe: {
			...recipe,
			example: undefined,
			gpus: guide.gpus,
			launchVersion: guide.version,
			manualOnly: true,
			note: `Experimental setup. ${guide.note}`,
			source: `${FIT_ORIGIN}/recipe-launch/${id}.sh`,
			testedVersion: guide.version,
			trustRemoteCode: guide.trustRemoteCode,
			variant: 'Experimental',
		},
	};
}

const calculatorUrl = (selection: string) =>
	`${FIT_ORIGIN}/will-it-fit?model=${fitSelectionId(selection)}`;

function recipeInfo({ recipe, selection }: RecipeChoice) {
	return {
		engine: recipe.engine.toLowerCase(),
		...(recipe.servedModelName && { servedModelName: recipe.servedModelName }),
		...(recipe.checkpoint === PENANCE_MODEL && {
			baseModel: { checkpoint: PENANCE_BASE, revision: pinnedRevision(PENANCE_BASE) },
		}),
		...(recipe.task && { task: recipe.task }),
		...(recipe.manualOnly && { manualOnly: true }),
		...(recipe.variant && { variant: recipe.variant }),
		...(recipe.launchVersion && { launchVersion: recipe.launchVersion }),
		tested: !!recipe.testedVersion,
		...(recipe.testedVersion && { testedVersion: recipe.testedVersion }),
		calculatorUrl: calculatorUrl(selection),
	};
}

const CATALOG = MODEL_PAGES.map(({ slug, checkpoint, recipes: choices, url }) => {
	const recipes = choices.filter(({ recipe }) => !recipeBlocked(recipe)).map(agentChoice);
	const demo = RECIPES.find((item) => item.model === checkpoint);
	const preset = presetModel(checkpoint);
	const byEngine = Object.groupBy(recipes, ({ recipe }) => recipe.engine.toLowerCase());
	const recipeEngines = Object.keys(byEngine);
	if (demo) {
		recipeEngines.push('demo');
	}
	let searchText = `${slug} ${checkpoint} ${recipeEngines.join(' ')}`;
	if (checkpoint === PENANCE_MODEL) {
		searchText += ` LoRA ${PENANCE_BASE}`;
	}
	const gguf = ggufVariant(checkpoint);
	if (gguf) {
		searchText += ` ${gguf.repository}`;
	}
	for (const { recipe } of recipes) {
		if (recipe.task) {
			searchText += ` ${recipe.task}`;
		}
		if (recipe.variant) {
			searchText += ` ${recipe.variant}`;
		}
		if (recipe.testedVersion) {
			searchText += ` tested ${recipe.testedVersion}`;
		}
	}
	return {
		byEngine,
		demo,
		preset,
		info: { slug, checkpoint, url: `${FIT_ORIGIN}${url}` },
		recipeEngines,
		recipes: recipes.map(recipeInfo),
		searchText: searchText.toLowerCase(),
	};
});

export function searchModels(query: string, offset: number) {
	const terms = query.trim().toLowerCase().split(WHITESPACE);
	const matches = query
		? CATALOG.filter(({ searchText }) => terms.every((term) => searchText.includes(term)))
		: CATALOG;
	const end = offset + PAGE_SIZE;
	const models = matches.slice(offset, end).map(({ info, preset, recipeEngines, recipes }) => ({
		...info,
		canEstimate: !!preset,
		...(preset && { maxContext: preset.maxContext }),
		recipeEngines,
		recipes,
	}));
	return { models, total: matches.length, nextOffset: end < matches.length ? end : null };
}

function findModel(model: string) {
	const input = model.trim();
	const id = (ggufVariant(input)?.checkpoint ?? input).toLowerCase();
	return CATALOG.find(({ info }) => info.slug === id || info.checkpoint.toLowerCase() === id);
}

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
	if (launchBlocked(preset.id, settings.engine)) {
		return { error: LAUNCH_BLOCKED };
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

function recipeSetup({ recipe }: RecipeChoice, gated: boolean) {
	if (recipe.manualOnly) {
		return { cloudInitUrl: null, automaticStart: false, setup: null };
	}
	if (recipe.example && recipe.commands.length === 1 && supportsCloudInit(recipe.gpus)) {
		const path = recipeCloudInitPath(recipe.example, 0);
		if (recipe.checkpoint === WORLDFLOW_MODEL) {
			return {
				cloudInitUrl: `${FIT_ORIGIN}${path}`,
				automaticStart: true,
				setup: recipeRuntime(recipe),
			};
		}
		return cloudInit(path, gated || recipe.trustRemoteCode);
	}
	return { cloudInitUrl: null, automaticStart: false, setup: recipeRuntime(recipe) };
}

function recipeDetails(choice: RecipeChoice, gated: boolean) {
	const { commands, gpus, note, source, trustRemoteCode } = choice.recipe;
	const warnings = gated ? [GATED] : [];
	const change = launchWarning(choice.recipe);
	if (change) {
		warnings.push(change);
	}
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
	const measured = measuredMemory(choice.recipe);
	if (measured) {
		warnings.push(measured);
	}
	return { ...recipeInfo(choice), sourceUrl: source, gpus, trustRemoteCode, warnings };
}

export function getRecipe(
	model: string,
	engine: 'vllm' | 'sglang' | 'llama.cpp' | 'pytorch' | 'demo'
): Record<string, unknown> {
	const entry = findModel(model);
	if (launchBlocked(entry?.info.checkpoint ?? model.trim(), engine)) {
		return { error: LAUNCH_BLOCKED };
	}
	if (!entry) {
		return { error: UNKNOWN_MODEL };
	}
	const { info, byEngine, preset, demo } = entry;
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
	const choices = byEngine[engine];
	if (!choices) {
		return { error: NO_RECIPE };
	}
	// Keep the original cookbook selection as the default for existing clients.
	const [selected, ...alternatives] = choices;
	const { recipe } = selected;
	const gated = !!preset?.gated;
	return {
		...info,
		...recipeDetails(selected, gated),
		revision: pinnedRevision(info.checkpoint),
		gpu: GPU,
		machines: recipe.commands.length,
		gated,
		...recipeSetup(selected, gated),
		...(alternatives.length > 0 && {
			alternatives: alternatives.map((choice) => ({
				...recipeDetails(choice, gated),
				setup: choice.recipe.manualOnly
					? null
					: 'Open this alternative’s calculatorUrl and review the commands. Run the launch command over SSH, then run the check in a second SSH session.',
			})),
		}),
	};
}
