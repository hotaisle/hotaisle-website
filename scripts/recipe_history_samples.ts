import type { HistoryEvent } from '@/lib/fit-history.ts';
import type { HistoryIndex, RecipeRun, RecipeWorkload } from './recipe_history_store.ts';

function samplePoint(run: RecipeRun, workload: RecipeWorkload) {
	const { evidence, metrics } = run;
	const { concurrency, inputTokens, outputTokens } = evidence ?? {};
	if (
		!(
			evidence &&
			evidence.fullReplay === false &&
			evidence.syntheticAcceptance === false &&
			typeof concurrency === 'number' &&
			Number.isSafeInteger(concurrency) &&
			concurrency > 0 &&
			concurrency === evidence.completedRequests &&
			concurrency === workload.parameters.concurrency &&
			workload.parameters.unit === 'requests' &&
			workload.parameters.batches === 1 &&
			typeof inputTokens === 'number' &&
			typeof outputTokens === 'number'
		)
	) {
		return;
	}
	const value = (name: string, unit: string) => {
		const entry = metrics.find(
			(m) => m.name === name && m.unit === unit && m.concurrency === concurrency
		);
		if (!entry || entry.value < 0) {
			throw new Error(`Invalid ${name} in ${run.id}`);
		}
		return entry.value;
	};
	const prefix = workload.task === 'agentic-coding' ? 'p90' : 'median';
	return {
		at: run.testedAt,
		concurrency,
		inputTokens,
		outputTokens,
		duration: value('duration', 's'),
		output: value('outputThroughput', 'tokens/s'),
		outputPerGpu: value('outputThroughputPerGpu', 'tokens/s/GPU'),
		totalPerGpu: value('totalThroughputPerGpu', 'tokens/s/GPU'),
		firstToken: value(`${prefix}TimeToFirstToken`, 's'),
		endToEnd: value(`${prefix}EndToEndLatency`, 's'),
	};
}

// These short bursts belong to the chat-validated server that handled them.
// They aren't independent launches, standard 512/128 tests or published replays.
export function attachSample(
	launches: Map<string, HistoryEvent>,
	history: HistoryIndex,
	run: RecipeRun,
	workload: RecipeWorkload
) {
	const id = run.evidence?.launchRunId;
	if (!run.supplemental || run.status !== 'passed' || typeof id !== 'string') {
		return false;
	}
	const { task } = workload;
	const parent = history.runs.get(id);
	const event = launches.get(id);
	const point = samplePoint(run, workload);
	if (
		!event?.validation ||
		parent?.revisionId !== run.revisionId ||
		!parent.evidence?.collectionSha256 ||
		parent.evidence.collectionSha256 !== run.evidence?.collectionSha256 ||
		!(
			task === 'fixed-seq-len' ||
			(task === 'agentic-coding' && workload.parameters.sessionTrees === false)
		) ||
		!point
	) {
		throw new Error(`Unmatched replay sample: ${run.id}`);
	}
	event.sample ??= { task, points: [] };
	if (event.sample.task !== task) {
		throw new Error(`Mixed sample workloads for ${id}`);
	}
	event.sample.points.push(point);
	return true;
}
