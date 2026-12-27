import snapshots from '@/data/recipes/model-memory.json';
import type { RecipeSnapshot } from '@/lib/recipe-memory.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';

const SNAPSHOTS: Record<string, RecipeSnapshot> = snapshots;

// A recipe variant can serve a different checkpoint than the one in its page URL.
export function withRecipeMemory(recipe: ServingRecipe): ServingRecipe {
	const { checkpoint } = recipe;
	if (!Object.hasOwn(SNAPSHOTS, checkpoint)) {
		return recipe;
	}
	return { ...recipe, memory: SNAPSHOTS[checkpoint] };
}
