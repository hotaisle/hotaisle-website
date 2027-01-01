import type { ModelChoice } from '@/lib/fit-directory.ts';
import type { FitHistory } from '@/lib/fit-history.ts';
import { batchLabel } from '@/lib/fit-history.ts';
import { formatThroughput } from '@/lib/serving-recipes.ts';
import { comparisonReport } from './recipe_comparisons.ts';
import {
	addHistoryEvents,
	metricLabel,
	publicConfiguration,
	workloadLabel,
} from './recipe_history_events.ts';
import type {
	HistoryIndex,
	RecipeBatch,
	RecipeComparison,
	RecipeRevision,
	RecipeRun,
} from './recipe_history_store.ts';
import { indexHistory } from './recipe_history_store.ts';

type Choice = Pick<ModelChoice, 'id' | 'checkpoint' | 'value' | 'blocked'>;

function configurationName(config: RecipeRevision, history: HistoryIndex) {
	const { engine, build } = publicConfiguration(config);
	const parts = [engine];
	if (build) {
		parts.push(build);
	}
	if (config.recipeId.startsWith('wif:inferencex-')) {
		parts.push('InferenceX');
	}
	if (config.kind === 'experiment') {
		parts.push('(experiment)');
	} else if (history.current.get(config.recipeId)?.id !== config.id) {
		parts.push('(previous)');
	}
	return parts.join(' ');
}

function comparisonNames(members: RecipeRevision[], history: HistoryIndex) {
	const names = new Map<string, string>();
	const groups = Map.groupBy(members, (item) => configurationName(item, history));
	for (const [label, configs] of groups) {
		for (const [index, config] of configs.entries()) {
			const name = configs.length === 1 ? label : `${label} configuration ${index + 1}`;
			names.set(config.id, name);
		}
	}
	return names;
}

function addMatch(
	output: Map<string, FitHistory>,
	history: HistoryIndex,
	comparison: RecipeComparison,
	members: RecipeRevision[],
	names: Map<string, string>,
	summary: string[]
) {
	const { checkpoint, revision, modelScope, gpu } = publicConfiguration(members[0]);
	const source = { checkpoint, revision, modelScope };
	const workload = history.workloads.get(comparison.workloadId);
	const task = workload && workloadLabel(workload);
	const lineages = new Set(members.map(({ recipeId }) => recipeId));
	for (const recipeId of lineages) {
		const entry = output.get(recipeId);
		if (entry) {
			const labels = members.map((member) => {
				const selected = member.recipeId === recipeId && lineages.size > 1;
				return `${names.get(member.id)}${selected ? ' (this recipe)' : ''}`;
			});
			entry.comparisons.push(
				{ label: labels.join(' vs '), source, gpu, workload: task },
				...summary
			);
		}
	}
}

function addComparisons(output: Map<string, FitHistory>, history: HistoryIndex) {
	for (const { comparison, rounds } of comparisonReport(history)) {
		if (!rounds.length) {
			continue;
		}
		const members = comparison.revisionIds.map((id) => {
			const member = history.revisions.get(id);
			if (!member) {
				throw new Error(`Missing comparison revision: ${id}`);
			}
			return member;
		});
		const names = comparisonNames(members, history);
		const metric = metricLabel(comparison.metric);
		const summary = rounds.map(({ status, points }, index) => {
			const round = `Round ${index + 1}`;
			if (status === 'incompatible') {
				return `${round} is incomparable: the machines, software or inputs did not match or could not be verified.`;
			}
			// Even valid points from an incomplete round must not produce winners.
			if (status !== 'complete') {
				return `${round} is incomplete: each configuration needs one passing run with all required samples.`;
			}
			if (!metric) {
				return `${round} used a metric that is not published.`;
			}
			const results = points.map((point) => {
				if (point.status === 'incomplete') {
					return `${batchLabel(point.concurrency)}: missing samples`;
				}
				const scores = point.ranked.map(
					({ revisionId, median }) =>
						`${names.get(revisionId)} ${formatThroughput(median)} ${comparison.metric.unit}`
				);
				const result =
					point.status === 'tie' ? 'tie' : `${names.get(point.fastestRevisionId)} led`;
				return `${batchLabel(point.concurrency)}: ${result} (${scores.join(', ')})`;
			});
			return `${round} · ${metric}, median · ${results.join('; ')}.`;
		});
		addMatch(output, history, comparison, members, names, summary);
	}
}

// Use tested hardware, not the published recipe's target or its formatted label.
export function mi300xPasses(history: HistoryIndex) {
	const counts = new Map<string, number>();
	for (const run of history.runs.values()) {
		if (
			run.status !== 'passed' ||
			run.supplemental ||
			run.system.accelerator?.model !== 'MI300X'
		) {
			continue;
		}
		const id = history.revisions.get(run.revisionId)?.recipeId;
		if (id) {
			counts.set(id, (counts.get(id) ?? 0) + 1);
		}
	}
	return counts;
}

export function projectHistories(
	batches: readonly RecipeBatch[],
	choices: readonly Choice[],
	history = indexHistory(batches),
	experiments: ReadonlyMap<string, { run: RecipeRun }> = new Map()
): FitHistory[] {
	const output = new Map<string, FitHistory>();
	const eligible = new Set<string>();
	for (const { id, checkpoint, value, blocked } of choices) {
		if (value === checkpoint) {
			continue; // A memory estimate is not a launch.
		}
		const comparisons: string[] = [];
		if (blocked) {
			comparisons.push(
				'Public launch unavailable. Results for other builds do not verify this recipe.'
			);
		} else {
			eligible.add(`wif:${id}`);
		}
		output.set(`wif:${id}`, { selection: id, checkpoint, events: [], comparisons });
	}
	addHistoryEvents(output, batches, history, eligible, experiments);
	addComparisons(output, history);
	return Array.from(output.values());
}
