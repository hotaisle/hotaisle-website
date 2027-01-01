import { z } from 'astro/zod';
import type { HistoryEvent } from '@/lib/fit-history.ts';
import type { RecipeRun, RecipeWorkload } from './recipe_history_store.ts';

const MAX_WINDOW_NS = 40_000_000;
const MAX_OFFSET_NS_PER_SECOND = 20_000_000; // 2% of the measured duration.
const MAX_DEVICE_WATTS = 1500;
const OUTPUT_TOKENS = 128;
const WATTS = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const JOULES = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 });
const burst = z.object({
	burst: z.int(),
	seconds: z.number().positive(),
	outputTokens: z.int().positive(),
	joules: z.array(z.number().positive()).min(1).max(8),
	maxOffsetNs: z.int().nonnegative().max(MAX_WINDOW_NS),
	maxGapNs: z.int().positive().max(MAX_WINDOW_NS),
});
const load = z.object({
	concurrency: z.literal([1, 16, 64]),
	bursts: z.array(burst).length(3),
});
const digest = z.hash('sha256');
const observation = z.object({
	method: z.literal('amd-smi-counter-v1'),
	testedAt: z.string(),
	gpuCount: z.int().positive().max(8),
	ratesSha256: digest,
	observerSha256: digest,
	traceSha256: digest,
	metaSha256: digest,
	points: z.array(load).min(1).max(3),
});
const files = z.object({
	'benchmark/rates.jsonl': digest.optional(),
	'rates.jsonl': digest.optional(),
});

function matchingRates(run: RecipeRun, hash: string) {
	const { data } = files.safeParse(run.evidence?.filesSha256);
	if (!data) {
		return false;
	}
	const standard = data['benchmark/rates.jsonl'];
	const portable = data['rates.jsonl'];
	return (standard ?? portable) === hash && (portable ?? standard) === hash;
}

// Python's round(rate, 2) rounds exact half-cent ties to even, unlike toFixed.
function roundedRate(rate: number) {
	const evenTie = Number.isInteger(rate * 8) && (rate * 8) % 4 === 1;
	return Number((evenTie ? rate - 0.005 : rate).toFixed(2));
}

function matchesBurst(
	point: z.infer<typeof burst>,
	index: number,
	gpus: number,
	output: number,
	rate: number
) {
	return (
		point.burst === index + 1 &&
		point.joules.length === gpus &&
		point.joules.every((joules) => joules < MAX_DEVICE_WATTS * point.seconds) &&
		point.outputTokens === output &&
		point.maxOffsetNs <= point.seconds * MAX_OFFSET_NS_PER_SECOND &&
		output / point.seconds === rate
	);
}

function measuredLoad(run: RecipeRun, { concurrency, bursts }: z.infer<typeof load>, gpus: number) {
	const matches = run.metrics.filter(
		(point) => point.name === 'outputThroughput' && point.concurrency === concurrency
	);
	const [metric] = matches;
	if (matches.length !== 1 || metric.unit !== 'tokens/s' || metric.statistic !== 'median') {
		return;
	}
	const { samples } = metric;
	if (
		samples?.length !== 3 ||
		!bursts.every((point, index) =>
			matchesBurst(point, index, gpus, OUTPUT_TOKENS * concurrency, samples[index])
		)
	) {
		return;
	}
	// Keep the burst identity (including ties), not independent medians of power and rate.
	const [, middle] = bursts.toSorted((a, b) => b.seconds - a.seconds);
	if (roundedRate(middle.outputTokens / middle.seconds) !== metric.value) {
		return;
	}
	const joules = middle.joules.reduce((total, value) => total + value, 0);
	const watts = joules / middle.seconds;
	if (watts < 0.5) {
		return;
	}
	return {
		watts: WATTS.format(watts),
		joulesPerToken: JOULES.format(joules / middle.outputTokens),
	};
}

function standardWorkload({ id, task, parameters }: RecipeWorkload) {
	return (
		id === 'random-512-in-128-out-v1' &&
		task === 'completion' &&
		parameters.input === 'random token IDs' &&
		parameters.inputTokens === 512 &&
		parameters.outputTokens === OUTPUT_TOKENS &&
		parameters.measuredBatches === 3 &&
		parameters.warmupBatches === 1 &&
		parameters.statistic === 'median' &&
		parameters.includesPrefill === true
	);
}

export function measuredEnergy(run: RecipeRun, workload: RecipeWorkload) {
	const { accelerator } = run.system;
	if (
		!run.evidence?.gpuEnergy ||
		accelerator?.model !== 'MI300X' ||
		!standardWorkload(workload)
	) {
		return;
	}
	const { data } = observation.safeParse(run.evidence.gpuEnergy);
	if (
		!data ||
		data.testedAt !== run.testedAt ||
		data.gpuCount !== accelerator.count ||
		!matchingRates(run, data.ratesSha256)
	) {
		return;
	}
	const energy: NonNullable<HistoryEvent['energy']> = {};
	let previous = 0;
	for (const point of data.points) {
		const result = measuredLoad(run, point, data.gpuCount);
		if (!result || point.concurrency <= previous) {
			return;
		}
		energy[point.concurrency] = result;
		previous = point.concurrency;
	}
	return energy;
}
