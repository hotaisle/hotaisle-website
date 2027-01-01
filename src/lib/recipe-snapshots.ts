import snapshots from '@/data/recipes/model-memory.json';
import type { WeightSummary } from '@/lib/fit-models.ts';
import type { RecipeSnapshot } from '@/lib/recipe-memory.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';

const SNAPSHOTS: Record<string, RecipeSnapshot> = snapshots;

export function pinnedWeights(id: string, revision: string): WeightSummary | undefined {
	const snapshot = SNAPSHOTS[id];
	if (snapshot?.revision === revision) {
		return { id, revision, weightBytes: snapshot.weightBytes };
	}
}

// A recipe variant can serve a different checkpoint than the one in its page URL.
export function withRecipeMemory(recipe: ServingRecipe): ServingRecipe {
	const { checkpoint } = recipe;
	if (!Object.hasOwn(SNAPSHOTS, checkpoint)) {
		return recipe;
	}
	return { ...recipe, memory: SNAPSHOTS[checkpoint] };
}
