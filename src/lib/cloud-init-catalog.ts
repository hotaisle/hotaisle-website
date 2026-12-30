import { fitSelectionId, MODEL_PAGES } from '@/lib/fit-catalog.ts';
import { FIT_MODELS } from '@/lib/fit-models.ts';
import { RECIPES, recipePath } from '@/lib/inference-recipes.ts';
import { ENGINES } from '@/lib/model-fit.ts';
import { recipeMetrics } from '@/lib/recipe-metrics.ts';

// Console matches a successful user-data action locally against these public
// template families. No lookup requests contain user-supplied URLs or parameters.
export function cloudInitCatalog() {
	const files = new Map<
		string,
		{
			engine: string;
			label: string;
			model: string;
			recipe: string;
			testedAt: number | null;
		}
	>();
	for (const { recipes } of MODEL_PAGES) {
		for (const { recipe, selection } of recipes) {
			if (recipe.example) {
				const key = `recipe:${recipe.example}`;
				const entry = recipeMetrics.get(fitSelectionId(selection));
				if (!entry || files.has(key)) {
					throw new Error('Ambiguous cloud-init recipe in the published catalog');
				}
				files.set(key, entry);
			}
		}
	}
	for (const { id } of FIT_MODELS) {
		const slug = fitSelectionId(id);
		for (const [engine, { name }] of Object.entries(ENGINES)) {
			for (const precision of ['fp8', 'bf16']) {
				files.set(`preset:${id.toLowerCase()}:${engine}:${precision}`, {
					recipe: `preset-${engine}-${precision}-${slug}`,
					engine: name,
					model: id,
					label: `${id} · ${name} · ${precision.toUpperCase()} · Preset`,
					testedAt: null,
				});
			}
		}
	}
	for (const demo of RECIPES) {
		files.set(`${recipePath(demo)}.yaml`, {
			recipe: `demo-${demo.slug}`,
			model: demo.model,
			engine: 'vLLM',
			label: `${demo.name} · vLLM · Private demo`,
			testedAt: null,
		});
	}
	return Object.fromEntries(files);
}
