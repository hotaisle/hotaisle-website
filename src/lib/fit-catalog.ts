import launchers from '@/data/recipes/launchers.json';
import vllm from '@/data/recipes/vllm.json';
import { LAUNCH_BLOCKED, launchBlocked, recipeBlocked } from '@/lib/fit-launch.ts';
import type { ParameterModel } from '@/lib/fit-models.ts';
import { FIT_MODELS } from '@/lib/fit-models.ts';
import { DEFAULT_FIT_SETTINGS, estimateFit } from '@/lib/model-fit.ts';
import { adapterNotice, OPEN_UNCENSORED } from '@/lib/open-uncensored.ts';
import { PENANCE_BASE, PENANCE_MODEL } from '@/lib/penance.ts';
import { recipesModel, recipesSelection } from '@/lib/recipes.ts';
import type { SearchResult } from '@/lib/search.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import {
	DEEPSEEK_MODEL,
	DEEPSEEK_TEMPLATE,
	RIVER_MODEL,
	RIVER_SOURCE,
	recipeName,
	vllmExample,
	WORLDFLOW_MODEL,
	WORLDFLOW_TEMPLATE,
} from '@/lib/serving-recipes.ts';
import { SGLANG_EXAMPLES } from '@/lib/sglang-examples.ts';
import { checkpointLabel, GGUF_EXAMPLES, GGUF_UNAVAILABLE, ggufVariant } from '@/lib/step-gguf.ts';
import { LIVE_VLLM_RECIPES } from '@/lib/vllm-catalog.ts';
import { fitExample } from '@/worker/fit-examples.ts';
import { INFERENCEX, inferenceXSource } from '@/worker/inferencex.ts';
import { loadSglangRecipe } from '@/worker/sglang-recipes.ts';

const SLUG_SEPARATOR = /[^a-z0-9]+/gu;
const selectionIds = new Map<string, string>();

// The original publisher keeps the unqualified guide, regardless of promotion order.
const GUIDE_OWNERS: Record<string, string> = {
	'GLM-4.6-FP8': 'zai-org',
	'GLM-5.2-FP8': 'zai-org',
	'Laguna-XS.2-FP8': 'poolside',
	'Qwen3-Coder-480B-A35B-Instruct-FP8': 'Qwen',
	'Qwen3-Next-80B-A3B-Instruct-FP8': 'Qwen',
	'Qwen3.6-27B-FP8': 'Qwen',
	'Qwen3.6-35B-A3B-FP8': 'Qwen',
	'WeVisOne-VL-4B': 'tencent',
};

export function modelLabel(checkpoint: string, label?: string) {
	const [publisher, model] = checkpoint.split('/');
	const owner = GUIDE_OWNERS[model];
	const name = label ?? model;
	if (publisher === 'OpenUncensored') {
		return checkpointLabel(checkpoint);
	}
	return owner && owner !== publisher ? `${publisher}/${name}` : name;
}

interface ModelEntry {
	checkpoint: string;
	preset?: ParameterModel;
	recipes: { recipe: ServingRecipe; selection: string }[];
}

// Resolve the same pinned configurations as the calculator, without a network lookup.
function collectModels() {
	const models = new Map<string, ModelEntry>();
	function entry(checkpoint: string): ModelEntry {
		let model = models.get(checkpoint);
		if (!model) {
			model = { checkpoint, recipes: [] };
			models.set(checkpoint, model);
		}
		return model;
	}
	function addExample(id: string, selection: string) {
		const recipe = fitExample(id);
		if (!recipe) {
			throw new Error(`Missing MI300X recipe: ${id}`);
		}
		if (!recipe.manualOnly) {
			recipe.example = id;
		}
		entry(recipe.checkpoint).recipes.push({ recipe, selection });
	}
	for (const preset of FIT_MODELS) {
		entry(preset.id).preset = preset;
	}
	const vllmRecipes = Object.entries(vllm.recipes);
	for (const [id, config] of vllmRecipes) {
		if (!('selectionId' in config)) {
			addExample(id, vllmExample(id, config).url);
		}
	}
	for (const { id, url } of SGLANG_EXAMPLES) {
		const page = new URL(url);
		const recipe = loadSglangRecipe({ engine: 'SGLang', id, page });
		// Cloud-init takes only an example ID. A variant can select different weights.
		if (!(page.hash || recipe.manualOnly)) {
			recipe.example = id;
		}
		entry(recipe.checkpoint).recipes.push({ recipe, selection: url });
	}
	// Keep the cookbook recipe as the default on the shared DeepSeek guide.
	addExample(DEEPSEEK_MODEL, DEEPSEEK_TEMPLATE);
	addExample(RIVER_MODEL, RIVER_SOURCE);
	addExample(WORLDFLOW_MODEL, WORLDFLOW_TEMPLATE);
	for (const [id, launch] of INFERENCEX) {
		const selection = inferenceXSource(launch);
		addExample(id, selection);
		selectionIds.set(selection, id);
	}
	for (const { checkpoint, id, source } of GGUF_EXAMPLES) {
		addExample(checkpoint, source);
		selectionIds.set(source, id);
	}
	// Append promoted live recipes without changing existing guide defaults or shared links.
	for (const [id, config] of vllmRecipes) {
		if ('selectionId' in config) {
			const { url } = vllmExample(id, config);
			addExample(id, url);
			selectionIds.set(url, config.selectionId);
		}
	}
	return models.values();
}

function modelPage({ checkpoint, preset, recipes }: ModelEntry) {
	const name = modelLabel(checkpoint);
	const slug = name.toLowerCase().replace(SLUG_SEPARATOR, '-');
	const estimate = preset && estimateFit(preset, DEFAULT_FIT_SETTINGS);
	const configurations = new Set(
		recipes.map(({ recipe }) => {
			const engine = recipe.replay ? `${recipe.engine} InferenceX` : recipeName(recipe);
			const { gpus, testedVersion } = recipe;
			const status = testedVersion ? `tested with ${testedVersion} on ` : '';
			return gpus ? `${engine} (${status}${gpus} × MI300X)` : engine;
		})
	);
	let description = `Run ${checkpoint} with ${Array.from(configurations).join(' or ')} on Hot Aisle. Check GPU pricing and copy the launch and verification commands.`;
	if (estimate) {
		description = `Estimate GPU memory and hourly cost for ${checkpoint} on AMD MI300X. Compare BF16 and FP8 and get vLLM or SGLang launch commands.`;
	} else if (recipes.every(({ recipe }) => recipeBlocked(recipe))) {
		description = `${checkpoint}: ${LAUNCH_BLOCKED}`;
	} else if (checkpoint === RIVER_MODEL) {
		description = `Run ${checkpoint} on eight MI300X GPUs with NVMe offload. Review storage requirements and copy the experimental PyTorch completion commands.`;
	} else if (checkpoint === WORLDFLOW_MODEL) {
		description = `Generate video from text with ${checkpoint} on one AMD MI300X. Watch the five-second sample, review the tested PyTorch setup and download cloud-init.`;
	}
	return {
		checkpoint,
		description,
		estimate,
		name,
		recipes,
		slug,
		title: `${name} on AMD MI300X`,
		url: recipesModel(slug),
	};
}

export const MODEL_PAGES = Array.from(collectModels(), modelPage).sort((a, b) =>
	a.name.localeCompare(b.name, 'en', { numeric: true })
);
export type ModelPage = (typeof MODEL_PAGES)[number];

// Only published experimental selections override the stock recipe's metadata.
export const experiments = new Map<string, { detail: string; testedAt: string }>();
for (const [id, pin] of Object.entries(launchers)) {
	if ('testedAt' in pin) {
		experiments.set(id, pin);
	}
}

function experimentalDescription(checkpoint: string) {
	return `Run ${checkpoint} on MI300X with a tested experimental launcher. Review the extra setup, test results and hourly cost.`;
}

// Preserve existing links when adding another configuration for the same engine.
for (const page of MODEL_PAGES) {
	const { checkpoint, slug, estimate, recipes } = page;
	if (estimate) {
		selectionIds.set(checkpoint, slug);
	}
	for (const { selection, recipe } of recipes) {
		if (!selectionIds.has(selection)) {
			const suffix = recipe.variant ? `-${recipe.variant.toLowerCase()}` : '';
			selectionIds.set(selection, `${recipe.engine.toLowerCase()}-${slug}${suffix}`);
		}
		if (!estimate && experiments.has(fitSelectionId(selection))) {
			page.description = experimentalDescription(checkpoint);
		}
	}
}

// Metadata-only entries have no guide or launch command. Once an exact
// checkpoint has a reviewed recipe it belongs to MODEL_PAGES instead.
const guided = new Set(MODEL_PAGES.map(({ checkpoint }) => checkpoint));
export const MODEL_LOOKUPS = OPEN_UNCENSORED.filter(
	({ checkpoint }) => !guided.has(checkpoint)
).map(({ checkpoint, adapterBase, license, precision }) => {
	const id = checkpoint.toLowerCase().replace(SLUG_SEPARATOR, '-');
	return {
		checkpoint,
		blockedReason: adapterBase && adapterNotice(adapterBase),
		detail: adapterBase
			? `LoRA adapter for ${adapterBase} · ${license}`
			: `${precision} · Published weights only · ${license}`,
		id,
		url: recipesSelection(id),
	};
});

export function fitSelectionId(selection: string) {
	const id = selectionIds.get(selection);
	if (!id) {
		throw new Error(`Unknown model selection: ${selection}`);
	}
	return id;
}

export const MODEL_SEARCH_PAGES: SearchResult[] = MODEL_PAGES.map(
	({ checkpoint, name, title, description, url }) => {
		const alias =
			checkpoint === PENANCE_MODEL
				? `LoRA ${PENANCE_BASE}`
				: ggufVariant(checkpoint)?.repository;
		return {
			alias,
			category: 'Recipe',
			description,
			searchText: (alias ? checkpoint : name).replaceAll('-', ' '),
			title,
			type: 'Model',
			url,
		};
	}
);

for (const { checkpoint, detail, blockedReason, url } of MODEL_LOOKUPS) {
	MODEL_SEARCH_PAGES.push({
		category: 'Recipe',
		description: blockedReason
			? 'LoRA adapter only. Requires a separate base model; not a standalone checkpoint.'
			: `${detail}. No verified MI300X launch.`,
		searchText: checkpoint.replaceAll('-', ' '),
		title: modelLabel(checkpoint),
		type: 'Model',
		url,
	});
}

for (const { checkpoint, label, model } of LIVE_VLLM_RECIPES) {
	const title = modelLabel(checkpoint, label);
	const experimental = experiments.has(model);
	const blocked =
		!experimental &&
		(ggufVariant(checkpoint)
			? GGUF_UNAVAILABLE
			: launchBlocked(checkpoint, 'vLLM') && LAUNCH_BLOCKED);
	let description = `Load the vLLM recipe for ${checkpoint} on MI300X.`;
	if (experimental) {
		description = experimentalDescription(checkpoint);
	} else if (blocked) {
		description = `${checkpoint}: ${blocked}`;
	}
	MODEL_SEARCH_PAGES.push({
		blocked: blocked ? true : undefined,
		category: 'Recipe',
		description,
		searchText: title.replaceAll('-', ' '),
		title,
		type: 'Model',
		url: recipesSelection(model),
	});
}
