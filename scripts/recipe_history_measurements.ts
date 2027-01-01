import { fitSelectionId, MODEL_PAGES } from '@/lib/fit-catalog.ts';
import { PENANCE_MODEL } from '@/lib/penance.ts';
import { publishedRecipeTest } from '@/worker/recipe-tests.ts';
import type { HistoryIndex, RecipeRevision, RecipeRun } from './recipe_history_store.ts';
import { fingerprint } from './recipe_history_store.ts';

interface Measurements {
	current?: RecipeRun;
	latest?: RecipeRun;
	published?: RecipeRun;
}

// A promoted sweep may still point at an experiment, not the later catalog snapshot.
// Use the exact publication ID from pendingSnapshot, never the engine version alone.
function publishedRuns(history: HistoryIndex, eligible: ReadonlySet<string>) {
	const results = new Map<string, Measurements>();
	for (const { recipes } of MODEL_PAGES) {
		for (const { recipe, selection } of recipes) {
			if (!recipe.testedAt) {
				continue;
			}
			const id = `wif:${fitSelectionId(selection)}`;
			if (!eligible.has(id)) {
				continue;
			}
			const test = publishedRecipeTest(recipe);
			const published = test && history.runs.get(`sweep:${fingerprint(test)}`);
			if (published) {
				results.set(id, { published });
			}
		}
	}
	return results;
}

function sameArtifacts(a: RecipeRevision['model'], b: RecipeRevision['model']) {
	return (
		a.artifacts === b.artifacts ||
		fingerprint(a.artifacts ?? {}) === fingerprint(b.artifacts ?? {})
	);
}

function matchesAdapter(current: RecipeRevision, config: RecipeRevision) {
	if (current.model.checkpoint !== PENANCE_MODEL) {
		return true;
	}
	return (
		current.model.precision === config.model.precision &&
		current.engine.image === config.engine.image &&
		fingerprint(current.engine.patches ?? []) === fingerprint(config.engine.patches ?? []) &&
		current.launch?.commands?.length === 1 &&
		config.launch?.commands?.length === 1 &&
		current.launch.commands[0] === config.launch.commands[0]
	);
}

function matchesConfiguration(current: RecipeRevision, config: RecipeRevision, run: RecipeRun) {
	const gpu = current.accelerator;
	const actual = run.system.accelerator;
	return (
		gpu &&
		gpu.model === actual?.model &&
		gpu.count === actual.count &&
		gpu.model === config.accelerator?.model &&
		gpu.count === config.accelerator.count &&
		current.source === config.source &&
		current.engine.id === config.engine.id &&
		current.engine.version === config.engine.version &&
		current.model.checkpoint === config.model.checkpoint &&
		current.model.revision === config.model.revision &&
		sameArtifacts(current.model, config.model) &&
		matchesAdapter(current, config) &&
		(!config.model.precision || config.model.precision === current.model.precision) &&
		(!config.model.format || config.model.format === current.model.format)
	);
}

function newer(run: RecipeRun, previous?: RecipeRun) {
	return !previous || Date.parse(run.testedAt) > Date.parse(previous.testedAt);
}

function includeRun(
	record: Measurements,
	run: RecipeRun,
	config: RecipeRevision,
	current: RecipeRevision
) {
	const { published } = record;
	if (published && published.workloadId !== run.workloadId) {
		return;
	}
	const exact =
		config.id === current.id ||
		(config.id === published?.revisionId &&
			config.kind !== 'catalog' &&
			(config.engine.patches === current.engine.patches ||
				fingerprint(config.engine.patches ?? []) ===
					fingerprint(current.engine.patches ?? [])));
	if (exact) {
		if (newer(run, record.current)) {
			record.current = run;
		}
	} else if (
		published &&
		config.kind === 'experiment' &&
		newer(run, record.latest ?? published)
	) {
		record.latest = run;
	}
}

export function selectMeasurements(history: HistoryIndex, eligible: ReadonlySet<string>) {
	const results = publishedRuns(history, eligible);
	for (const run of history.runs.values()) {
		if (run.status !== 'passed' || run.supplemental) {
			continue;
		}
		const config = history.revisions.get(run.revisionId);
		if (!(config && eligible.has(config.recipeId))) {
			continue;
		}
		const current = history.current.get(config.recipeId);
		if (!(current && matchesConfiguration(current, config, run))) {
			continue;
		}
		const record = results.get(config.recipeId) ?? {};
		// Validation-only tests are comparable only on the same published workload.
		if (!(run.metrics.some(isThroughput) || record.published)) {
			continue;
		}
		includeRun(record, run, config, current);
		results.set(config.recipeId, record);
	}
	for (const record of results.values()) {
		if (record.latest && !(record.current && newer(record.latest, record.current))) {
			record.latest = undefined;
		}
	}
	return results;
}

function isThroughput({ name, unit, concurrency }: RecipeRun['metrics'][number]) {
	return name === 'outputThroughput' && unit === 'tokens/s' && concurrency !== undefined;
}
