import { describe, expect, test } from 'bun:test';
import { comparisonDraft, comparisonReport } from './recipe_comparisons.ts';
import { pendingSnapshot } from './recipe_history_catalog.ts';
import type {
	RecipeBatch,
	RecipeComparison,
	RecipeRevision,
	RecipeRun,
} from './recipe_history_store.ts';
import { indexHistory, recordSchema } from './recipe_history_store.ts';

const COMPARISON_ERROR = /comparison/u;
const R1 = 'deepseek-ai/DeepSeek-R1-0528';
const GPU = { model: 'MI300X', count: 8 };
const MODEL = { checkpoint: 'example/weights', revision: 'weights-1', precision: 'FP8' };
const LEFT: RecipeRevision = {
	id: 'left',
	recipeId: 'example',
	kind: 'catalog',
	model: MODEL,
	accelerator: GPU,
	engine: { id: 'llama.cpp', commit: 'b1' },
	launch: { runtime: 'native', argv: ['llama-server'] },
};
const RIGHT: RecipeRevision = {
	...LEFT,
	id: 'right',
	kind: 'experiment',
	engine: { id: 'zml', version: '2' },
	launch: { runtime: 'native', argv: ['serve', MODEL.checkpoint] },
};
const GROUP: RecipeComparison = {
	id: 'one',
	revisionIds: [LEFT.id, RIGHT.id],
	workloadId: 'completion',
	concurrencies: [1, 16, 64],
	metric: { name: 'outputThroughput', unit: 'tokens/s', direction: 'higher' },
	minLeadPercent: 2,
};
const BATCH: RecipeBatch = {
	schemaVersion: 1,
	recordedAt: '2026-01-01T00:00:00.000Z',
	workloads: [{ id: GROUP.workloadId, task: 'completion', parameters: { measuredBatches: 3 } }],
	revisions: [LEFT, RIGHT],
	comparisons: [GROUP],
	runs: [],
	retired: [],
};
const SYSTEM = {
	accelerator: GPU,
	nodes: 1,
	bareMetal: true,
	hardware: { hostId: 'test-host', partition: 'SPX' },
	software: { driver: 'one', client: 'client-1' },
};
const ATTEMPT = { id: GROUP.id, round: 'day-1', inputSha256: 'a'.repeat(64) };

function attempt(revisionId: string, values: number[]): RecipeRun {
	return {
		id: `run-${revisionId}`,
		revisionId,
		workloadId: GROUP.workloadId,
		comparison: ATTEMPT,
		testedAt: '2026-01-01T00:00:00Z',
		timeSource: 'client',
		status: 'passed',
		system: SYSTEM,
		metrics: values.map((value, index) => ({
			name: GROUP.metric.name,
			unit: GROUP.metric.unit,
			statistic: 'median',
			concurrency: GROUP.concurrencies[index],
			value,
			samples: [value + 1, value - 1, value],
		})),
	};
}
const A = attempt(LEFT.id, [110, 101, 40]);
const B = attempt(RIGHT.id, [100, 100, 60]);

function rounds(runs: RecipeRun[], comparison = GROUP) {
	const record = recordSchema.parse({ comparisons: [comparison], runs });
	const history = indexHistory([
		{ ...BATCH, comparisons: record.comparisons, runs: record.runs },
	]);
	return comparisonReport(history, comparison.id)[0].rounds;
}

describe('recipe comparison definitions', () => {
	test('proposes R1 and other families without importing old sweeps or creating results', () => {
		const catalog = pendingSnapshot(indexHistory([]), { results: [] });
		catalog.recordedAt = BATCH.recordedAt;
		catalog.workloads.push({
			id: 'random-512-in-128-out-v1',
			task: 'completion',
			parameters: { measuredBatches: 3 },
		});
		const history = indexHistory([catalog]);
		const draft = comparisonDraft(history);
		const r1 = draft.groups.filter(({ members }) => members[0].model.checkpoint === R1);
		for (const [count, ids] of [
			[4, ['wif:sglang-deepseek-r1-0528', 'wif:vllm-deepseek-ai-deepseek-r1-r1_0528']],
			[8, ['wif:sglang-deepseek-r1-0528-aiter', 'wif:inferencex-dsr1-tp8']],
		] as const) {
			const group = r1.find(({ members }) =>
				members.every(({ accelerator }) => accelerator?.count === count)
			);
			expect(group?.members.map(({ recipeId }) => recipeId)).toEqual(
				expect.arrayContaining([...ids])
			);
		}
		const checkpoints = draft.groups.map(({ members }) => members[0].model.checkpoint);
		expect(checkpoints).toEqual(
			expect.arrayContaining([
				'Qwen/Qwen3-Coder-480B-A35B-Instruct',
				'zai-org/GLM-5.2-FP8',
				'meta-llama/Llama-3.3-70B-Instruct',
			])
		);
		const record = recordSchema.parse(draft.record);
		const snapshot = pendingSnapshot(history, { record, results: [] });
		const saved = indexHistory([catalog, snapshot]);
		expect(saved.runs.size).toBe(history.runs.size);
		expect(comparisonDraft(saved).record).toBeNull();
		for (const { id } of record.comparisons ?? []) {
			expect(comparisonReport(saved, id)[0].rounds).toEqual([]);
		}
		for (const { model, engine, launch } of record.revisions) {
			expect(launch?.commands?.[0]).toContain(`--revision ${model.revision}`);
			expect(launch?.commands?.[0]).toContain(String(engine.image));
		}
	});

	test.each([
		['checkpoint', { model: { ...MODEL, checkpoint: 'other' } }],
		['revision', { model: { ...MODEL, revision: 'weights-2' } }],
		['precision', { model: { ...MODEL, precision: 'FP4' } }],
		['GPU budget', { accelerator: { ...GPU, count: 4 } }],
		['floating version', { engine: { id: 'zml', version: 'nightly' } }],
		['floating commit', { engine: { id: 'zml', commit: 'HEAD' } }],
		['mutable image', { engine: { id: 'zml', version: '2', image: 'test:latest' } }],
		['invalid digest', { engine: { id: 'zml', image: `test@sha256:${'a'.repeat(64)}-bad` } }],
		[
			'simulated acceptance',
			{
				launch: {
					...RIGHT.launch,
					runtime: 'native',
					settings: { syntheticAcceptanceLength: 3 },
				},
			},
		],
	] as const)('rejects an incompatible or unpinned %s', (_, change) => {
		const revisions = [LEFT, { ...RIGHT, ...change }];
		expect(() => indexHistory([{ ...BATCH, revisions }])).toThrow(COMPARISON_ERROR);
	});

	test('accepts a nightly build pinned by image or launch digest', () => {
		const digest = `sha256:${'a'.repeat(64)}`;
		const image = `test:nightly@${digest}`;
		const engine = { id: 'zml', version: 'nightly' };
		for (const candidate of [
			{ engine: { ...engine, image } },
			{ engine: { ...engine, image: digest } },
			{ engine, launch: { runtime: 'Docker', commands: [`docker run ${image} serve`] } },
		]) {
			const revisions = [LEFT, { ...RIGHT, ...candidate }];
			const history = indexHistory([{ ...BATCH, revisions }]);
			expect(history.comparisons.get(GROUP.id)?.revisionIds).toEqual([LEFT.id, RIGHT.id]);
		}
	});

	test('rejects duplicate candidates, unknown workload and runs attributed to another group', () => {
		expect(() => rounds([], { ...GROUP, revisionIds: [LEFT.id, LEFT.id] })).toThrow(
			'duplicate'
		);
		expect(() => rounds([], { ...GROUP, workloadId: 'unknown' })).toThrow('workload');
		expect(() => rounds([{ ...A, comparison: { ...ATTEMPT, id: 'other' } }])).toThrow(
			'does not belong'
		);
	});
});

describe('fastest configuration per workload and load', () => {
	test('uses raw medians, reports ties and never pools retests', () => {
		const noisy = { ...B.metrics[0], samples: [100, 10_000, 99] };
		const later = { ...B, id: 'later', comparison: { ...ATTEMPT, round: 'day-2' } };
		const [first, next] = rounds([A, { ...B, metrics: [noisy, ...B.metrics.slice(1)] }, later]);
		expect(first.points).toMatchObject([
			{ concurrency: 1, status: 'winner', fastestRevisionId: LEFT.id, leadPercent: 10 },
			{ concurrency: 16, status: 'tie' },
			{ concurrency: 64, status: 'winner', fastestRevisionId: RIGHT.id },
		]);
		expect(first.points[1]).not.toHaveProperty('fastestRevisionId');
		expect(next).toMatchObject({ status: 'incomplete', points: [] });
	});

	test('lower latency wins when the comparison metric is minimized', () => {
		const metric = { name: 'ttft', unit: 'ms', direction: 'lower' } as const;
		const runs = [A, B].map((run) => ({
			...run,
			metrics: run.metrics.map((point) => ({
				...point,
				name: metric.name,
				unit: metric.unit,
			})),
		}));
		expect(rounds(runs, { ...GROUP, metric })[0].points[0]).toMatchObject({
			fastestRevisionId: RIGHT.id,
		});
	});

	test.each([
		['unlinked sweep', { comparison: undefined }],
		['supplemental', { supplemental: true }],
		['failure', { status: 'failed', reason: 'out of memory' }],
		['driver', { system: { ...SYSTEM, software: { ...SYSTEM.software, driver: 'other' } } }],
		['host', { system: { ...SYSTEM, hardware: { ...SYSTEM.hardware, hostId: 'other' } } }],
		['GPU count', { system: { ...SYSTEM, accelerator: { ...GPU, count: 4 } } }],
		['requests', { comparison: { ...ATTEMPT, inputSha256: 'b'.repeat(64) } }],
		['missing evidence', { comparison: { id: GROUP.id, round: ATTEMPT.round } }],
	] as const)('withholds results for %s', (_, change) => {
		expect(rounds([A, { ...B, ...change }])[0].points).toEqual([]);
	});

	test('no cherry-picking a repeat attempt, mixed units or partial samples', () => {
		expect(rounds([A, B, { ...B, id: 'duplicate' }])[0].points).toEqual([]);
		const metrics = [
			{ ...B.metrics[0], unit: 'tokens/s/GPU' },
			{ ...B.metrics[1], samples: [1, 2] },
			B.metrics[2],
		];
		expect(rounds([A, { ...B, metrics }])[0].points).toMatchObject([
			{ status: 'incomplete' },
			{ status: 'incomplete' },
			{ status: 'winner', fastestRevisionId: RIGHT.id },
		]);
	});
});
