import { describe, expect, test } from 'bun:test';
import type { HistoryEvent } from '@/lib/fit-history.ts';
import { trendGroups } from '@/lib/fit-trends.ts';

const original: HistoryEvent = {
	at: '2026-01-01T00:00:00Z',
	bareMetal: true,
	build: '1.0',
	checkpoint: 'org/model',
	configuration: 1,
	context: 8192,
	engine: 'vLLM',
	gpu: '2 × MI300X',
	kind: 'historical',
	precision: 'FP8',
	revision: 'a'.repeat(40),
	status: 'passed',
	throughput: [
		[1, '100.00'],
		[16, '1,200.00'],
	],
	workload: 'Completion · 512 input tokens + 128 output tokens = 640 tokens per request',
};
const current: HistoryEvent = {
	...original,
	kind: 'catalog',
	status: 'current',
	at: '2026-01-09T00:00:00Z',
	measuredAt: '2026-01-02T00:00:00Z',
	build: '2.0',
};

describe('trendGroups', () => {
	test('orders by measurement, not publication, across build and weight changes', () => {
		const observation: HistoryEvent = {
			...original,
			at: '2026-01-03T00:00:00Z',
			kind: 'experiment',
			build: current.build,
			revision: 'b'.repeat(40),
			throughput: [
				[16, '1,300.00'],
				[1, '101.00'],
			],
		};
		const copy = { ...original, at: '2026-01-02T00:00:00.000Z', build: current.build };
		expect(trendGroups([copy, current])).toEqual([]);
		expect(trendGroups([observation, copy, original, current, copy])).toEqual([
			[original, current, observation],
		]);
	});

	test('uses workload identity even when labels coincide or change', () => {
		const first = { ...original, workloadId: 'a91c' };
		const other = { ...current, workloadId: 'c508' };
		expect(trendGroups([first, other])).toEqual([]);

		const renamed = { ...current, workloadId: first.workloadId, workload: 'Completion' };
		expect(trendGroups([first, renamed])).toEqual([[first, renamed]]);
	});

	test('keeps configuration order when a higher number has the latest retest', () => {
		const earlier = { ...original, configuration: 2, build: '1.0 (patched)' };
		const later = { ...original, configuration: 3, build: '1.0 (patched)' };
		const next = { ...earlier, at: '2026-01-04T00:00:00Z' };
		const newest = { ...later, at: '2026-01-05T00:00:00Z' };
		expect(trendGroups([next, earlier, current, newest, original, later])).toEqual([
			[original, current],
			[earlier, next],
			[later, newest],
		]);
	});

	test.each([
		{ checkpoint: 'org/other' },
		{ engine: 'SGLang' },
		{ build: '1.0 (patched)' },
		{ gpu: '4 × MI300X' },
		{ bareMetal: false },
		{ context: 4096 },
		{ workload: 'Completion · 1024 input tokens + 64 output tokens = 1088 tokens per request' },
		{
			throughput: [
				[1, '100.00'],
				[64, '2,500.00'],
			],
		},
		{ precision: 'BF16' },
		{ kind: 'experiment', configuration: 2 },
		{ status: 'failed' },
		{ supplemental: true },
	] satisfies Partial<HistoryEvent>[])('excludes an incompatible measurement: %j', (change) => {
		expect(trendGroups([{ ...original, ...change }, current])).toEqual([]);
	});
});
