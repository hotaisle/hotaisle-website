// bun run recipes:sync                             # automatic on check and catalog refresh
// bun run scripts/recipe_history.ts record batch.json # new engines, experiments or retests
// bun run scripts/recipe_history.ts schema             # JSON Schema for batch.json
// bun run scripts/recipe_history.ts current            # active launches, including untested ones
// bun run scripts/recipe_history.ts timeline <recipeId> | report [recipeId]
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'astro/zod';
import { inferenceXPlan } from './inferencex_plan.ts';
import { comparisonDraft, comparisonReport } from './recipe_comparisons.ts';
import { catalogRevisions, pendingSnapshot } from './recipe_history_catalog.ts';
import type {
	HistoryIndex,
	RecipeRevision,
	RecipeRun,
	RecipeWorkload,
} from './recipe_history_store.ts';
import { appendBatch, indexHistory, readBatches, recordSchema } from './recipe_history_store.ts';

const DIRECTORY = join(import.meta.dirname, '../src/data/recipes/history');

// Include failed and supplemental attempts. Consumers can choose comparison
// cohorts by workload, hardware and revision rather than just checkpoint name.
export function report(history: HistoryIndex, recipeId?: string) {
	const rows: { run: RecipeRun; config: RecipeRevision; workload: RecipeWorkload }[] = [];
	for (const run of history.runs.values()) {
		const config = history.revisions.get(run.revisionId);
		const workload = history.workloads.get(run.workloadId);
		if (config && workload && (!recipeId || recipeId === config.recipeId)) {
			rows.push({ run, config, workload });
		}
	}
	return rows.sort((a, b) => Date.parse(a.run.testedAt) - Date.parse(b.run.testedAt));
}

async function main(command: string, argument?: string) {
	if (command === 'schema') {
		return z.toJSONSchema(recordSchema, { io: 'input' });
	}
	if (command === 'record' && argument) {
		const record = recordSchema.parse(JSON.parse(await readFile(argument, 'utf8')));
		return await appendBatch(DIRECTORY, (index) => pendingSnapshot(index, { record }));
	}
	const ci =
		process.env.RECIPE_HISTORY_READ_ONLY === '1' || process.env.GITHUB_ACTIONS === 'true';
	if (command === 'snapshot' || (command === 'sync' && !ci)) {
		return await appendBatch(DIRECTORY, pendingSnapshot);
	}
	const batches = await readBatches(DIRECTORY);
	const history = indexHistory(batches);
	if (command === 'comparisons') {
		return comparisonDraft(history);
	}
	if (command === 'compare') {
		return comparisonReport(history, argument);
	}
	if (command === 'plan') {
		return inferenceXPlan(history, catalogRevisions());
	}
	if (command === 'current') {
		return Array.from(history.current.values());
	}
	if (command === 'timeline' && argument) {
		return batches.flatMap((batch) => {
			const matches = batch.revisions.filter(({ recipeId }) => recipeId === argument);
			const removed = batch.retired.includes(argument);
			return removed || matches.length
				? [{ recordedAt: batch.recordedAt, revisions: matches, retired: removed }]
				: [];
		});
	}
	if (command === 'report') {
		return report(history, argument);
	}
	if (command !== 'check' && command !== 'sync') {
		throw new Error(
			'Use sync, snapshot, check, record <batch.json>, schema, current, plan, comparisons, compare [comparisonId], timeline <recipeId> or report [recipeId]'
		);
	}
	const { revisions, retired, runs, workloads } = pendingSnapshot(history);
	if (revisions.length || retired.length || runs.length || workloads.length) {
		throw new Error(
			`Unrecorded: ${revisions.length} revisions, ${retired.length} retirements, ${workloads.length} workloads, ${runs.length} runs. Run bun run check locally and include the new src/data/recipes/history/ file.`
		);
	}
	return { current: history.current.size, runs: history.runs.size };
}

if (import.meta.main) {
	const [, , command, argument] = process.argv;
	const result = await main(command, argument);
	if (command !== 'sync') {
		console.log(JSON.stringify(result, null, '\t'));
	} else if (typeof result === 'string') {
		console.log(
			`Recipe history saved. Include src/data/recipes/history/${result} with your changes.`
		);
	}
}
