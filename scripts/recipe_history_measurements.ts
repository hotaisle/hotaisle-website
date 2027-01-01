import { fitSelectionId, MODEL_PAGES } from '@/lib/fit-catalog.ts';
import { PENANCE_MODEL } from '@/lib/penance.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import { publishedRecipeTest } from '@/worker/recipe-tests.ts';
import type { HistoryIndex, RecipeRevision, RecipeRun } from './recipe_history_store.ts';
import { fingerprint } from './recipe_history_store.ts';

interface Measurements {
	command?: string;
	current?: RecipeRun;
	latest?: RecipeRun;
	promotedTo?: string;
	published?: RecipeRun;
}

// A promoted sweep may still point at an experiment, not the later catalog snapshot.
// Use the exact publication ID from pendingSnapshot and the reviewed launch commands.
function publication(history: HistoryIndex, id: string, recipe: ServingRecipe) {
	const test = publishedRecipeTest(recipe);
	const current = history.current.get(id);
	const commands = current?.launch?.commands;
	if (
		!(test && current) ||
		commands?.length !== recipe.commands.length ||
		commands.some((command, index) => command !== recipe.commands[index]) ||
		(test.command !== undefined && (commands.length !== 1 || test.command !== commands[0]))
	) {
		return;
	}
	const published = history.runs.get(`sweep:${fingerprint(test)}`);
	if (published) {
		return { published, command: test.command };
	}
}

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
			const receipt = publication(history, id, recipe);
			if (receipt) {
				results.set(id, receipt);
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

// Bind the receipt once in publication order. Even an identical command can have
// different host settings on a later snapshot, which needs its own measurement.
function bindPromotions(history: HistoryIndex, results: Map<string, Measurements>) {
	for (const catalog of history.revisions.values()) {
		if (catalog.kind !== 'catalog') {
			continue;
		}
		const record = results.get(catalog.recipeId);
		if (!record?.published || record.promotedTo) {
			continue;
		}
		const commands = catalog.launch?.commands;
		if (record.command && (commands?.length !== 1 || commands[0] !== record.command)) {
			continue;
		}
		const config = history.revisions.get(record.published.revisionId);
		if (
			config &&
			config.kind !== 'catalog' &&
			config.recipeId === catalog.recipeId &&
			matchesConfiguration(catalog, config, record.published)
		) {
			record.promotedTo = catalog.id;
		}
	}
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
			record.promotedTo === current.id &&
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
	bindPromotions(history, results);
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
