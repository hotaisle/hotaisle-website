import type { HistoryEvent } from '@/lib/fit-history.ts';

function seriesKey(event: HistoryEvent) {
	const { status, throughput, gpu, workload, build, bareMetal, configuration } = event;
	if (
		event.supplemental ||
		!(status === 'current' || status === 'previous' || status === 'passed') ||
		!throughput?.length ||
		!gpu ||
		!workload ||
		!build ||
		bareMetal === undefined ||
		event.engine === 'Other engine' ||
		event.checkpoint === 'Unknown checkpoint' ||
		event.revision === 'Unpinned' ||
		(event.kind === 'experiment' && configuration === undefined)
	) {
		return;
	}

	// Versions and weight revisions are observations, not grouping dimensions. Never
	// turn a patch experiment or a different set of batch sizes into an upgrade.
	return JSON.stringify([
		event.checkpoint,
		event.engine,
		build.endsWith(' (patched)'),
		configuration,
		gpu,
		bareMetal,
		event.precision,
		event.context,
		workload,
		throughput.map(([count]) => count).sort((a, b) => a - b),
	]);
}

export function trendGroups(
	events: HistoryEvent[],
	{ includeSingles = false } = {}
): HistoryEvent[][] {
	const measures: { event: HistoryEvent; series: string; time: number }[] = [];
	for (const event of events) {
		const series = seriesKey(event);
		if (series) {
			measures.push({ event, series, time: Date.parse(event.measuredAt ?? event.at) });
		}
	}

	// For duplicate observations prefer the current catalog copy; identical
	// rates at different times are independent measurements.
	measures.sort(
		(a, b) =>
			b.time - a.time ||
			Number(b.event.status === 'current') - Number(a.event.status === 'current')
	);
	const groups: HistoryEvent[][] = [];
	for (const runs of Map.groupBy(measures, (point) => point.series).values()) {
		const group: HistoryEvent[] = [];
		for (const [i, { event, time }] of runs.entries()) {
			if (!i || time !== runs[i - 1].time) {
				group.push(event);
			}
		}
		if (includeSingles || group.length > 1) {
			groups.push(group.reverse());
		}
	}
	// Configuration numbers are assigned at first test, not latest retest.
	return groups.sort(
		(a, b) =>
			(a[0].configuration ?? Number.MAX_SAFE_INTEGER) -
			(b[0].configuration ?? Number.MAX_SAFE_INTEGER)
	);
}
