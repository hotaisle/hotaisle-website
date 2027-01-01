import presets from '@/data/recipes/models.json';
import { PRIVATE_INFERENCE, recipesDemo } from '@/lib/recipes.ts';

// Demo order is independent of the calculator's default model.
export const RECIPES = presets.shapes
	.flatMap(({ models }) =>
		models.flatMap((model) =>
			'demo' in model && model.demo
				? [{ model: model.id, revision: model.revision, ...model.demo }]
				: []
		)
	)
	.toSorted((a, b) => a.order - b.order);

export type DemoRecipe = (typeof RECIPES)[number];
export const MACHINE_SETUP =
	'Every Hot Aisle machine comes with Docker or Podman and a recent version of AMD ROCm preinstalled.';
export const DEMO_VERIFICATION_SCOPE =
	'These checks cover the running container. Host integrity, physical location and data deletion require separate assurance from your provider.';

export function recipePage(recipe?: DemoRecipe) {
	if (!recipe) {
		return {
			title: PRIVATE_INFERENCE.label,
			description:
				'Try private inference with Qwen or DeepSeek on your own MI300X VM. Launch with cloud-init or an AI agent and verify network isolation over SSH.',
			url: PRIVATE_INFERENCE.href,
		};
	}
	return {
		title: `Run ${recipe.name} privately`,
		description: `${recipe.task} with ${recipe.name} on a private MI300X VM. Launch with cloud-init or an AI setup prompt and verify network isolation over SSH.`,
		url: recipesDemo(recipe.slug),
	};
}

export const recipeURL = (recipe: DemoRecipe) => `${recipesDemo(recipe.slug)}.yaml`;
