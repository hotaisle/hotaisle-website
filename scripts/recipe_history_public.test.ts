import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { MODEL_CHOICES } from '@/lib/fit-directory.ts';
import { trendGroups } from '@/lib/fit-trends.ts';
import { measuredEnergy } from './recipe_history_energy.ts';
import { mi300xPasses, projectHistories } from './recipe_history_public.ts';
import type {
	RecipeBatch,
	RecipeComparison,
	RecipeRevision,
	RecipeRun,
} from './recipe_history_store.ts';
import { indexHistory, readBatches } from './recipe_history_store.ts';

const PRIVATE_LAUNCH_DETAILS = /internal-|@sha256:|docker run/u;
const PRIVATE_PATCH_DETAILS = /indexer_k_store\.py|indexOverlay|sha256:|\/usr\/local/u;
const archive = await readBatches(resolve(import.meta.dirname, '../src/data/recipes/history'));
const published = new Map(
	projectHistories(archive, MODEL_CHOICES).map((entry) => [entry.selection, entry])
);

describe('published recipe histories', () => {
	test.each([
		'512 input tokens + 128 output tokens = 640 tokens per request',
		'38–40 input tokens + 128 output tokens = 166–168 tokens per request',
		'512 input tokens + 64 output tokens = 576 tokens per request',
		'1024 input tokens + 64 output tokens = 1088 tokens per request',
	])('reports the actual workload: %s', (description) => {
		expect(
			[...published.values()].some(({ events }) =>
				events.some(
					({ workload, throughput }) => throughput && workload?.includes(description)
				)
			)
		).toBeTrue();
	});

	test('includes live recipes and blocked launches, omitting estimates', () => {
		for (const { id, checkpoint, value } of MODEL_CHOICES) {
			if (value === checkpoint) {
				expect(published.has(id)).toBeFalse();
			} else {
				expect(published.get(id)).toMatchObject({ selection: id, checkpoint });
			}
		}
	});

	test.each([
		['vllm-zai-org-glm-5.2-redhat_fp8', '2026-12-28T09:58:21Z', '2026-12-30T23:45:50Z', 'FP8'],
		['vllm-ifm-jais-3-0.9b-default', '2026-12-27T19:43:46Z', '2026-12-30T19:39:52Z', 'BF16'],
	])(
		'compares the original promoted launch and its retest: %s',
		(selection, first, second, precision) => {
			const groups = trendGroups(published.get(selection)?.events ?? []);
			const dates = [first, second];
			const pair = groups
				.map((group) =>
					group.filter(({ measuredAt, at }) => dates.includes(measuredAt ?? at))
				)
				.find((group) => group.length === 2);
			expect(pair?.map(({ measuredAt, at }) => measuredAt ?? at)).toEqual(dates);
			expect(pair?.map((event) => event.precision)).toEqual([precision, precision]);
		}
	);

	test.each([
		[
			'vllm-deepseek-v4-1-flash-1214-derisked-penance',
			'2026-12-31T00:58:45Z',
			'sum LoRA results in a fixed order',
		],
		['vllm-zai-org-glm-5.2-redhat_fp8', '2026-12-30T23:45:50Z', 'from 60 to 120 minutes'],
		['vllm-ifm-jais-3-32b-default', '2026-12-27T21:02:09Z', 'tensor parallelism (1 → 2)'],
	])('explains the successful retry for %s', (selection, date, fix) => {
		const run = published
			.get(selection)
			?.events.find(({ at, measuredAt }) => (measuredAt ?? at) === date);
		expect(run?.detail).toContain(fix);
		expect(run?.detail).not.toMatch(PRIVATE_LAUNCH_DETAILS);
		expect(run?.throughput).toBeDefined();
	});

	test.each([
		[
			'command',
			'vllm-ifm-jais-3-0.9b-default',
			['2026-12-30T19:39:52Z', '2026-12-27T19:43:46Z'],
		],
		[
			'settings',
			'vllm-ifm-jais-3-0.9b-default',
			['2026-12-30T19:39:52Z', '2026-12-27T19:43:46Z'],
		],
		['settings', 'llama-cpp-openuncensored-qwen4-35b-a3b-q6-k', ['2026-12-29T07:27:20Z']],
	] as const)(
		'does not transfer a promoted sweep or retest after changing only the launch %s for %s',
		(change, id, dates) => {
			const choice = MODEL_CHOICES.find((item) => item.id === id);
			const recordedAt = '2026-12-31T00:00:00.000Z';
			const original = archive.filter((batch) => batch.recordedAt < recordedAt);
			const catalog = indexHistory(original).current.get(`wif:${id}`);
			const command = catalog?.launch?.commands?.[0];
			if (!(choice && catalog?.launch && command)) {
				throw new Error(`Missing catalog launch for ${id}`);
			}
			const launch = { ...catalog.launch };
			if (change === 'command') {
				launch.commands = [
					command.replace('--max-model-len 131072', '--max-model-len 8192'),
				];
			} else {
				launch.settings = { ...launch.settings, spx: true };
			}
			const update: RecipeBatch = {
				schemaVersion: 1,
				recordedAt,
				revisions: [{ ...catalog, id: 'new-launch', launch }],
				retired: [],
				workloads: [],
				runs: [],
			};
			const [{ events }] = projectHistories([...original, update], [choice]);
			const current = events.find(({ status }) => status === 'current');
			expect(current?.at).toBe(recordedAt);
			expect(current?.measuredAt).toBeUndefined();
			expect(current?.throughput).toBeUndefined();
			expect(current?.validation).toBeUndefined();
			const passed = events.filter((event) => event.status === 'passed' && event.throughput);
			expect(passed.map(({ at }) => at)).toEqual([...dates]);
		}
	);

	test('distinguishes the DeepSeek indexer control from the patched run without leaking launch data', () => {
		const history = published.get('vllm-deepseek-ai-deepseek-v4.1-flash-fp8');
		const groups = trendGroups(history?.events ?? []);
		expect(groups.map(([event]) => [event.configuration, event.configurationLabel])).toEqual([
			[1, undefined],
			[2, 'Control: original key indexer'],
			[3, 'Patched key indexer'],
		]);
		const latest = groups.flat().find(({ latestExperiment }) => latestExperiment);
		expect(latest?.indexPatch).toEqual({
			component: 'key indexer',
			project: 'vllm-project/vllm',
			pr: 70_294,
		});
		expect(history?.configurations?.[3]).toContain('vLLM PR #70294');
		expect(history?.configurations?.[2]).toContain('MoE backend: aiter');
		expect(JSON.stringify(history)).not.toMatch(PRIVATE_PATCH_DETAILS);
	});

	test('keeps sibling MiMo recipes separate across GPU and context changes', () => {
		const history = published.get('vllm-xiaomimimo-mimo-v2.6-flash-rl-default');
		const runs = history?.events.filter(({ throughput }) => throughput?.length);
		const measured = (date: string) =>
			runs?.find(({ measuredAt, at }) => (measuredAt ?? at) === date);
		const old = measured('2026-12-27T21:43:38Z');
		const next = measured('2026-12-28T19:10:01Z');
		expect(old?.gpu).toBe('2 × MI300X');
		expect(old?.context).toBeUndefined();
		expect(old?.detail).toContain('Automatic context');
		expect(old?.throughput).toContainEqual([1, '136.92']);
		expect(next).toMatchObject({ gpu: '1 × MI300X', context: 6496 });
		expect(next?.throughput).toContainEqual([1, '12.30']);
		expect(measured('2026-12-28T19:09:25Z')).toBeUndefined();
	});

	test('distinguishes a catalog resize from real runs', () => {
		const history = published.get('sglang-deepseek-r1-0528');
		const original = history?.events.find(({ at }) => at === '2026-12-27T22:41:48.022Z');
		expect(original).toMatchObject({ status: 'previous', gpu: '8 × MI300X' });
		const change = history?.events.find(({ detail }) => detail?.includes('8 × MI300X → 4'));
		expect(change?.detail).toContain('tensor parallelism (8 → 4)');
		expect(original?.throughput).toBeUndefined();
		expect(change?.at).toBe('2026-12-28T04:08:36.137Z');
		// A later retest can move the original measurement out of the catalog entry.
		const runs = history?.events.filter(
			({ at, measuredAt }) => (measuredAt ?? at) === '2026-12-27T23:58:34Z'
		);
		expect(runs).toHaveLength(1);
		expect(runs?.[0].throughput).toEqual([
			[1, '64.69'],
			[16, '481.16'],
			[64, '975.23'],
		]);
		expect(history?.events.find(({ at }) => at === '2026-12-28T02:18:18Z')).toMatchObject({
			kind: 'experiment',
			build: '1.0.1 (patched)',
			gpu: '4 × MI300X',
			throughput: [
				[1, '72.80'],
				[16, '507.27'],
				[64, '989.10'],
			],
		});
		const latest = history?.events.find(({ latestExperiment }) => latestExperiment);
		if (change?.measuredAt === '2026-12-27T23:58:34Z') {
			expect(latest?.at).toBe('2026-12-28T02:18:18Z');
		}
		if (latest && change?.measuredAt) {
			expect(Date.parse(latest.at)).toBeGreaterThan(Date.parse(change.measuredAt));
		}
	});

	test('separates GLM startup failures from the four-GPU throughput runs', () => {
		const glm = published.get('vllm-zai-org-glm-5.3-flash-default');
		const events = glm?.events ?? [];
		expect(glm?.configurations?.[1]).toContain('Sequence limit: 512');
		expect(glm?.configurations?.[1]).not.toContain('AITER PR #9534');
		expect(glm?.configurations?.[2]).toContain('AITER PR #9534');
		expect(glm?.configurations?.[2]).toContain('Attention backend: ROCM_AITER_MLA_SPARSE');
		expect(JSON.stringify(glm)).not.toMatch(PRIVATE_PATCH_DETAILS);
		for (const time of ['20:35:23', '20:52:50', '21:13:11']) {
			const attempt = events.find(({ at }) => at === `2026-12-27T${time}Z`);
			expect(attempt).toMatchObject({ status: 'failed', gpu: '2 × MI300X' });
			expect(attempt?.detail).toContain('GPU kernel exceeded');
			expect(attempt?.throughput).toBeUndefined();
		}
		for (const [at, rate] of [
			['2026-12-30T14:25:46Z', '1,674.11'],
			['2026-12-30T22:37:16Z', '1,945.70'],
		]) {
			const run = events.find((event) => (event.measuredAt ?? event.at) === at);
			expect(run?.gpu).toBe('4 × MI300X');
			expect(run?.throughput).toContainEqual([64, rate]);
		}
	});

	test.each([
		['sglang-llama-3-3-70b-instruct', 'unavailable', 'HTTP 401'],
		['sglang-qwen3-8-2-4t-a95b-fp8', 'skipped', '2 nodes'],
	] as const)('explains the preflight decision for %s', (id, status, reason) => {
		const events = published.get(id)?.events;
		expect(events?.find((entry) => entry.detail?.includes(reason))?.status).toBe(status);
	});

	test.each([
		['sglang-llama-3-3-70b-instruct', 'access', 'HTTP 403'],
		['sglang-qwen3-8-2-4t-a95b-fp8', 'multiNode', '2 nodes'],
		['vllm-ifm-fastpan2-default', 'unsupported', 'ROCm'],
		['vllm-adventists-ai-sophon-realtime-32b-tag-default', 'unsupported', 'pipeline'],
	] as const)(
		'reports the recorded blocker for %s without inferring a failed benchmark',
		(id, blocker, message) => {
			const event = published.get(id)?.events.find((item) => item.detail?.includes(message));
			expect(event?.blocker).toBe(blocker);
			expect(event?.throughput).toBeUndefined();
		}
	);

	test('groups the short InferenceX bursts with their launch without claiming standard throughput', () => {
		const events = published.get('inferencex-dsr1-tp8')?.events ?? [];
		const launch = events.find((event) => event.sample?.task === 'fixed-seq-len');
		expect(launch?.validation?.task).toBe('Chat');
		expect(launch?.sample?.points.map((point) => point.concurrency)).toEqual([
			4, 8, 16, 32, 64,
		]);
		expect(launch?.throughput).toBeUndefined();
		expect(launch?.detail).toContain('read-only');
		expect(events.some((event) => event.supplemental && event.throughput)).toBeFalse();
	});

	test('rejects a sample attributed to another launch of the same configuration', () => {
		const altered = archive.map((batch) => ({
			...batch,
			runs: batch.runs.map((run) =>
				run.supplemental && run.evidence?.launchRunId
					? { ...run, evidence: { ...run.evidence, collectionSha256: '0'.repeat(64) } }
					: run
			),
		}));
		expect(() => projectHistories(altered, MODEL_CHOICES)).toThrow('Unmatched replay sample');
	});

	test('keeps a paged River completion distinct from a tested full-checkpoint installation', () => {
		const events = published.get('pytorch-river-1-base')?.events;
		const proof = events?.find(({ status }) => status === 'passed');
		expect(proof?.detail).toContain('without a full download');
		expect(proof?.validation?.facts).toContainEqual(['Output tokens', '1']);
		expect(proof?.throughput).toBeUndefined();
		expect(events?.find(({ status }) => status === 'current')?.measuredAt).toBeUndefined();
	});

	test.each(['int4', 'int8'])('separates unvalidated loads from %s GGUF completions', (type) => {
		const history = published.get(`llama-cpp-step-3-5-flash-${type}`);
		const pass = history?.events.filter(({ throughput }) => throughput?.length);
		expect(
			pass?.some(({ detail }) =>
				detail?.includes('131,072 context tokens shared across 64 slots')
			)
		).toBeTrue();
		for (const result of pass ?? []) {
			expect(result.throughput?.map(([count]) => count)).toEqual([1, 16, 64]);
			expect(result.metrics).toBeUndefined();
		}
		const probe = history?.events.find(({ detail }) =>
			detail?.includes('No prompts were sent')
		);
		expect(probe?.status).toBe('failed');
		expect(probe?.metrics).toBeUndefined();
		expect(probe?.throughput).toBeUndefined();
	});

	test.each(['int4', 'int8'])('does not describe %s GGUF preflight as a vLLM crash', (type) => {
		const history = published.get(`vllm-stepfun-ai-step-3.5-flash-${type}`);
		const preflight = history?.events.find(({ detail }) => detail?.includes('GGUF'));
		expect(preflight?.status).toBe('unavailable');
		expect(preflight?.detail).toContain('No launch');
		expect(preflight?.metrics).toBeUndefined();
		expect(preflight?.throughput).toBeUndefined();
	});
});

const GPU = { count: 2, model: 'MI300X' };
const MODEL = { checkpoint: 'org/model', revision: 'a'.repeat(40), precision: 'FP8' };
const CHOICE = { id: 'local-model.v1_test', checkpoint: MODEL.checkpoint, value: 'recipe' };
const LEFT: RecipeRevision = {
	id: 'internal-left',
	recipeId: `wif:${CHOICE.id}`,
	kind: 'catalog',
	model: MODEL,
	accelerator: GPU,
	engine: { id: 'vLLM', version: '1.0' },
	launch: { runtime: 'docker', argv: ['--tp', '2', '--token', 'internal-token'] },
};
const RIGHT: RecipeRevision = {
	...LEFT,
	id: 'internal-right',
	kind: 'experiment',
	engine: { id: 'SGLang', version: '2.0', patches: ['internal-patch'] },
	launch: { runtime: 'docker', commands: ['serve --tp 2'], settings: { ip: '192.0.2.3' } },
};
const GROUP: RecipeComparison = {
	id: 'internal-group',
	revisionIds: [LEFT.id, RIGHT.id],
	workloadId: 'internal-workload',
	metric: { name: 'outputThroughput', unit: 'tokens/s', direction: 'higher' },
	concurrencies: [1, 16],
	minLeadPercent: 5,
};
const BATCH: RecipeBatch = {
	schemaVersion: 1,
	recordedAt: '2026-01-01T00:00:00.001Z',
	revisions: [LEFT, RIGHT],
	retired: [],
	workloads: [
		{
			id: GROUP.workloadId,
			task: 'completion',
			parameters: {
				measuredBatches: 3,
				inputTokens: 512,
				outputTokens: 128,
				log: '/var/log',
			},
		},
	],
	comparisons: [GROUP],
	runs: [],
};
const ATTEMPT = { id: GROUP.id, round: 'internal-round', inputSha256: 'b'.repeat(64) };
const attempt = (revisionId: string, values: number[]): RecipeRun => ({
	id: `run-${revisionId}`,
	revisionId,
	workloadId: GROUP.workloadId,
	comparison: ATTEMPT,
	testedAt: '2026-01-01T00:00:00Z',
	timeSource: 'internal-clock',
	status: 'passed',
	system: {
		accelerator: GPU,
		nodes: 1,
		bareMetal: true,
		hardware: { hostId: 'internal-host', partition: 'SPX' },
		software: { driver: 'internal-driver', client: 'internal-client' },
	},
	metrics: values.map((value, index) => ({
		name: GROUP.metric.name,
		unit: GROUP.metric.unit,
		statistic: 'median',
		value,
		concurrency: GROUP.concurrencies[index],
		samples: [value - 1, value, value + 1],
	})),
});
const A = attempt(LEFT.id, [100, 200]);
const B = attempt(RIGHT.id, [110, 201]);
const project = (runs: RecipeRun[]) => projectHistories([{ ...BATCH, runs }], [CHOICE])[0];
const INTERNAL = /internal-|192\.0\.2\.3|\/var\/log|--token|bbbbbbbb/u;
const RESULT = /\bled\b|\btie\b|tokens\/s/u;

describe('current recipe attribution', () => {
	const latest: RecipeRun = {
		...attempt(LEFT.id, [50, 120]),
		id: 'retest',
		comparison: undefined,
		testedAt: '2026-01-02T00:00:00Z',
	};
	const initialFailure: RecipeRun = {
		...A,
		comparison: undefined,
		status: 'failed',
		reason: 'internal-error',
		metrics: [],
	};
	test('attributes a backfilled failure only to the first passing retry', () => {
		const later = { ...latest, id: 'later', testedAt: '2026-01-03T00:00:00Z' };
		const { events } = project([later, latest, initialFailure]);
		expect(events.find(({ at }) => at === latest.testedAt)?.detail).toContain(
			'same recipe passed on retry'
		);
		expect(events.find(({ status }) => status === 'current')?.detail).toBeUndefined();
		expect(JSON.stringify(events)).not.toMatch(INTERNAL);
	});
	test.each([
		['different engine', { revisionId: RIGHT.id }],
		['comparison arm', { comparison: ATTEMPT }],
		['supplemental run', { supplemental: true }],
		['simultaneous failure', { testedAt: latest.testedAt }],
	] as const)('does not claim a fix for a %s', (_, changes) => {
		const { events } = project([{ ...initialFailure, ...changes }, latest]);
		expect(events.find(({ status }) => status === 'current')?.detail).toBeUndefined();
	});

	test.each([
		[A, latest],
		[latest, A],
	])('uses the newest exact run, not the fastest', (a, b) => {
		const { events } = project([a, b, B]);
		const current = events.find(({ status }) => status === 'current');
		expect(
			events.filter(({ measuredAt, at }) => (measuredAt ?? at) === latest.testedAt)
		).toHaveLength(1);
		expect(
			events.some(({ status, at }) => status === 'passed' && at === A.testedAt)
		).toBeTrue();
		expect(current).toMatchObject({
			measuredAt: latest.testedAt,
			throughput: [
				[1, '50.00'],
				[16, '120.00'],
			],
		});
	});

	test.each([
		['FP8 + BF16 LoRA', 'FP8 + BF16 LoRA'],
		['Q6_K', 'Q6_K'],
		['NVFP4 / MXFP8', 'NVFP4 / MXFP8'],
		['NVFP4 / MXFP8 internal-note', undefined],
		['FP8 + BF16 LoRA internal-note', undefined],
	] as const)('filters paired precision in public history: %s', (precision, expected) => {
		const config = { ...LEFT, model: { ...MODEL, precision } };
		const batch = { ...BATCH, revisions: [config], comparisons: [] };
		const [{ events }] = projectHistories([batch], [CHOICE]);
		expect(events[0].precision).toBe(expected);
	});

	test('compares repinned launches without conflating tuning arms or exposing their identities', () => {
		const version = (revision: string, build: string, arm: string): RecipeRevision => ({
			...LEFT,
			id: `internal-${revision}-${arm}`,
			kind: 'experiment',
			model: { ...MODEL, revision: revision.repeat(40) },
			engine: { id: 'vLLM', version: build },
			launch: {
				runtime: 'docker',
				commands: [
					`docker run org/engine:${build}@sha256:${revision.repeat(64)} serve --revision ${revision.repeat(40)}`,
				],
				settings: { arm: `internal-${arm}` },
			},
		});
		const old = version('a', '1.0', 'control');
		const other = version('b', '2.0', 'tuned');
		const current = { ...version('b', '2.0', 'control'), kind: 'catalog' as const };
		const revisions = [old, other, current];
		const runs = revisions.map(({ id }, index) => ({
			...attempt(id, [100, 200]),
			comparison: undefined,
			testedAt: `2026-01-0${index + 1}T00:00:00Z`,
		}));
		const [history] = projectHistories(
			[{ ...BATCH, revisions, comparisons: [], runs }],
			[CHOICE]
		);
		const groups = trendGroups(history.events);
		expect(groups.map((group) => group.map((e) => e.measuredAt ?? e.at))).toEqual([
			[runs[0].testedAt, runs[2].testedAt],
		]);
		expect(JSON.stringify(history)).not.toMatch(PRIVATE_LAUNCH_DETAILS);
	});

	test('keeps distinct workload identities private even when the public labels match', () => {
		const other = { ...BATCH.workloads[0], id: 'internal-alternate-inputs' };
		const runs = [A, B, { ...latest, workloadId: other.id }];
		const [{ events }] = projectHistories(
			[{ ...BATCH, workloads: [...BATCH.workloads, other], runs }],
			[CHOICE]
		);
		const current = events.find(({ status }) => status === 'current');
		const [first, second] = events.filter(({ status }) => status === 'passed');
		expect(first.workload).toBe(current?.workload);
		expect(first.workloadId).toBeDefined();
		expect(first.workloadId).toBe(second.workloadId);
		expect(current?.workloadId).toBeDefined();
		expect(current?.workloadId).not.toBe(first.workloadId);
		expect(JSON.stringify(events)).not.toMatch(INTERNAL);
	});

	test('counts MI300X passes only, including when other hardware ran the same recipe', () => {
		const other = { ...latest, system: { accelerator: { ...GPU, model: 'MI355X' } } };
		const count = (runs: RecipeRun[]) =>
			mi300xPasses(indexHistory([{ ...BATCH, runs }])).get(LEFT.recipeId) ?? 0;
		expect(count([other])).toBe(0);
		expect(count([other, A, { ...B, supplemental: true }])).toBe(1);
		expect(count([other, A, B])).toBe(2);
	});

	test('keeps independent measurements with equal rates', () => {
		const { events } = project([A, { ...latest, metrics: A.metrics }]);
		expect(
			events
				.filter(({ throughput }) => throughput?.length)
				.map(({ measuredAt, at }) => measuredAt ?? at)
		).toEqual([latest.testedAt, A.testedAt]);
	});

	test.each([
		{ supplemental: true },
		{ status: 'failed', reason: 'Timed out' },
		{ status: 'skipped', reason: 'No hardware' },
		{ system: { accelerator: { ...GPU, count: 4 } } },
		{ system: { accelerator: { ...GPU, model: 'MI355X' } } },
		{ metrics: [] },
	] satisfies Partial<RecipeRun>[])('keeps a later ineligible result separate: %j', (change) => {
		const { events } = project([A, { ...latest, ...change }]);
		expect(events.find(({ status }) => status === 'current')?.measuredAt).toBe(A.testedAt);
	});

	test.each([
		['auxiliary-inventory', 'unavailable', 'expected a file count'],
		['view-identity', 'unavailable', 'temporary path'],
		['processor-view', 'unavailable', 'visual processor'],
		['legacy-binding', 'unavailable', 'network port'],
		['stream-accounting', 'failed', 'Timing results are incomplete'],
		['audio-probe', 'failed', 'No transcription was verified'],
		['startup-timeout', 'failed', 'API was not ready within one hour'],
		['activation', 'failed', 'adapter failed activation checks'],
	] as const)('separates %s from measured results', (phase, status, explanation) => {
		const { events } = project([
			A,
			{
				...latest,
				status: 'failed',
				reason: 'internal-error: /var/log',
				evidence: { phase, launched: status === 'failed' },
			},
		]);
		const failure = events.find(({ at }) => at === latest.testedAt);
		expect(failure?.status).toBe(status);
		expect(failure?.detail).toContain(explanation);
		if (status === 'unavailable') {
			expect(failure?.detail).toContain('The model did not start.');
		}
		expect(failure?.throughput).toBeUndefined();
		expect(failure?.streaming).toBeUndefined();
		expect(JSON.stringify(failure)).not.toMatch(INTERNAL);
		expect(events.find((event) => event.status === 'current')?.measuredAt).toBe(A.testedAt);
	});

	test('does not promote past successes on a blocked choice', () => {
		const [history] = projectHistories(
			[{ ...BATCH, runs: [A] }],
			[{ ...CHOICE, blocked: true }]
		);
		expect(
			history.events.find(({ status }) => status === 'current')?.throughput
		).toBeUndefined();
		expect(history.events.find(({ status }) => status === 'passed')?.throughput).toContainEqual(
			[1, '100.00']
		);
	});
});

describe('independent streaming measurements', () => {
	const distribution = (count: number, p50: number, p95 = p50, p99 = p95) => ({
		count,
		p50,
		p95,
		p99,
	});
	const idle = {
		status: 'unavailable' as const,
		scrapes: 0,
		schedulerSlots: null,
		running: null,
		queued: null,
		peakRunning: null,
		peakQueued: null,
		activeSharePct: null,
		batchSlotUtilizationPct: null,
	};
	const sampled = {
		status: 'partial' as const,
		scrapes: 10,
		schedulerSlots: 8,
		running: distribution(7, 4, 8),
		queued: distribution(7, 4, 8),
		peakRunning: 8,
		peakQueued: 8,
		activeSharePct: distribution(7, 50),
		batchSlotUtilizationPct: distribution(7, 50, 100),
		host: 'internal-scheduler',
	};
	const point = {
		concurrency: 16,
		ttftMs: { ...distribution(48, 64, 91, 105), path: '/var/log' },
		firstTextMs: null,
		tpotMs: distribution(48, 8, 10, 11),
		endToEndMs: distribution(48, 1100, 1400, 1500),
		interTokenMs: distribution(47 * 127, 8, 10, 12),
		interChunkMs: distribution(47 * 127 + 100, 8, 11, 14),
		tokenResolvedRequests: 47,
		scheduler: sampled,
		trace: 'internal-event',
	};
	const text = {
		concurrency: 1,
		ttftMs: null,
		firstTextMs: distribution(3, 10, 20),
		tpotMs: null,
		endToEndMs: distribution(3, 1500, 2000),
		interTokenMs: null,
		interChunkMs: distribution(300, 15, 18, 22),
		tokenResolvedRequests: 0,
		scheduler: idle,
	};
	const busy = {
		...text,
		concurrency: 64,
		firstTextMs: distribution(192, 100, 200, 350),
		endToEndMs: distribution(192, 1800, 2200, 2600),
		interChunkMs: distribution(192 * 100, 15, 18, 22),
		scheduler: { ...idle, scrapes: 4, status: 'no active requests observed' as const },
	};
	const streaming = {
		testedAt: '2026-01-03T00:00:00Z',
		workload: 'streaming-512-in-128-out-v1',
		model: '/var/log/internal-model',
		engine: 'vllm',
		inputSha256: ATTEMPT.inputSha256,
		seed: 48,
		inputTokens: 512,
		outputTokens: 128,
		warmupBatches: 1,
		measuredBatches: 3,
		percentiles: 'nearest-rank',
		schedulerPollMs: 100,
		points: [point, text, busy],
	};
	const run: RecipeRun = {
		...A,
		comparison: undefined,
		metrics: [...A.metrics, { ...A.metrics[1], concurrency: 64 }],
		evidence: { streaming },
	};

	test('pairs the pass with its exact measurement without changing timeline order or leaking evidence', () => {
		const newer = { ...B, testedAt: '2026-01-02T00:00:00Z' };
		const history = project([run, newer]);
		const [experiment, current] = history.events;
		expect(experiment.at).toBe(newer.testedAt);
		expect(experiment.kind).toBe('experiment');
		expect(experiment.latestExperiment).toBeUndefined();
		expect(experiment.streaming).toBeUndefined();
		expect(current.status).toBe('current');
		expect(current.measuredAt).toBe(A.testedAt);
		expect(current.throughput?.[0]).toEqual([1, '100.00']);
		expect(current.streaming?.testedAt).toBe(streaming.testedAt);
		expect(current.streaming?.points.map(({ concurrency }) => concurrency)).toEqual([
			16, 1, 64,
		]);
		expect(current.streaming?.points[0]).toMatchObject({
			ttftMs: distribution(48, 64, 91, 105),
			interTokenMs: point.interTokenMs,
			interChunkMs: point.interChunkMs,
			scheduler: {
				status: 'partial',
				activeSharePct: sampled.activeSharePct,
				batchSlotUtilizationPct: sampled.batchSlotUtilizationPct,
			},
		});
		const invalidPower = project([{ ...run, evidence: { streaming, gpuEnergy: {} } }]);
		const measured = invalidPower.events.find(({ status }) => status === 'current');
		expect(measured?.streaming).toEqual(current.streaming);
		expect(measured?.energy).toBeUndefined();
		expect(current.streaming?.points[1]).toEqual(text);
		expect(current.streaming?.points[2].scheduler).toEqual(busy.scheduler);
		expect(JSON.stringify(history)).not.toMatch(INTERNAL);
	});

	test('keeps older latency off a newer throughput-only retest', () => {
		const { events } = project([run, { ...A, id: 'retest', testedAt: '2026-01-04T00:00:00Z' }]);
		expect(events.find(({ status }) => status === 'current')?.streaming).toBeUndefined();
		expect(events.find(({ at }) => at === A.testedAt)?.streaming?.testedAt).toBe(
			streaming.testedAt
		);
	});

	const invalid: [string, NonNullable<RecipeRun['evidence']>][] = [
		['untrusted date', { testedAt: 'internal-date' }],
		['replayed prompts', { seed: 47 }],
		['unknown percentile method', { percentiles: 'interpolated' }],
		['duplicate load', { points: [point, text, text] }],
		['extra load', { points: [...streaming.points, point] }],
		[
			'unordered times',
			{ points: [{ ...point, ttftMs: distribution(48, 90, 80) }, text, busy] },
		],
		[
			'interpolated tail with three requests',
			{ points: [point, { ...text, firstTextMs: distribution(3, 10, 15, 20) }, busy] },
		],
		[
			'invented token gaps',
			{ points: [point, { ...text, interTokenMs: distribution(3, 2) }, busy] },
		],
		[
			'unknown slot capacity',
			{ points: [{ ...point, scheduler: { ...sampled, schedulerSlots: null } }, text, busy] },
		],
		[
			'impossible share',
			{
				points: [
					{ ...point, scheduler: { ...sampled, activeSharePct: distribution(7, 101) } },
					text,
					busy,
				],
			},
		],
	];
	test.each(invalid)('withholds %s without losing throughput', (_, change) => {
		const { events } = project([
			{ ...run, evidence: { streaming: { ...streaming, ...change } } },
		]);
		const current = events.find(({ status }) => status === 'current');
		expect(current?.throughput?.[0]).toEqual([1, '100.00']);
		expect(current?.streaming).toBeUndefined();
	});
});

describe('GPU energy matched to throughput', () => {
	const workload = {
		id: 'random-512-in-128-out-v1',
		task: 'completion',
		parameters: {
			input: 'random token IDs',
			inputTokens: 512,
			outputTokens: 128,
			includesPrefill: true,
			statistic: 'median',
			warmupBatches: 1,
			measuredBatches: 3,
		},
	};
	const pin = ATTEMPT.inputSha256;
	const standard = { 'benchmark/rates.jsonl': pin };
	const portable = { 'rates.jsonl': pin };
	const batch = { ...BATCH, revisions: [LEFT], comparisons: [], workloads: [workload] };
	const powerRun = () => {
		// Burst one has the middle rate, but the highest power and energy.
		const points = [1, 16, 64].map((concurrency) => ({
			concurrency,
			bursts: [1, 2, 0.5].map((seconds, index) => ({
				burst: index + 1,
				seconds,
				outputTokens: 128 * concurrency,
				joules: [
					[400, 624],
					[100, 200],
					[110, 90],
				][index],
				maxOffsetNs: seconds * 20_000_000,
				maxGapNs: 40_000_000,
			})),
		}));
		return {
			...A,
			comparison: undefined,
			workloadId: workload.id,
			metrics: points.map(({ concurrency, bursts }) => ({
				...A.metrics[0],
				concurrency,
				value: 128 * concurrency,
				samples: bursts.map(({ outputTokens, seconds }) => outputTokens / seconds),
			})),
			evidence: {
				filesSha256: standard as Record<string, string>,
				gpuEnergy: {
					method: 'amd-smi-counter-v1',
					testedAt: A.testedAt,
					gpuCount: GPU.count,
					ratesSha256: pin,
					observerSha256: pin,
					traceSha256: pin,
					metaSha256: pin,
					points,
				},
			},
		};
	};
	const display = (...runs: RecipeRun[]) =>
		projectHistories([{ ...batch, runs }], [CHOICE])[0].events;

	test.each([standard, portable, { ...standard, ...portable }])(
		'uses the same burst across devices for %j',
		(filesSha256) => {
			const run = powerRun();
			run.evidence.filesSha256 = filesSha256;
			const [current] = display(run);
			expect(current).toMatchObject({
				status: 'current',
				bareMetal: true,
				measuredAt: A.testedAt,
				throughput: [
					[1, '128.00'],
					[16, '2,048.00'],
					[64, '8,192.00'],
				],
				energy: {
					1: { watts: '1,024', joulesPerToken: '8' },
					16: { watts: '1,024', joulesPerToken: '0.5' },
					64: { watts: '1,024', joulesPerToken: '0.125' },
				},
			});
			expect(JSON.stringify(current)).not.toMatch(INTERNAL);
		}
	);

	test('retains burst order for tied rates and never transfers partial energy to a retest', () => {
		const run = powerRun();
		const { points } = run.evidence.gpuEnergy;
		points.splice(1);
		const [, second] = points[0].bursts;
		second.seconds = 1;
		second.maxOffsetNs = 0;
		run.metrics[0].samples[1] = 128;
		const events = display(run, {
			...run,
			evidence: undefined,
			id: 'retest',
			testedAt: '2026-01-02T00:00:00Z',
		});
		expect(events.find(({ status }) => status === 'current')?.energy).toBeUndefined();
		expect(events.find(({ at }) => at === A.testedAt)?.energy).toEqual({
			1: { watts: '300', joulesPerToken: '2.34' },
		});
	});

	test.each([
		['missing digest', {}],
		['conflicting copies', { ...standard, 'rates.jsonl': 'a'.repeat(64) }],
	] as const)('retains throughput but not energy for %s', (_, filesSha256) => {
		const run = powerRun();
		const [event] = display({ ...run, evidence: { ...run.evidence, filesSha256 } });
		expect(event.throughput?.[0]).toEqual([1, '128.00']);
		expect(event.energy).toBeUndefined();
	});

	test.each([
		{ testedAt: '2026-01-01T00:00:01Z' },
		{ method: 'tdp' },
		{ gpuCount: 1 },
		{ ratesSha256: 'a'.repeat(64) },
		{ traceSha256: 'not a digest' },
	])('rejects unrelated measurement metadata %j', (change) => {
		const run = powerRun();
		Object.assign(run.evidence.gpuEnergy, change);
		expect(display(run)[0].energy).toBeUndefined();
	});

	test.each([
		{ burst: 0 },
		{ burst: 2 },
		{ seconds: 0 },
		{ seconds: 1.1 },
		{ outputTokens: 127 },
		{ joules: [100] },
		{ joules: [100, 0] },
		{ joules: [-1, 10] },
		{ joules: [Number.POSITIVE_INFINITY, 10] },
		{ joules: [1500, 1] },
		{ maxGapNs: 40_000_001 },
		{ maxOffsetNs: 20_000_001 },
	])('rejects invalid burst evidence %j', (change) => {
		const run = powerRun();
		Object.assign(run.evidence.gpuEnergy.points[0].bursts[0], change);
		expect(measuredEnergy(run, workload)).toBeUndefined();
	});

	test.each([
		{ unit: 'ms' },
		{ statistic: 'mean' },
		{ value: 127 },
		{ samples: [64, 128, 256] },
		{ samples: [128, 64] },
	])('rejects mismatched throughput %j', (change) => {
		const run = powerRun();
		Object.assign(run.metrics[0], change);
		expect(measuredEnergy(run, workload)).toBeUndefined();
	});

	test('rejects duplicate, unsupported, and out-of-order loads and different workloads', () => {
		const run = powerRun();
		const energy = run.evidence.gpuEnergy;
		const [one, sixteen] = energy.points;
		for (const points of [[one, one], [sixteen, one], [{ ...one, concurrency: 4 }]]) {
			energy.points = points;
			expect(measuredEnergy(run, workload)).toBeUndefined();
		}
		energy.points = [one];
		for (const change of [
			{ inputTokens: 1024 },
			{ includesPrefill: false },
			{ warmupBatches: 0 },
		]) {
			const parameters = { ...workload.parameters, ...change };
			expect(measuredEnergy(run, { ...workload, parameters })).toBeUndefined();
		}
	});
});

describe('controlled public summaries', () => {
	const invalidCounts: RecipeBatch['workloads'][number]['parameters'][] = [
		{ measuredBatches: true },
		{ measuredBatches: [1] },
		{ measuredBatches: { toString: 0 } },
	];
	test.each(invalidCounts)(
		'keeps the recorded rate when the workload count is not numeric: %j',
		(parameters) => {
			const workloads = [{ ...BATCH.workloads[0], parameters }];
			const runs = [
				{ ...A, comparison: undefined, metrics: [{ ...A.metrics[0], samples: [1] }] },
			];
			const [history] = projectHistories(
				[{ ...BATCH, comparisons: [], workloads, runs }],
				[CHOICE]
			);
			const current = history.events.find(({ status }) => status === 'current');
			expect(current?.throughput).toContainEqual([1, '100.00']);
		}
	);

	test('does not replace a recorded aggregate with a partial batch median', () => {
		const partial = { ...B.metrics[0], value: 75, samples: [1, 2] };
		const history = project([A, { ...B, metrics: [partial, B.metrics[1]] }]);
		const experiment = history.events.find(({ kind }) => kind === 'experiment');
		expect(experiment?.throughput).toContainEqual([1, '75.00']);
	});

	test('reports matched medians and ties by load, not the saved aggregate or internal metadata', () => {
		const misleading = { ...B.metrics[0], value: 1 };
		const history = project([A, { ...B, metrics: [misleading, B.metrics[1]] }]);
		const lines = history.comparisons.join(' ');
		expect(lines).toContain('Batch of 1 request: SGLang 2.0 (patched) (experiment) led');
		expect(lines).toContain('110.00 tokens/s');
		const experiment = history.events.find(({ kind }) => kind === 'experiment');
		expect(experiment?.throughput).toContainEqual([1, '110.00']);
		expect(lines).toContain('Batch of 16 requests: tie');
		expect(history.comparisons).toContainEqual(
			expect.objectContaining({
				source: expect.objectContaining({
					checkpoint: 'org/model',
					revision: MODEL.revision,
				}),
				gpu: '2 × MI300X',
				workload: expect.stringContaining(
					'512 input tokens + 128 output tokens = 640 tokens per request'
				),
			})
		);
		expect(history.events.find(({ status }) => status === 'current')).toMatchObject({
			at: BATCH.recordedAt,
			measuredAt: A.testedAt,
		});
		expect(JSON.stringify(history)).not.toMatch(INTERNAL);
	});

	test('does not present a planned comparison as a result of ordinary sweeps', () => {
		const history = project([
			{ ...A, comparison: undefined },
			{ ...B, comparison: undefined },
		]);
		expect(history.comparisons).toEqual([]);
	});

	test('omits unrun synthetic profiles without hiding their actual runs', () => {
		const profile = {
			...RIGHT,
			launch: {
				...RIGHT.launch,
				runtime: 'docker',
				settings: { syntheticAcceptanceLength: 3 },
			},
		};
		const batch = { ...BATCH, revisions: [LEFT, profile], comparisons: [] };
		const [planned] = projectHistories([{ ...batch, runs: [] }], [CHOICE]);
		expect(planned.events.map(({ status }) => status)).toEqual(['current']);
		const runs = [{ ...B, comparison: undefined }];
		const [measured] = projectHistories([{ ...batch, runs }], [CHOICE]);
		expect(measured.events).toContainEqual(
			expect.objectContaining({ kind: 'experiment', status: 'passed' })
		);
	});

	test.each([
		['incomplete sweep', [A, { ...B, metrics: [B.metrics[0]] }], 'incomplete'],
		['supplemental test', [A, { ...B, supplemental: true }], 'incomplete'],
		[
			'different inputs',
			[A, { ...B, comparison: { ...ATTEMPT, inputSha256: 'd'.repeat(64) } }],
			'incomparable',
		],
	] satisfies [string, RecipeRun[], string][])(
		'does not infer winners from %s',
		(_, runs, reason) => {
			const lines = project(runs)
				.comparisons.map((line) => (typeof line === 'string' ? line : line.gpu))
				.join(' ');
			expect(lines).toContain(reason);
			expect(lines).not.toMatch(RESULT);
		}
	);

	test('does not copy a manual GGUF run to the blocked recipe for the same weights', () => {
		const blocked = { ...CHOICE, blocked: true } as const;
		const manual = { ...CHOICE, id: 'llama-cpp-model' };
		const model = { ...MODEL, format: 'GGUF', precision: 'Q4_K_S' };
		const revision = {
			...RIGHT,
			recipeId: `wif:${manual.id}`,
			engine: { id: 'llama.cpp', version: 'b1234' },
			launch: {
				runtime: 'docker',
				argv: ['--ctx-size', '131072', '--parallel', '64', '--kv-unified'],
			},
			model,
		};
		const batch = {
			...BATCH,
			comparisons: [],
			revisions: [{ ...LEFT, model }, revision],
			runs: [
				{
					...B,
					comparison: undefined,
					evidence: { engineInitialization: { resolvedMaxModelLen: 131_072 } },
				},
			],
		};
		const [unsupported, supported] = projectHistories([batch], [blocked, manual]);
		expect(unsupported.events.some(({ status }) => status === 'passed')).toBeFalse();
		expect(unsupported.comparisons.join(' ')).toContain('Public launch unavailable');
		expect(supported.events[0]).toMatchObject({
			status: 'passed',
			engine: 'llama.cpp',
			build: 'b1234',
		});
		expect(supported.events[0].precision).toContain('Q4_K_S');
		expect(supported.events[0].context).toBeUndefined();
		expect(supported.events[0].detail).toContain(
			'131,072 context tokens shared across 64 slots'
		);
	});

	test('keeps retirement and untested experiments; excludes failed rates and private text', () => {
		const failed: RecipeRun = {
			...A,
			status: 'failed',
			reason: 'internal-error at 192.0.2.3',
			evidence: { stderr: '/var/log', secret: 'internal-log' },
		};
		const retired: RecipeBatch = {
			schemaVersion: 1,
			recordedAt: '2026-01-02T00:00:00.000Z',
			retired: [LEFT.recipeId],
			runs: [],
			workloads: [],
			revisions: [],
		};
		const [history] = projectHistories([{ ...BATCH, runs: [failed] }, retired], [CHOICE]);
		expect(history.events.map(({ status }) => status)).toEqual([
			'retired',
			'previous',
			'untested',
			'failed',
		]);
		expect(history.events[2]).toMatchObject({ kind: 'experiment', build: '2.0 (patched)' });
		expect(history.events[3].metrics).toBeUndefined();
		expect(history.events[3].throughput).toBeUndefined();
		expect(JSON.stringify(history)).not.toMatch(INTERNAL);
	});
});
