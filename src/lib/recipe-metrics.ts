import { MODEL_PAGES } from '@/lib/fit-catalog.ts';
import { MODEL_CHOICES } from '@/lib/fit-directory.ts';

// Resolve from the deployed catalog, never from a search string or custom model.
const engines = new Map(
	MODEL_PAGES.flatMap(({ recipes }) =>
		recipes.map(({ selection, recipe }) => [selection, recipe.engine] as const)
	)
);
export const recipeMetrics = new Map(
	MODEL_CHOICES.filter(({ value }) => URL.canParse(value)).map(
		({ id, label, detail, checkpoint, value, testedAt }) => [
			id,
			{
				recipe: id,
				model: checkpoint,
				engine: engines.get(value) ?? 'vLLM',
				label: `${label} · ${detail}`,
				testedAt: testedAt ? Date.parse(testedAt) : null,
			},
		]
	)
);
