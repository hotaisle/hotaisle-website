import runs from '@/data/recipes/test-runs.json';
import type { ServingBenchmark, ServingRecipe } from '@/lib/serving-recipes.ts';
import { pinnedRevision } from '@/worker/recipe-commands.ts';

interface TestRun {
	benchmark?: ServingBenchmark;
	checkpoint: string;
	engine: string;
	gpu: string;
	gpus: number;
	revision: string;
	source: string;
	supplemental?: boolean;
	testedAt: string;
	testedVersion: string;
}

// A source includes the resolved cookbook options (parser, precision, cache).
// Keep the history server-side; the browser only needs the matching result.
const BY_SOURCE = Map.groupBy(runs, (run) => run.source);

export function latestRecipeTest(
	history: readonly TestRun[],
	recipe: Pick<ServingRecipe, 'checkpoint' | 'engine' | 'gpus'>,
	revision: string
) {
	let latest: TestRun | undefined;
	for (const run of history) {
		// Supplemental comparisons (e.g. Hy on bare metal) are a different workload.
		if (
			!run.supplemental &&
			run.gpu === 'MI300X' &&
			run.engine === recipe.engine &&
			run.checkpoint === recipe.checkpoint &&
			run.gpus === recipe.gpus &&
			run.revision === revision &&
			(!latest || run.testedAt > latest.testedAt)
		) {
			latest = run;
		}
	}
	return latest;
}

export function withRecipeTest(recipe: ServingRecipe): ServingRecipe {
	const history = BY_SOURCE.get(recipe.source);
	if (!history) {
		return recipe;
	}
	const run = latestRecipeTest(history, recipe, pinnedRevision(recipe.checkpoint));
	if (run) {
		recipe.testedAt = run.testedAt;
		recipe.testedVersion = run.testedVersion;
		recipe.benchmark = run.benchmark;
	}
	return recipe;
}
