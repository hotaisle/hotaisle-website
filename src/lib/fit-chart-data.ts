import { scaleLinear } from '@tanstack/charts/scales/linear';
import type {
	HistoryEvent,
	HistoryPercentiles,
	StreamingPoint,
	ThroughputUpdate,
} from '@/lib/fit-history.ts';
import { BATCH_HEADER, batchLabel } from '@/lib/fit-history.ts';

export interface Reading {
	text: string;
	value: number;
}

export interface ChartColumn {
	note?: string;
	title: string;
	values: (Reading | null)[];
	x: string;
}

export interface ChartView {
	axis: string;
	columns: ChartColumn[];
	label: string;
	series: string[];
}

const GROUP_SEPARATOR = /,/gu;
const VALUE = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const COUNT = new Intl.NumberFormat('en-US');
const CHANGE = new Intl.NumberFormat('en-US', {
	style: 'percent',
	signDisplay: 'exceptZero',
	maximumFractionDigits: 1,
});
const PERCENT = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });
const LIST = new Intl.ListFormat('en-US');
const THROUGHPUT = 'Output tokens/s';
const POWER = 'Average GPU power (W)';
const ENERGY = 'Energy (J/output token)';
const BATCH_METRICS = [THROUGHPUT, POWER, ENERGY] as const;
const TICK = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 5 });
export const PERCENTILES = ['p50', 'p95', 'p99'] as const;
const TIMINGS = [
	['ttftMs', 'TTFT (ms)'],
	['firstTextMs', 'First text (ms)'],
	['tpotMs', 'TPOT (ms)'],
	['endToEndMs', 'End to end (ms)'],
	['interTokenMs', 'Token gap (ms)'],
	['interChunkMs', 'Chunk gap (ms)'],
] as const;
const GAUGES = [
	['running', 'Running'],
	['queued', 'Queued'],
	['activeSharePct', 'Active share (%)'],
	['batchSlotUtilizationPct', 'Slot use (%)'],
] as const;

function reading(text?: string): Reading | null {
	if (!text) {
		return null;
	}
	const value = Number(text.replaceAll(GROUP_SEPARATOR, ''));
	return Number.isFinite(value) ? { value, text } : null;
}

function measurements(
	rate: string,
	energy: NonNullable<HistoryEvent['energy']>[number] | undefined
) {
	return [reading(rate), reading(energy?.watts), reading(energy?.joulesPerToken)];
}

export function batchViews(
	rates: ThroughputUpdate['throughput'],
	energy?: HistoryEvent['energy']
): ChartView[] {
	const rows = rates.map(([count, rate]) => {
		const power = energy?.[count];
		const values = measurements(rate, power);
		return { count, values, rate, power };
	});
	const views: ChartView[] = [];
	for (const [index, label] of BATCH_METRICS.entries()) {
		if (!rows.some(({ values }) => values[index])) {
			continue;
		}
		const columns = rows.map(({ count, values, rate, power }) => {
			const extra: string[] = [];
			if (label !== THROUGHPUT) {
				extra.push(`${rate} output tokens/s`);
			}
			if (power && label !== POWER) {
				extra.push(`${power.watts} W across all GPUs`);
			}
			if (power && label !== ENERGY) {
				extra.push(`${power.joulesPerToken} J/output token`);
			}
			if (energy && !power) {
				extra.push('GPU energy not measured');
			}
			return {
				x: String(count),
				title: batchLabel(count),
				values: [values[index]],
				note: extra.join(' · '),
			};
		});
		views.push({ label, axis: BATCH_HEADER, series: [label], columns });
	}
	return views;
}

export function percentileText(value: number) {
	return value > 0 && value < 0.01 ? '<0.01' : VALUE.format(value);
}

// Individual token gaps are a subset of chunk gaps. Equal counts mean the same samples.
export function distinctChunks({ interTokenMs, interChunkMs }: StreamingPoint) {
	return interChunkMs && interChunkMs.count !== interTokenMs?.count;
}

export function streamingMetrics(point: StreamingPoint) {
	const metrics = new Map<string, HistoryPercentiles>();
	for (const [key, label] of TIMINGS) {
		const values = point[key];
		if (values && (key !== 'interChunkMs' || distinctChunks(point))) {
			metrics.set(label, values);
		}
	}
	for (const [key, label] of GAUGES) {
		const values = point.scheduler[key];
		if (values) {
			metrics.set(label, values);
		}
	}
	return metrics;
}

export function samplingNote(point: StreamingPoint) {
	const { status, scrapes, peakRunning, peakQueued, schedulerSlots } = point.scheduler;
	const notes: string[] = [];
	if (point.tokenResolvedRequests !== point.endToEndMs.count) {
		notes.push(
			`Individual tokens timed in ${point.tokenResolvedRequests} of ${point.endToEndMs.count} requests.`
		);
	}
	if (status === 'unavailable') {
		notes.push('Scheduler gauges unavailable.');
		return notes.join(' ');
	}
	notes.push(`${COUNT.format(scrapes)} scheduler ${scrapes === 1 ? 'sample' : 'samples'}`);
	if (status !== 'sampled') {
		notes.push(status);
	}
	if (peakRunning !== null && peakQueued !== null) {
		notes.push(`peaks: ${peakRunning} running, ${peakQueued} queued`);
		notes.push(
			schedulerSlots
				? `${schedulerSlots} verified ${schedulerSlots === 1 ? 'slot' : 'slots'}`
				: 'slot limit unknown'
		);
	}
	return notes.join(' · ');
}

// The projection selects the latest passing experiment for the same weights and workload.
export function recipeComparison(experiment: HistoryEvent, current: HistoryEvent) {
	if (
		!(experiment.latestExperiment && current.throughput) ||
		current.bareMetal !== experiment.bareMetal
	) {
		return;
	}
	const baseline = new Map(current.throughput);
	const changes: string[] = [];
	let higher = false;
	let lower = false;
	for (const [count, rate] of experiment.throughput ?? []) {
		const original = reading(baseline.get(count));
		const result = reading(rate);
		if (!(original?.value && result)) {
			continue;
		}
		const change = result.value / original.value - 1;
		const requests = `${count} ${count === 1 ? 'request' : 'requests'}`;
		if (change === 0) {
			changes.push(`unchanged at ${requests}`);
			continue;
		}
		higher ||= change > 0;
		lower ||= change < 0;
		const amount = PERCENT.format(Math.abs(change));
		const difference = amount === '0%' ? 'less than 0.1%' : amount;
		changes.push(`${difference} ${change > 0 ? 'higher' : 'lower'} at ${requests}`);
	}
	if (changes.length) {
		const summary = higher && lower ? 'The experiment wasn’t consistently faster. ' : '';
		return `${summary}Compared with the current recipe, throughput was ${LIST.format(changes)}.`;
	}
}

function trendLabel(events: HistoryEvent[]) {
	const [first] = events;
	const labels: string[] = [];
	if (first.configuration !== undefined) {
		labels.push(`Configuration ${first.configuration}`);
	}
	if (events.some(({ status }) => status === 'current')) {
		labels.push('Current recipe');
	} else if (!first.configurationLabel) {
		labels.push(first.build?.endsWith(' (patched)') ? 'Patched build' : 'Earlier tests');
	}
	if (first.configurationLabel) {
		labels.push(first.configurationLabel);
	}
	return labels.join(' · ');
}

export function trendInfo(events: HistoryEvent[]) {
	const [first] = events;
	const hardware = [
		first.engine,
		first.gpu,
		first.precision,
		first.bareMetal ? 'Bare metal' : 'VM',
	];
	const workload = [first.workload];
	if (first.context) {
		workload.push(`Max context: ${COUNT.format(first.context)} tokens`);
	}
	return {
		configuration: trendLabel(events),
		title: hardware.filter(Boolean).join(' · '),
		workload: workload.join(' · '),
	};
}

export function trendRates(
	event: HistoryEvent,
	previous?: HistoryEvent
): ThroughputUpdate['throughput'] {
	const rates = event.throughput ?? [];
	if (!previous?.throughput) {
		return rates;
	}
	const baseline = new Map(previous.throughput);
	return rates.map(([count, rate]) => {
		const current = reading(rate);
		const prior = reading(baseline.get(count));
		if (!(current && prior?.value)) {
			return [count, rate];
		}
		return [count, `${rate} (${CHANGE.format(current.value / prior.value - 1)})`];
	});
}

interface ComparisonPoint extends Reading {
	earlier: boolean;
	event: HistoryEvent;
	joules: Reading | null;
	watts: Reading | null;
}

export function comparisonBatches(groups: HistoryEvent[][], visible: Set<HistoryEvent>) {
	const batches = new Map<number, ComparisonPoint[]>();
	for (const group of groups) {
		const seen = new Set<number>();
		for (let i = group.length - 1; i >= 0; i -= 1) {
			const event = group[i];
			if (!visible.has(event)) {
				continue;
			}
			for (const [count, rate] of event.throughput ?? []) {
				const [output, watts, joules] = measurements(rate, event.energy?.[count]);
				if (!output) {
					continue;
				}
				let points = batches.get(count);
				if (!points) {
					points = [];
					batches.set(count, points);
				}
				const earlier = seen.has(count) && event.status !== 'current';
				points.push({ ...output, watts, joules, event, earlier });
				seen.add(count);
			}
		}
	}
	return batches;
}

function comparisonDelta(value: number, reference: number) {
	const difference = value - reference;
	if (!difference) {
		return 'No change';
	}
	const ratio = difference / reference;
	if (Math.abs(ratio) < 0.0005) {
		return ratio > 0 ? '↑ <0.1%' : '↓ <0.1%';
	}
	return CHANGE.format(ratio);
}

function energyReading(sample: Reading | null, reference?: Reading | null) {
	if (!sample) {
		return;
	}
	return {
		text: sample.text,
		delta: reference?.value ? comparisonDelta(sample.value, reference.value) : '',
	};
}

export function comparisonPlot(samples: ComparisonPoint[], includeEarlier: boolean) {
	const points = includeEarlier ? samples : samples.filter(({ earlier }) => !earlier);
	const current = points.find(({ event }) => event.status === 'current');
	const baseline = current ?? points[0];
	const { gpu, bareMetal, revision } = baseline.event;
	const comparable =
		points.length > 1 &&
		baseline.value > 0 &&
		points.every(
			({ event }) =>
				event.gpu === gpu && event.bareMetal === bareMetal && event.revision === revision
		);
	const values = points.map(({ value }) => value);
	const high = Math.max(...values);
	const low = Math.min(...values);
	// Dots encode position, not length. Leave room for ties and small differences.
	const padding = Math.max((high - low) * 0.1, high * 0.02, 0.01);
	const axis = scaleLinear([Math.max(0, low - padding), high + padding], [0, 100]).nice(4);
	const ticks = [0, 25, 50, 75, 100].map((percent) => TICK.format(axis.invert(percent)));
	const reference = comparable ? baseline : undefined;
	return {
		ticks,
		reference: reference?.event,
		points: points.map((point) => {
			const compare = point === reference ? undefined : reference;
			return {
				event: point.event,
				text: point.text,
				position: `${axis(point.value)}%`,
				delta: compare ? comparisonDelta(point.value, compare.value) : '',
				watts: energyReading(point.watts, compare?.watts),
				joules: energyReading(point.joules, compare?.joules),
			};
		}),
	};
}
