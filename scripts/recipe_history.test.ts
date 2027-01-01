import { describe, expect, test } from 'bun:test';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { report } from './recipe_history.ts';
import { pendingSnapshot } from './recipe_history_catalog.ts';
import type { RecipeBatch, RecipeRevision, RecipeRun } from './recipe_history_store.ts';
import {
	appendBatch,
	fingerprint,
	indexHistory,
	readBatches,
	recordSchema,
} from './recipe_history_store.ts';

const INVALID_REFERENCE = /Duplicate|Unknown/u;
const llama: RecipeRevision = {
	id: 'llama-b1',
	recipeId: 'small-chat',
	kind: 'catalog',
	model: { checkpoint: 'small', revision: 'weights-1', format: 'GGUF', precision: 'Q4_K_M' },
	engine: { id: 'llama.cpp', commit: 'b1' },
	launch: { runtime: 'native', argv: ['llama-server', '-m', 'small.gguf', '-c', '8192'] },
};
const zml: RecipeRevision = {
	id: 'zml-2',
	recipeId: llama.recipeId,
	kind: 'catalog',
	model: { checkpoint: 'small', revision: 'weights-2', format: 'safetensors' },
	engine: { id: 'zml', version: '2', libraries: { rocm: '7.2' } },
	launch: {
		runtime: 'native',
		commands: ['serve small'],
		settings: { cache: { precision: 'fp8' } },
	},
};
const first: RecipeRun = {
	id: 'test-1',
	revisionId: llama.id,
	workloadId: 'latency-v1',
	testedAt: '2026-01-01T02:00:00Z',
	timeSource: 'measurement-log',
	system: { hardware: { cpu: 'EPYC' } },
	status: 'passed',
	metrics: [{ name: 'ttft', unit: 'ms', value: 13, statistic: 'median', samples: [13, 14, 12] }],
};
const start: RecipeBatch = {
	schemaVersion: 1,
	recordedAt: '2026-01-01T03:00:00.000Z',
	workloads: [{ id: first.workloadId, task: 'chat', parameters: { inputTokens: 64 } }],
	revisions: [llama],
	runs: [first],
	retired: [],
};
const next: RecipeBatch = {
	schemaVersion: 1,
	recordedAt: '2026-01-02T04:00:00.000Z',
	workloads: [],
	retired: [],
	revisions: [zml],
	runs: [],
};

describe('recipe history', () => {
	test('keeps immutable launches across engine changes, delayed results and failed attempts', async () => {
		const directory = await mkdtemp(join(tmpdir(), 'recipe-history-'));
		try {
			await appendBatch(directory, () => start);
			const [file] = await readdir(directory);
			const later = recordSchema.parse({
				revisions: [zml],
				runs: [
					{
						...first,
						id: 'attempt',
						testedAt: '2026-01-02T00:01:00Z',
						revisionId: zml.id,
						metrics: [],
						status: 'failed',
						reason: 'out of memory',
					},
					{
						...first,
						id: 'earlier',
						testedAt: '2026-01-01T01:00:00Z',
						supplemental: true,
					},
				],
			});
			await appendBatch(directory, () => ({ ...next, ...later }));
			const history = indexHistory(await readBatches(directory));
			expect(history.current.get(llama.recipeId)).toEqual(zml);
			const rows = report(history, llama.recipeId);
			expect(
				rows.map(({ run, config }) => [run.id, config.engine.id, config.model.revision])
			).toEqual([
				['earlier', 'llama.cpp', 'weights-1'],
				['test-1', 'llama.cpp', 'weights-1'],
				['attempt', 'zml', 'weights-2'],
			]);
			expect(rows[1].run.metrics).toEqual(first.metrics);
			expect(rows[2].run.reason).toBe('out of memory');
			expect(rows[2].workload.parameters).toEqual({ inputTokens: 64 });
			await writeFile(join(directory, file), JSON.stringify({ ...start, revisions: [zml] }));
			await expect(readBatches(directory)).rejects.toThrow('Changed recipe history');
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	test('does not promote experiments or lose historical runs on retirement', () => {
		const experiment = { ...next, revisions: [{ ...zml, kind: 'experiment' as const }] };
		expect(indexHistory([start, experiment]).current.get(llama.recipeId)).toEqual(llama);
		const history = indexHistory([start, { ...experiment, retired: [llama.recipeId] }]);
		expect(history.current.has(llama.recipeId)).toBe(false);
		expect(report(history)[0].config).toEqual(llama);
	});

	for (const [name, change] of [
		['reused revision', { revisions: [llama] }],
		['reused workload', { workloads: start.workloads }],
		['reused run', { runs: [first] }],
		['missing workload', { runs: [{ ...first, id: 'new', workloadId: 'unknown' }] }],
		['missing revision', { runs: [{ ...first, id: 'new', revisionId: 'unknown' }] }],
	] satisfies [string, Partial<RecipeBatch>][]) {
		test(`rejects ${name}`, () => {
			expect(() => indexHistory([start, { ...next, ...change }])).toThrow(INVALID_REFERENCE);
		});
	}

	for (const [name, input] of [
		['local timestamp', { runs: [{ ...first, testedAt: '2026-01-01T01:02:03' }] }],
		['unidentified build', { revisions: [{ ...llama, engine: { id: 'llama.cpp' } }] }],
		['missing launch', { revisions: [{ ...llama, launch: undefined }] }],
		[
			'unknown metric field',
			{ runs: [{ ...first, metrics: [{ ...first.metrics[0], units: 'ms' }] }] },
		],
	] as const) {
		test(`rejects ${name}`, () => {
			expect(recordSchema.safeParse(input).success).toBe(false);
		});
	}

	test('imports a live sweep once, without claiming a newer recipe was benchmarked', () => {
		const source = 'https://example.org/small';
		const { engine, launch, model, kind } = llama;
		const catalog = [{ engine, launch, model, kind, recipeId: 'wif:small', source }];
		const published = {
			engine: 'llama.cpp',
			checkpoint: 'small',
			revision: 'weights-0',
			source,
			gpu: 'MI300X',
			gpus: 1,
			testedAt: first.testedAt,
			timeSource: first.timeSource,
			testedVersion: 'b0',
			workload: first.workloadId,
			supplemental: true,
			benchmark: { bareMetal: false, outputTokensPerSecond: { 8: 190 } },
		};
		const inputs = { catalog, results: [published] };
		const changes = pendingSnapshot(indexHistory([]), inputs);
		const history = indexHistory([{ ...changes, workloads: start.workloads }]);
		const [row] = report(history);
		expect(row.config.launch).toBeUndefined();
		expect(row.config.model.precision).toBeUndefined();
		expect(row.config.engine.version).toBe('b0');
		expect(row.config.model.revision).toBe('weights-0');
		expect(row.run.metrics[0]).toMatchObject({ concurrency: 8, value: 190 });
		expect(row.run.supplemental).toBe(true);
		const detailed = { ...first, id: `sweep:${fingerprint(published)}` };
		const combined = pendingSnapshot(indexHistory([start]), {
			...inputs,
			record: recordSchema.parse({ runs: [detailed] }),
		});
		expect(combined.runs).toEqual([detailed]);
		expect(combined.revisions.map(({ kind: role }) => role)).toEqual(['catalog']);
		const unchanged = pendingSnapshot(history, inputs);
		expect(unchanged.runs).toEqual([]);
		expect(unchanged.revisions).toEqual([]);
		const config = {
			...catalog[0],
			launch: { runtime: 'native', argv: ['llama-server', '-c', '4096'] },
		};
		const retest = {
			...published,
			testedAt: '2026-01-04T01:02:03Z',
			precision: 'Q8_0',
			command: 'cd /models && \\\n  llama-server -m small-Q8_0.gguf',
		};
		const update = pendingSnapshot(history, {
			catalog: [config],
			results: [published, retest, retest],
		});
		expect(update.revisions.find((item) => item.kind === 'catalog')?.launch).toEqual(
			config.launch
		);
		expect(update.runs.map(({ testedAt }) => testedAt)).toEqual([retest.testedAt]);
		const observed = update.revisions.find((item) => item.id === update.runs[0].revisionId);
		expect(observed?.launch?.commands).toEqual([retest.command]);
		expect(observed?.model.precision).toBe(retest.precision);
		const saved = indexHistory([{ ...update, workloads: start.workloads }]);
		expect(pendingSnapshot(saved, { catalog: [config], results: [retest] })).toMatchObject({
			revisions: [],
			runs: [],
		});
	});

	test('overlapping checks and a sweep capture one revision and one copy of each run', async () => {
		const directory = await mkdtemp(join(tmpdir(), 'recipe-sync-'));
		const { engine, launch, model, kind } = llama;
		const catalog = [
			{
				engine,
				launch,
				model,
				kind,
				recipeId: 'wif:small',
				source: 'https://example.org/small',
			},
		];
		const inputs = { catalog, results: [] };
		try {
			await appendBatch(directory, () => start);
			const record = recordSchema.parse({ runs: [{ ...first, id: 'retest' }] });
			await Promise.all([
				appendBatch(directory, (index) => pendingSnapshot(index, inputs)),
				appendBatch(directory, (index) => pendingSnapshot(index, { ...inputs, record })),
			]);
			const batches = await readBatches(directory);
			const history = indexHistory(batches);
			expect(Array.from(history.runs.keys())).toEqual(['test-1', 'retest']);
			expect(Array.from(history.revisions.values()).map(({ recipeId }) => recipeId)).toEqual([
				llama.recipeId,
				'wif:small',
			]);
			await appendBatch(directory, (index) => pendingSnapshot(index, inputs));
			expect(await readBatches(directory)).toEqual(batches);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	test('retains measured samples, distinct supplemental workloads and video evidence', async () => {
		const batches = await readBatches(join(import.meta.dirname, '../src/data/recipes/history'));
		const rows = report(indexHistory(batches));
		const original = rows.find(({ run }) => run.testedAt === '2026-12-27T05:06:00Z');
		expect(original?.config.engine.image).toContain('@sha256:');
		expect(original?.run.metrics[0]).toMatchObject({
			value: 86.87,
			samples: [86.87, 86.7, 86.97],
		});
		const hy = rows.filter(({ config }) => config.model.checkpoint === 'tencent/Hy4.1-flash');
		expect(hy.find(({ run }) => run.supplemental)?.workload.id).toBe(
			'random-512-in-128-out-v1'
		);
		expect(hy.find(({ run }) => !run.supplemental)?.workload.id).toBe(
			'warm-38-40-in-128-out-v1'
		);
		const video = rows.find(({ workload }) => workload.id === 'worldflow-demo-v1');
		expect(video?.run.metrics).toContainEqual({
			name: 'sampledGpuMemory',
			unit: 'GiB',
			value: 50.6,
		});
	});
});
