import vllm from '@/data/recipes/vllm.json';
import type { ParameterModel } from '@/lib/fit-models.ts';
import { FIT_MODELS } from '@/lib/fit-models.ts';
import { DEFAULT_FIT_SETTINGS, estimateFit } from '@/lib/model-fit.ts';
import type { SearchResult } from '@/lib/search.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import {
	DEEPSEEK_MODEL,
	DEEPSEEK_TEMPLATE,
	recipeName,
	vllmExample,
	WORLDFLOW_MODEL,
	WORLDFLOW_TEMPLATE,
} from '@/lib/serving-recipes.ts';
import { SGLANG_EXAMPLES } from '@/lib/sglang-examples.ts';
import { LIVE_VLLM_RECIPES } from '@/lib/vllm-catalog.ts';
import { fitExample } from '@/worker/fit-examples.ts';
import { loadSglangRecipe } from '@/worker/sglang-recipes.ts';

const SLUG_SEPARATOR = /[^a-z0-9]+/gu;
const selectionIds = new Map<string, string>();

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
		recipe.example = id;
		entry(recipe.checkpoint).recipes.push({ recipe, selection });
	}
	for (const preset of FIT_MODELS) {
		entry(preset.id).preset = preset;
	}
	for (const [id, config] of Object.entries(vllm.recipes)) {
		const { url } = vllmExample(id, config);
		addExample(id, url);
		// Keep shared links working when a live configuration gets a pinned command.
		if ('selectionId' in config) {
			selectionIds.set(url, config.selectionId);
		}
	}
	for (const { id, url } of SGLANG_EXAMPLES) {
		const page = new URL(url);
		const recipe = loadSglangRecipe({ engine: 'SGLang', id, page });
		// Cloud-init takes only an example ID. A variant can select different weights.
		if (!page.hash) {
			recipe.example = id;
		}
		entry(recipe.checkpoint).recipes.push({ recipe, selection: url });
	}
	// Keep the cookbook recipe as the default on the shared DeepSeek guide.
	addExample(DEEPSEEK_MODEL, DEEPSEEK_TEMPLATE);
	addExample(WORLDFLOW_MODEL, WORLDFLOW_TEMPLATE);
	return models.values();
}

function modelPage({ checkpoint, preset, recipes }: ModelEntry) {
	const [, name] = checkpoint.split('/');
	const slug = name.toLowerCase().replace(SLUG_SEPARATOR, '-');
	const estimate = preset && estimateFit(preset, DEFAULT_FIT_SETTINGS);
	const configurations = recipes.map(({ recipe }) => {
		const engine = recipeName(recipe);
		const { gpus, testedVersion } = recipe;
		const status = testedVersion ? `tested with ${testedVersion} on ` : '';
		return gpus ? `${engine} (${status}${gpus} × MI300X)` : engine;
	});
	let description = `Run ${checkpoint} with ${configurations.join(' or ')} on Hot Aisle. Check GPU pricing and copy the launch and verification commands.`;
	if (estimate) {
		description = `Estimate GPU memory and hourly cost for ${checkpoint} on AMD MI300X. Compare BF16 and FP8 and get vLLM or SGLang launch commands.`;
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
		url: `/will-it-fit/${slug}`,
	};
}

export const MODEL_PAGES = Array.from(collectModels(), modelPage).sort((a, b) =>
	a.name.localeCompare(b.name, 'en', { numeric: true })
);
export type ModelPage = (typeof MODEL_PAGES)[number];

// Preserve existing links when adding another configuration for the same engine.
for (const { checkpoint, slug, estimate, recipes } of MODEL_PAGES) {
	if (estimate) {
		selectionIds.set(checkpoint, slug);
	}
	for (const { selection, recipe } of recipes) {
		if (!selectionIds.has(selection)) {
			const suffix = recipe.variant ? `-${recipe.variant.toLowerCase()}` : '';
			selectionIds.set(selection, `${recipe.engine.toLowerCase()}-${slug}${suffix}`);
		}
	}
}

export function fitSelectionId(selection: string) {
	const id = selectionIds.get(selection);
	if (!id) {
		throw new Error(`Unknown model selection: ${selection}`);
	}
	return id;
}

export const MODEL_SEARCH_PAGES: SearchResult[] = MODEL_PAGES.map(
	({ name, title, description, url }) => ({
		category: 'Recipe',
		description,
		searchText: name.replaceAll('-', ' '),
		title,
		type: 'Model',
		url,
	})
);

for (const { checkpoint, label, model } of LIVE_VLLM_RECIPES) {
	MODEL_SEARCH_PAGES.push({
		category: 'Recipe',
		description: `Load the vLLM recipe for ${checkpoint} on MI300X.`,
		searchText: label.replaceAll('-', ' '),
		title: label,
		type: 'Model',
		url: `/will-it-fit?model=${model}`,
	});
}
