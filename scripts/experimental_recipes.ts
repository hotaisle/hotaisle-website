import pins from '@/data/recipes/launchers.json';
import type { ModelChoice } from '@/lib/fit-directory.ts';
import { withRecipeMemory } from '@/lib/recipe-snapshots.ts';
import type { ServingBenchmark, ServingRecipe } from '@/lib/serving-recipes.ts';
import type { LaunchSetup, LaunchSpec } from './experimental_launch.ts';
import { launcher } from './experimental_launch.ts';
import { modelSetup } from './experimental_model.ts';
import { omniSetup } from './experimental_omni.ts';
import { routerSetup } from './experimental_router.ts';
import { safeSetup } from './experimental_safe.ts';
import type { HistoryIndex, RecipeRevision, RecipeRun } from './recipe_history_store.ts';
import { fingerprint } from './recipe_history_store.ts';

const SETUPS = new Map<string, (spec: LaunchSpec) => LaunchSetup>([
	['historical', () => ({ note: 'Uses the earlier build that produced the measurements.' })],
	['model', modelSetup],
	['omni', omniSetup],
	['router', routerSetup],
	['safe', safeSetup],
]);

export interface PublishedLaunch {
	recipe: ServingRecipe;
	run: RecipeRun;
	script: string;
}

function benchmark(run: RecipeRun): ServingBenchmark | undefined {
	if (run.workloadId !== 'random-512-in-128-out-v1') {
		return;
	}
	const rate = (batch: number) => {
		const metric = run.metrics.find(
			({ name, unit, statistic, concurrency }) =>
				name === 'outputThroughput' &&
				unit === 'tokens/s' &&
				statistic === 'median' &&
				concurrency === batch
		);
		if (!metric) {
			throw new Error(`Missing batch ${batch} for ${run.id}`);
		}
		return metric.value;
	};
	return {
		bareMetal: run.system.bareMetal === true,
		outputTokensPerSecond: { 1: rate(1), 16: rate(16), 64: rate(64) },
	};
}

function publish(
	choice: ModelChoice,
	config: RecipeRevision,
	run: RecipeRun,
	adapter: string
): PublishedLaunch {
	const setupFor = SETUPS.get(adapter);
	const { engine, model, accelerator, launch } = config;
	const { id, image, version } = engine;
	if (
		!(
			setupFor &&
			(id === 'SGLang' || id === 'vLLM') &&
			image &&
			version &&
			model.checkpoint === choice.checkpoint &&
			accelerator?.model === 'MI300X' &&
			launch?.argv &&
			launch.environment &&
			launch.settings
		)
	) {
		throw new Error(`Incomplete experiment for ${choice.id}`);
	}
	const spec: LaunchSpec = {
		selection: choice.id,
		model,
		engine: { id, image, version },
		accelerator,
		launch: { argv: launch.argv, environment: launch.environment, settings: launch.settings },
	};
	const setup = setupFor(spec);
	const { command, path, check, script, port } = launcher(spec, setup);
	const build = engine.patches?.length ? `${version} (patched)` : version;
	const { cache } = launch.settings;
	const fromModelScope =
		cache &&
		typeof cache === 'object' &&
		'provider' in cache &&
		cache.provider === 'modelscope';
	const recipe: ServingRecipe = {
		benchmark: benchmark(run),
		checkCommand: check,
		checkpoint: model.checkpoint,
		commands: [command],
		engine: id,
		gpus: accelerator.count,
		launcher: path,
		launchVersion: build,
		manualOnly: true,
		modelScopeRevision: fromModelScope ? model.revision : undefined,
		note: config.kind === 'historical' ? setup.note : `Experimental setup. ${setup.note}`,
		port,
		precision: model.precision,
		runtime: 'Docker',
		source: choice.value,
		testedAt: run.testedAt,
		testedVersion: build,
		trustRemoteCode:
			setup.trustRemoteCode ?? (setup.argv ?? launch.argv).includes('--trust-remote-code'),
		variant: adapter === 'omni' ? 'Omni' : undefined,
	};
	const { memory } = withRecipeMemory(recipe);
	if (!fromModelScope && memory?.revision === model.revision) {
		recipe.memory = memory;
	}
	return { recipe, run, script };
}

function latestPasses(history: HistoryIndex) {
	const latest = new Map<string, RecipeRun>();
	for (const run of history.runs.values()) {
		if (run.status !== 'passed' || run.supplemental) {
			continue;
		}
		const previous = latest.get(run.revisionId);
		if (!previous || Date.parse(run.testedAt) > Date.parse(previous.testedAt)) {
			latest.set(run.revisionId, run);
		}
	}
	return latest;
}

function validateLaunch(
	pin: { id: string; adapter: string; testedAt?: string },
	choice: ModelChoice,
	config: RecipeRevision,
	run: RecipeRun
) {
	const historical = pin.adapter === 'historical';
	// The Worker only gets the public selection metadata, not the history archive.
	if (pin.testedAt !== (historical ? undefined : run.testedAt)) {
		throw new Error(`Refresh launcher metadata for ${pin.id} in launchers.json`);
	}
	if (
		config.kind !== (historical ? 'historical' : 'experiment') ||
		(historical &&
			(choice.testedVersion !== config.engine.version ||
				run.workloadId !== 'random-512-in-128-out-v1'))
	) {
		throw new Error(`Reviewed launch no longer matches ${pin.id}`);
	}
}

// A passing run alone never authorizes a launch. The digest pins the entire
// reviewed revision, including its argv, setup, environment, image and patches.
export function reviewedLaunches(history: HistoryIndex, choices: readonly ModelChoice[]) {
	const byId = new Map(choices.map((choice) => [choice.id, choice]));
	const reviewed = new Map(
		Object.entries(pins).map(([id, pin]) => [`wif:${id}`, { id, ...pin }])
	);
	const latest = latestPasses(history);
	const experimentalRecipes = new Map<string, PublishedLaunch>();
	const historicalRecipes = new Map<string, PublishedLaunch>();
	for (const config of history.revisions.values()) {
		const pin = reviewed.get(config.recipeId);
		if (!pin || fingerprint(config) !== pin.sha256) {
			continue;
		}
		const choice = byId.get(pin.id);
		const run = latest.get(config.id);
		const gpu = run?.system.accelerator;
		if (
			!(choice && run && gpu?.model === 'MI300X' && gpu.count === config.accelerator?.count)
		) {
			throw new Error(`No matching MI300X test for ${pin.id}`);
		}
		validateLaunch(pin, choice, config, run);
		const launches = pin.adapter === 'historical' ? historicalRecipes : experimentalRecipes;
		launches.set(pin.id, publish(choice, config, run, pin.adapter));
		reviewed.delete(config.recipeId);
	}
	if (reviewed.size) {
		throw new Error(`Missing reviewed revisions: ${Array.from(reviewed.keys()).join(', ')}`);
	}
	return { experimentalRecipes, historicalRecipes };
}
