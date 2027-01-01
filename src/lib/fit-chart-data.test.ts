import { describe, expect, test } from 'bun:test';
import {
	batchViews,
	comparisonBatches,
	comparisonPlot,
	percentileText,
	recipeComparison,
	samplingNote,
	streamingMetrics,
	trendRates,
} from '@/lib/fit-chart-data.ts';
import type { HistoryEvent, StreamingPoint, ThroughputUpdate } from '@/lib/fit-history.ts';

const rates: ThroughputUpdate['throughput'] = [
	[1, '40.10'],
	[16, '1,000.00'],
	[64, '1,234.50'],
];
const energy = { 16: { watts: '1,500', joulesPerToken: '1.50' } };
const event: HistoryEvent = {
	at: '2026-11-01T05:00:00Z',
	kind: 'historical',
	status: 'passed',
	checkpoint: 'org/model',
	engine: 'vLLM',
	revision: 'a'.repeat(40),
	build: '1',
	throughput: rates,
	energy,
};
const gap = { count: 10, p50: 0.001, p95: 2, p99: 4 };
const point: StreamingPoint = {
	concurrency: 1,
	tokenResolvedRequests: 2,
	interTokenMs: gap,
	interChunkMs: gap,
	endToEndMs: { ...gap, count: 3 },
	ttftMs: null,
	firstTextMs: null,
	tpotMs: null,
	scheduler: {
		status: 'partial',
		scrapes: 3,
		schedulerSlots: null,
		peakRunning: 1,
		peakQueued: 0,
		queued: { count: 2, p50: 0, p95: 0, p99: 0 },
		running: null,
		activeSharePct: null,
		batchSlotUtilizationPct: null,
	},
};

describe('Benchmark chart measurements', () => {
	test('retains missing batches as gaps on independent power and energy scales', () => {
		const [rate, power, cost] = batchViews(rates, energy);
		expect(rate.columns[2].values).toEqual([{ value: 1234.5, text: '1,234.50' }]);
		expect(rate.columns[1].note).toContain('1,500 W');
		expect(rate.columns[1].note).toContain('1.50 J/output token');
		expect(power.columns.map(({ values }) => values[0]?.value ?? null)).toEqual([
			null,
			1500,
			null,
		]);
		expect(cost.columns[1].values).toEqual([{ value: 1.5, text: '1.50' }]);
		expect(cost.columns[1].note).toContain('1,000.00 output tokens/s');
		expect(
			batchViews([
				[1, '41.13'],
				[4, '130.40'],
			]).map(({ columns }) => columns.map(({ x }) => x))
		).toEqual([['1', '4']]);
	});

	test('combines percentiles without treating unsampled gauges as zero or duplicating token gaps', () => {
		const missing: StreamingPoint = {
			...point,
			concurrency: 16,
			interChunkMs: { ...gap, count: 12 },
			scheduler: {
				...point.scheduler,
				status: 'unavailable',
				scrapes: 0,
				queued: null,
				peakRunning: null,
				peakQueued: null,
			},
		};
		const sampled = streamingMetrics(point);
		const unavailable = streamingMetrics(missing);
		expect(sampled.get('Queued')).toEqual({ count: 2, p50: 0, p95: 0, p99: 0 });
		expect(unavailable.has('Queued')).toBeFalse();
		expect(sampled.has('Slot use (%)')).toBeFalse();
		expect(sampled.has('Chunk gap (ms)')).toBeFalse();
		expect(sampled.get('Token gap (ms)')).toEqual(gap);
		expect(unavailable.get('Chunk gap (ms)')?.count).toBe(12);
		expect(percentileText(gap.p50)).toBe('<0.01');
		expect(samplingNote(point)).toContain('2 of 3 requests');
		expect(samplingNote(missing)).toContain('Scheduler gauges unavailable.');
	});

	test('matches run rates by batch count rather than array position', () => {
		const updated: HistoryEvent = {
			...event,
			throughput: [
				[64, '1,234.50'],
				[1, '80.20'],
				[16, '900.00'],
			],
		};
		expect(trendRates(updated, event)).toEqual([
			[64, '1,234.50 (0%)'],
			[1, '80.20 (+100%)'],
			[16, '900.00 (-10%)'],
		]);
	});

	test('only compares shared batch sizes with a usable baseline on the same hardware', () => {
		const experiment = { ...event, latestExperiment: true as const, bareMetal: true };
		const current: HistoryEvent = {
			...event,
			status: 'current',
			bareMetal: true,
			throughput: [
				[1, '0.00'],
				[16, '999.99'],
				[32, '200.00'],
			],
		};
		const result = recipeComparison(experiment, current);
		expect(result).toContain('less than 0.1% higher at 16 requests');
		expect(result).not.toContain('at 1 request');
		expect(result).not.toContain('32 requests');
		expect(result).not.toContain('64 requests');
		expect(recipeComparison(experiment, { ...current, bareMetal: false })).toBeUndefined();
	});

	test('aligns different batches across experiments without mixing baselines or scaling to hidden runs', () => {
		const patch: HistoryEvent = {
			...event,
			kind: 'experiment',
			configuration: 2,
			throughput: [
				[16, '500.00'],
				[1, '80.20'],
			],
			energy: undefined,
		};
		const repeat: HistoryEvent = {
			...patch,
			throughput: [
				[1, '40.10'],
				[16, '750.00'],
			],
			energy: { 16: { watts: '750', joulesPerToken: '1.00' } },
		};
		const batches = comparisonBatches([[event], [patch, repeat]], new Set([event, repeat]));
		expect(batches.get(64)?.map(({ text }) => text)).toEqual(['1,234.50']);
		const equal = comparisonPlot(batches.get(1) ?? [], false);
		expect(equal.points[0].position).toBe(equal.points[1].position);
		expect(equal.points[1].delta).toBe('No change');
		const plot = comparisonPlot(batches.get(16) ?? [], true);
		expect(plot.points.map(({ text, delta }) => [text, delta])).toEqual([
			['1,000.00', ''],
			['750.00', '-25%'],
		]);
		expect(Number.parseFloat(plot.points[1].position)).toBeLessThan(
			Number.parseFloat(plot.points[0].position)
		);
		expect(equal.points[0].watts).toBeUndefined();
		expect(plot.points[0].watts?.text).toBe('1,500');
		expect(plot.points[1].watts).toEqual({ text: '750', delta: '-50%' });
		expect(plot.points[1].joules).toEqual({ text: '1.00', delta: '-33.3%' });
	});

	test('keeps energy readings with their own run when a retest only measured throughput', () => {
		const latest = { ...event, energy: undefined };
		const other = { ...event, revision: 'b'.repeat(40) };
		const batches = comparisonBatches(
			[[event, latest], [other]],
			new Set([event, latest, other])
		);
		const samples = batches.get(16) ?? [];
		const output = comparisonPlot(samples, false);
		expect(output.points.map((sample) => sample.event)).toEqual([latest, other]);
		expect(output.reference).toBeUndefined();
		expect(output.points[1].delta).toBe('');
		expect(output.points[0].watts).toBeUndefined();
		const all = comparisonPlot(samples, true);
		expect(all.points.map(({ watts }) => watts?.text)).toEqual([undefined, '1,500', '1,500']);
		expect(all.points[2].joules?.delta).toBe('');
	});

	test('omits changes for missing and zero baselines', () => {
		expect(trendRates(event, { ...event, throughput: [[1, '0.00']] })).toEqual(rates);
	});
});
