import type { ServingBenchmark } from '@/lib/serving-recipes.ts';
import { formatThroughput } from '@/lib/serving-recipes.ts';

const LOCAL_TIME = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'medium' });
export const BATCH_METHOD =
	'Batch size is the number of requests sent together. The engine can queue requests or combine them into different batches.';
export const ENERGY_METHOD =
	'Average watts and joules per output token cover all assigned GPUs, including idle draw, not the whole server. We interpolate GPU energy counters over the burst with the median output rate, including prompt processing. Timing is approximate. A dash means there was not enough coverage.';
export const BATCH_HEADER = 'Batch (requests)';
export const POWER_HEADER = 'Avg GPU W';
export const ENERGY_HEADER = 'J/output token';

export function requestContext(min: number, output: number, max = min) {
	const range = (extra: number) =>
		min === max ? String(min + extra) : `${min + extra}–${max + extra}`;
	return `${range(0)} input tokens + ${output} output tokens = ${range(output)} tokens per request`;
}

export function benchmarkContext(workload?: string) {
	switch (workload) {
		case 'random-512-in-128-out-v1':
			return requestContext(512, 128);
		case 'warm-38-40-in-128-out-v1':
			return requestContext(38, 128, 40);
		default:
			return '';
	}
}

export function batchLabel(count: number) {
	return `Batch of ${count} ${count === 1 ? 'request' : 'requests'}`;
}

// Public, read-only projection. Never send launch commands, host identifiers or logs.
export interface HistoryPercentiles {
	count: number;
	p50: number;
	p95: number;
	p99: number;
}

export interface StreamingPoint {
	concurrency: number;
	endToEndMs: HistoryPercentiles;
	firstTextMs: HistoryPercentiles | null;
	interChunkMs: HistoryPercentiles | null;
	interTokenMs: HistoryPercentiles | null;
	scheduler: {
		status: 'sampled' | 'partial' | 'unavailable' | 'no active requests observed';
		scrapes: number;
		schedulerSlots: number | null;
		running: HistoryPercentiles | null;
		peakRunning: number | null;
		queued: HistoryPercentiles | null;
		peakQueued: number | null;
		activeSharePct: HistoryPercentiles | null;
		batchSlotUtilizationPct: HistoryPercentiles | null;
	};
	tokenResolvedRequests: number;
	tpotMs: HistoryPercentiles | null;
	ttftMs: HistoryPercentiles | null;
}

export interface StreamingMeasurement {
	points: StreamingPoint[];
	schedulerPollMs: number;
	testedAt: string;
}

export interface ValidationResult {
	endpoint?: string;
	facts: [label: string, value: string][];
	settings?: [label: string, value: string][];
	task: string;
}

export interface ReplaySample {
	points: {
		at: string;
		concurrency: number;
		duration: number;
		endToEnd: number;
		firstToken: number;
		inputTokens: number;
		output: number;
		outputPerGpu: number;
		outputTokens: number;
		totalPerGpu: number;
	}[];
	task: 'agentic-coding' | 'fixed-seq-len';
}

export interface HistoryEvent {
	at: string;
	bareMetal?: boolean;
	blocker?: 'access' | 'missing' | 'multiNode' | 'unsupported';
	build?: string;
	checkpoint: string;
	// Local to one selection; distinguishes launches without publishing their contents.
	configuration?: number;
	configurationLabel?: string;
	context?: number;
	detail?: string;
	energy?: Record<number, { joulesPerToken: string; watts: string }>;
	engine: string;
	gpu?: string;
	indexPatch?: { component: string; project: string; pr: number };
	kind: 'catalog' | 'experiment' | 'historical';
	latestExperiment?: true;
	measuredAt?: string;
	metrics?: string[];
	modelScope?: true;
	precision?: string;
	previousWeights?: RevisionSource;
	revision: string;
	sample?: ReplaySample;
	status:
		| 'current'
		| 'previous'
		| 'retired'
		| 'passed'
		| 'failed'
		| 'skipped'
		| 'unavailable'
		| 'untested';
	streaming?: StreamingMeasurement;
	supplemental?: boolean;
	throughput?: [concurrency: number, tokensPerSecond: string][];
	validation?: ValidationResult;
	workload?: string;
	// Opaque identity: distinct test inputs can share the same public workload label.
	workloadId?: string;
}

export type RevisionSource = Pick<HistoryEvent, 'checkpoint' | 'revision' | 'modelScope'>;

export interface ThroughputUpdate {
	at: string;
	bareMetal?: boolean;
	energy?: HistoryEvent['energy'];
	throughput: NonNullable<HistoryEvent['throughput']>;
}

export interface BenchmarkUpdates {
	retest: ThroughputUpdate;
	testedLauncher?: { command: string; path: string };
}

export function benchmarkRates(
	benchmark: ServingBenchmark,
	updates?: BenchmarkUpdates
): ThroughputUpdate['throughput'] {
	return (
		updates?.retest.throughput ??
		Object.entries(benchmark.outputTokensPerSecond).map(([count, rate]) => [
			Number(count),
			formatThroughput(rate),
		])
	);
}

// Publication is metadata for a measured run, not its place in the timeline.
export function historyDate({ at, measuredAt }: HistoryEvent) {
	return measuredAt ?? at;
}

export function measurementDate(at: string) {
	return LOCAL_TIME.format(Date.parse(at));
}

export interface FitHistory {
	checkpoint: string;
	comparisons: (
		| string
		| { label: string; source: RevisionSource; gpu?: string; workload?: string }
	)[];
	configurations?: Record<number, string[]>;
	events: HistoryEvent[];
	selection: string;
}
