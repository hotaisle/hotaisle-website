import runs from '@/data/recipes/test-runs.json';
import { recipeBlocked } from '@/lib/fit-launch.ts';
import { PENANCE_MODEL } from '@/lib/penance.ts';
import type { ServingBenchmark, ServingRecipe } from '@/lib/serving-recipes.ts';
import { pinnedRevision } from '@/worker/recipe-commands.ts';

interface TestRun {
	benchmark?: ServingBenchmark;
	checkpoint: string;
	command?: string;
	engine: string;
	gpu: string;
	gpus: number;
	precision?: string;
	revision: string;
	source: string;
	supplemental?: boolean;
	testedAt: string;
	testedVersion: string;
	workload?: string;
}

type TestedRecipe = Pick<ServingRecipe, 'checkpoint' | 'engine' | 'gpus'> &
	Partial<Pick<ServingRecipe, 'commands' | 'launchVersion' | 'precision' | 'replay'>>;

function matchesLaunch(run: TestRun, recipe: TestedRecipe) {
	// A chat probe verifies this pinned server command, not the separate replay client.
	if (recipe.replay) {
		return (
			recipe.commands?.length === 1 &&
			run.command === recipe.commands[0] &&
			run.precision === recipe.precision &&
			run.testedVersion === recipe.launchVersion
		);
	}
	// The paired command pins both repositories, the patched launcher and the ROCm image.
	if (recipe.engine !== 'llama.cpp' && recipe.checkpoint !== PENANCE_MODEL) {
		return true;
	}
	return (
		run.workload === 'random-512-in-128-out-v1' &&
		run.testedVersion === recipe.launchVersion &&
		run.precision === recipe.precision &&
		recipe.commands?.length === 1 &&
		run.command === recipe.commands[0]
	);
}

// A source includes the resolved cookbook options (parser, precision, cache).
// Keep the history server-side; the browser only needs the matching result.
const BY_SOURCE = Map.groupBy(runs, (run) => run.source);

export function latestRecipeTest(
	history: readonly TestRun[],
	recipe: TestedRecipe,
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
			matchesLaunch(run, recipe) &&
			(!latest || run.testedAt > latest.testedAt)
		) {
			latest = run;
		}
	}
	return latest;
}

export function publishedRecipeTest(recipe: ServingRecipe) {
	const history = BY_SOURCE.get(recipe.source);
	if (history && !recipeBlocked(recipe)) {
		return latestRecipeTest(history, recipe, pinnedRevision(recipe.checkpoint));
	}
}

export function withRecipeTest(recipe: ServingRecipe): ServingRecipe {
	const run = publishedRecipeTest(recipe);
	if (run) {
		recipe.testedAt = run.testedAt;
		recipe.testedVersion = run.testedVersion;
		recipe.benchmark = run.benchmark && { ...run.benchmark, workload: run.workload };
	}
	return recipe;
}
