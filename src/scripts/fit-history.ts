import {
	distinctChunks,
	PERCENTILES,
	percentileText,
	recipeComparison,
	samplingNote,
	streamingMetrics,
	trendInfo,
	trendRates,
} from '@/lib/fit-chart-data.ts';
import type { ModelChoice } from '@/lib/fit-directory.ts';
import type {
	FitHistory,
	HistoryEvent,
	HistoryPercentiles,
	ReplaySample,
	StreamingMeasurement,
	StreamingPoint,
} from '@/lib/fit-history.ts';
import {
	BATCH_HEADER,
	BATCH_METHOD,
	batchLabel,
	ENERGY_HEADER,
	ENERGY_METHOD,
	historyDate,
	measurementDate,
	POWER_HEADER,
} from '@/lib/fit-history.ts';
import { groupBy, trendGroups, workloadKey } from '@/lib/fit-trends.ts';
import { showComparison } from '@/scripts/fit-comparison.ts';
import { element } from '@/scripts/fit-element.ts';
import { appendRevision } from '@/scripts/fit-revision.ts';
import { rememberDisclosure, replaceLink, setOption, sharedOption } from '@/scripts/fit-url.ts';
import { showValidation } from '@/scripts/fit-validation.ts';
import { setupTabs } from '@/scripts/tabs.ts';

const STATUS: Record<HistoryEvent['status'], string> = {
	current: 'Current recipe',
	previous: 'Earlier recipe',
	retired: 'Retired',
	passed: 'Passed',
	failed: 'Failed',
	skipped: 'Skipped',
	unavailable: 'Unavailable',
	untested: 'Untested',
};
const LOAD_TIMEOUT = 15_000;
const PAGE_SIZE = 8;
const FILTERS: [string, (event: HistoryEvent) => boolean][] = [
	[
		'Measurements',
		(event) => !!(event.throughput?.length || event.metrics?.length || event.validation),
	],
	[
		'Recipe changes',
		({ status }) => status === 'current' || status === 'previous' || status === 'retired',
	],
	['Experiments', (event) => event.kind === 'experiment'],
	[
		'Failures and skips',
		({ status }) => status === 'failed' || status === 'unavailable' || status === 'skipped',
	],
];
const CONTEXT = new Intl.NumberFormat('en-US');
const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const CLOCK = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' });
const RATE_HEADERS = [BATCH_HEADER, 'Output tokens/s'];
const ENERGY_HEADERS = [...RATE_HEADERS, POWER_HEADER, ENERGY_HEADER];
const STREAM_HEADERS = ['Metric', 'n', ...PERCENTILES];
const PR_PROJECTS = new Map([
	['vLLM', 'vllm-project/vllm'],
	['SGLang', 'sgl-project/sglang'],
	['AITER', 'ROCm/aiter'],
]);
const CONFIGURATION_PR = /\b(?<name>\w+) PR #(?<pr>\d+)|\bAITER [^()·]+ \(#(?<aiter>\d+)\)/gu;

function measurementTable(doc: Document, columns: string[], name: string) {
	const scroll = doc.createElement('div');
	scroll.className = 'benchmark-table';
	scroll.tabIndex = 0;
	scroll.setAttribute('role', 'region');
	scroll.setAttribute('aria-label', name);
	const table = doc.createElement('table');
	scroll.append(table);
	const headings = table.createTHead().insertRow();
	for (const label of columns) {
		const header = doc.createElement('th');
		header.scope = 'col';
		header.textContent = label;
		headings.append(header);
	}
	return { scroll, table, body: table.createTBody() };
}

function sampleRow(body: HTMLTableSectionElement, concurrency: number) {
	const row = body.insertRow();
	const header = body.ownerDocument.createElement('th');
	header.scope = 'row';
	header.textContent = String(concurrency);
	row.append(header);
	return row;
}

function replaySample(doc: Document, sample: ReplaySample, signal: AbortSignal) {
	const singleTurn = sample.task === 'agentic-coding';
	const label = singleTurn
		? 'Single-turn coding sample'
		: 'Random prompts · up to 8,192 input and 1,024 output tokens';
	const percentile = singleTurn ? 'p90' : 'Median';
	const columns = [
		'Requests',
		'Output tokens/s',
		'Output tokens/s/GPU',
		'Total tokens/s/GPU',
		`${percentile} first token (s)`,
		`${percentile} end to end (s)`,
		'Duration (s)',
	];
	const { scroll, table, body } = measurementTable(doc, columns, label);
	scroll.classList.add('mt-3');
	const caption = table.createCaption();
	caption.className = 'text-left pb-2 text-sm font-semibold';
	caption.textContent = label;
	for (const point of sample.points) {
		const row = sampleRow(body, point.concurrency);
		for (const value of [
			point.output,
			point.outputPerGpu,
			point.totalPerGpu,
			point.firstToken,
			point.endToEnd,
			point.duration,
		]) {
			row.insertCell().textContent = CONTEXT.format(value);
		}
	}
	const card = doc.createElement('div');
	const note = doc.createElement('p');
	note.className = 'text-muted-foreground mt-2 text-sm';
	note.textContent = singleTurn
		? 'One burst per request count after the chat checks. Each request replays one coding turn, not a full AgentX session. Timings can include first-use compilation. Total includes input and output tokens.'
		: 'One burst per concurrency level after warm-up. Total includes input and output tokens. These are local samples, not the published InferenceX results.';
	const counts = doc.createElement('details');
	counts.className = 'space-y-3';
	const summary = doc.createElement('summary');
	summary.textContent = 'Sample times and token counts';
	const tokens = measurementTable(
		doc,
		['Requests', 'Measured', 'Input tokens', 'Output tokens'],
		summary.textContent
	);
	for (const point of sample.points) {
		const row = sampleRow(tokens.body, point.concurrency);
		row.insertCell().append(timestamp(doc, point.at));
		row.insertCell().textContent = CONTEXT.format(point.inputTokens);
		row.insertCell().textContent = CONTEXT.format(point.outputTokens);
	}
	counts.append(summary, tokens.scroll);
	rememberDisclosure(counts, `samples-${Date.parse(sample.points[0].at).toString(36)}`, signal);
	card.append(scroll, note, counts);
	return card;
}

function throughputTable(
	doc: Document,
	rates: NonNullable<HistoryEvent['throughput']>,
	at: string,
	energy: HistoryEvent['energy']
) {
	const measured = measurementDate(at);
	const { scroll, table, body } = measurementTable(
		doc,
		energy ? ENERGY_HEADERS : RATE_HEADERS,
		`Throughput${energy ? ' and energy' : ''} measured ${measured}`
	);
	table.setAttribute('aria-describedby', 'fit-history-method');
	const caption = table.createCaption();
	caption.className = 'sr-only';
	caption.textContent = `Throughput measured ${measured}`;
	for (const [concurrency, rate] of rates) {
		const reading = energy?.[concurrency];
		const row = body.insertRow();
		const count = doc.createElement('th');
		count.scope = 'row';
		count.textContent = String(concurrency);
		row.append(count);
		row.insertCell().textContent = rate;
		if (energy) {
			row.insertCell().textContent = reading?.watts ?? '—';
			row.insertCell().textContent = reading?.joulesPerToken ?? '—';
		}
	}
	return scroll;
}

function timestamp(doc: Document, at: string) {
	const date = doc.createElement('time');
	date.className = 'text-muted-foreground text-sm font-normal whitespace-nowrap tabular-nums';
	date.dateTime = at;
	date.textContent = measurementDate(at);
	return date;
}

function percentileRow(body: HTMLTableSectionElement, label: string, values: HistoryPercentiles) {
	const row = body.insertRow();
	const name = body.ownerDocument.createElement('th');
	name.scope = 'row';
	name.textContent = label;
	row.append(name);
	const count = row.insertCell();
	count.dataset.label = 'n';
	count.textContent = CONTEXT.format(values.count);
	for (const key of PERCENTILES) {
		const cell = row.insertCell();
		cell.dataset.label = key;
		cell.textContent = percentileText(values[key]);
	}
}

function streamingTable(doc: Document, point: StreamingPoint, measured: string) {
	const panel = doc.createElement('div');
	panel.className = 'min-w-0 space-y-2';
	const batch = batchLabel(point.concurrency);
	const { scroll, table, body } = measurementTable(
		doc,
		STREAM_HEADERS,
		`Streaming: ${batch}, ${measured}`
	);
	table.className = 'benchmark-streaming';
	const caption = table.createCaption();
	caption.className = 'pb-1 text-left font-semibold';
	caption.textContent = batch;
	for (const [label, values] of streamingMetrics(point)) {
		percentileRow(body, label, values);
	}
	const note = doc.createElement('p');
	note.className = 'text-muted-foreground text-pretty';
	note.textContent = samplingNote(point);
	panel.append(scroll, note);
	return panel;
}

function streamingKey(doc: Document, { points, schedulerPollMs }: StreamingMeasurement) {
	const key = doc.createElement('p');
	key.className = 'text-muted-foreground text-pretty';
	if (points.some(({ ttftMs }) => ttftMs)) {
		key.append(
			'TTFT is time to the first token. TPOT averages time per output token after it. '
		);
	}
	if (points.some(({ firstTextMs }) => firstTextMs)) {
		key.append('First text measures the first visible output when token IDs are unavailable. ');
	}
	if (points.some(distinctChunks)) {
		key.append(
			'Chunk gaps can span multiple tokens. Token gaps require individually timed tokens. '
		);
	}
	if (points.some(({ scheduler }) => scheduler.running)) {
		key.append(
			`The sampler waits ${schedulerPollMs} ms between polls. Scheduler counts may cover only one replica. `
		);
		if (points.some(({ scheduler }) => scheduler.status === 'partial')) {
			key.append(
				'Partial means a poll failed or the sampler saw no running requests in at least one batch. '
			);
		}
		key.append('Active share = running / (running + queued). ');
		if (points.some(({ scheduler }) => scheduler.batchSlotUtilizationPct)) {
			key.append('Slot use = running / verified scheduler slots. ');
		}
		key.append('These are scheduler measurements, not GPU utilization.');
	}
	return key;
}

function streamingDetails(doc: Document, pass: StreamingMeasurement, signal: AbortSignal) {
	const { testedAt, points } = pass;
	const key = `stream-${Date.parse(testedAt).toString(36)}`;
	const details = doc.createElement('details');
	details.className = 'space-y-3';
	const summary = doc.createElement('summary');
	summary.textContent = 'Streaming latency and scheduler';
	details.append(summary);
	// Avoid constructing hundreds of hidden cells for every page of the timeline.
	details.addEventListener(
		'toggle',
		() => {
			const date = doc.createElement('p');
			date.className = 'text-muted-foreground';
			date.append('Measured ', timestamp(doc, testedAt));
			const method = doc.createElement('p');
			method.className = 'text-pretty';
			method.textContent =
				'Separate streaming pass with different prompts of the same length. Nearest-rank percentiles: p95 is the maximum below 20 samples and p99 below 100. The count (n) covers requests, gaps or scheduler samples with running or queued work.';
			const tables = doc.createElement('div');
			tables.className =
				'grid grid-cols-[repeat(auto-fit,minmax(min(100%,32rem),1fr))] items-start gap-6';
			const measured = measurementDate(testedAt);
			for (const point of points) {
				tables.append(streamingTable(doc, point, measured));
			}
			details.append(date, tables, method, streamingKey(doc, pass));
		},
		{ once: true }
	);
	rememberDisclosure(details, key, signal);
	return details;
}

function trendMeasurements(doc: Document, rates: NonNullable<HistoryEvent['throughput']>) {
	const metrics = doc.createElement('div');
	metrics.className = 'fit-run-metrics';
	const title = doc.createElement('span');
	title.textContent = 'Output tokens/s';
	metrics.append(title);
	for (const [count, rate] of rates) {
		const batch = doc.createElement('span');
		const value = doc.createElement('strong');
		value.textContent = rate;
		batch.append(`Batch ${count} `, value);
		metrics.append(batch);
	}
	return metrics;
}

function statusStyle(status: HistoryEvent['status'], tested: boolean) {
	if ((status === 'current' && tested) || status === 'passed') {
		return 'bg-accent text-accent-foreground';
	}
	if (status === 'failed' || status === 'unavailable') {
		return 'bg-hot-orange/10 text-hot-orange-contrast';
	}
	return 'bg-muted';
}

function runOrigin(event: HistoryEvent, grouped: boolean) {
	const labels: string[] = [];
	if (event.supplemental) {
		labels.push('Supplemental test');
	} else if (event.kind !== 'catalog') {
		labels.push(event.kind === 'experiment' ? 'Experiment' : 'Historical record');
	}
	if (!grouped && event.configuration !== undefined) {
		labels.push(`Configuration ${event.configuration}`);
	}
	if (!grouped && event.configurationLabel) {
		labels.push(event.configurationLabel);
	}
	return labels.join(' · ');
}

function labelStatus(title: HTMLElement, event: HistoryEvent, currentTested: boolean) {
	const tested = currentTested || !!event.measuredAt;
	title.className = `${statusStyle(event.status, tested)} px-2 py-1 font-semibold`;
	title.textContent = STATUS[event.status];
	if (event.status === 'current') {
		title.append(tested ? ' · Tested' : ' · Untested');
	}
}

function runHeader(
	doc: Document,
	event: HistoryEvent,
	currentTested: boolean,
	at: string,
	grouped: boolean
) {
	const header = doc.createElement('div');
	header.className = 'flex flex-wrap items-baseline gap-x-3 gap-y-1';
	const clock = timestamp(doc, at);
	clock.title = clock.textContent ?? '';
	const time = grouped ? clock.title : CLOCK.format(Date.parse(at));
	clock.textContent = event.measuredAt || event.throughput ? `Measured ${time}` : time;
	const title = doc.createElement(grouped ? 'h5' : 'h4');
	labelStatus(title, event, currentTested);
	header.append(clock, title);
	const label = runOrigin(event, grouped);
	if (label) {
		const origin = doc.createElement('span');
		origin.className = 'font-medium';
		appendConfiguration(origin, label);
		header.append(origin);
	}
	const config = grouped
		? [`Build ${event.build}`]
		: [event.engine, event.build, event.gpu, event.precision];
	if (event.context && !grouped) {
		config.push(`Max context: ${CONTEXT.format(event.context)} tokens`);
	}
	const build = doc.createElement('span');
	build.className = 'text-muted-foreground';
	build.textContent = config.filter(Boolean).join(' · ');
	header.append(build);
	return header;
}

function runNotes(
	row: HTMLElement,
	event: HistoryEvent,
	{
		revisionShown,
		grouped,
		summarized,
	}: {
		revisionShown: boolean;
		grouped: boolean;
		summarized?: boolean;
	}
) {
	const doc = row.ownerDocument;
	const line = (text: string, style = 'text-muted-foreground') => {
		const p = doc.createElement('p');
		p.className = `mt-1 text-pretty ${style}`;
		p.textContent = text;
		row.append(p);
		return p;
	};
	if (event.detail && !summarized) {
		line(event.detail, 'text-base');
	}
	if (event.measuredAt && event.at !== event.measuredAt) {
		line('Published ').append(timestamp(doc, event.at));
	}
	if (!(grouped || summarized) && event.workload && event.workload !== event.validation?.task) {
		line(event.workload);
	}
	if (event.validation) {
		const { task, facts } = event.validation;
		if (!event.throughput) {
			showValidation(row, event.validation);
		} else if (facts.length) {
			const checks = facts.map(([name, value]) => `${name}: ${value}`);
			line(`${task} · ${checks.join(' · ')}`, 'text-muted-foreground tabular-nums');
		} else if (task !== 'Chat') {
			line(`${task} check passed`);
		}
	}
	for (const metric of event.metrics ?? []) {
		line(metric, 'tabular-nums');
	}
	if (event.previousWeights) {
		const weights = line('Weights: ');
		appendRevision(weights, event.previousWeights, true);
		weights.append(' → ');
		appendRevision(weights, event, true);
	} else if (!revisionShown) {
		appendRevision(line(`${event.checkpoint} · `), event);
	}
}

interface TimelineOptions {
	currentTested: boolean;
	shared: boolean;
	signal: AbortSignal;
	summarized?: boolean;
}

function historyRow(
	doc: Document,
	event: HistoryEvent,
	options: TimelineOptions,
	day?: string,
	trend?: HistoryEvent['throughput']
) {
	const { currentTested, shared, signal, summarized } = options;
	const at = historyDate(event);
	const item = doc.createElement('li');
	if (day) {
		const heading = doc.createElement('h3');
		heading.className = 'pt-5 pb-3 text-base font-semibold';
		heading.textContent = day;
		item.append(heading);
	}
	const row = doc.createElement('div');
	row.className = 'fit-run';
	const header = runHeader(doc, event, currentTested, at, !!trend);
	if (trend && !event.previousWeights) {
		const revision = doc.createElement('span');
		revision.className = 'text-muted-foreground';
		revision.append(shared ? 'Revision ' : `${event.checkpoint} · `);
		appendRevision(revision, event, true);
		header.append(revision);
	}
	row.append(header);
	runNotes(row, event, { revisionShown: shared || !!trend, grouped: !!trend, summarized });
	const rates = trend ?? event.throughput;
	if (trend && !event.energy) {
		row.append(trendMeasurements(doc, trend));
	} else if (rates) {
		const table = throughputTable(doc, rates, at, event.energy);
		table.classList.add('mt-3');
		row.append(table);
	}
	if (event.sample) {
		row.append(replaySample(doc, event.sample, signal));
	}
	if (event.streaming) {
		row.append(streamingDetails(doc, event.streaming, signal));
	}
	item.append(row);
	return item;
}

function pullRequestLink(doc: Document, project: string, pr: number, label: string) {
	const link = doc.createElement('a');
	link.className = 'text-hot-orange-contrast whitespace-nowrap underline underline-offset-4';
	link.href = `https://github.com/${project}/pull/${pr}`;
	link.target = '_blank';
	link.rel = 'noopener';
	link.textContent = label;
	return link;
}

function appendConfiguration(target: HTMLElement, label: string) {
	if (!label.includes('#')) {
		target.append(label);
		return;
	}
	let offset = 0;
	for (const match of label.matchAll(CONFIGURATION_PR)) {
		const { name = 'AITER', pr, aiter } = match.groups ?? {};
		const project = PR_PROJECTS.get(name);
		if (!project) {
			continue;
		}
		target.append(
			label.slice(offset, match.index),
			pullRequestLink(target.ownerDocument, project, Number(pr ?? aiter), match[0])
		);
		offset = match.index + match[0].length;
	}
	if (offset < label.length) {
		target.append(label.slice(offset));
	}
}

function explainRecipe(
	target: HTMLElement,
	current: HistoryEvent | undefined,
	events: HistoryEvent[],
	choice?: ModelChoice
) {
	target.replaceChildren();
	if (!current) {
		return;
	}
	if (choice?.benchmarks?.testedLauncher && choice.testedVersion && current.build) {
		target.textContent = `To reproduce these results, copy the ${current.engine} ${choice.testedVersion} command from Overview. The current recipe uses ${current.build} and hasn’t been tested.`;
		return;
	}
	const experiment = events.find(({ latestExperiment }) => latestExperiment);
	if (!experiment) {
		return;
	}
	const doc = target.ownerDocument;
	const intro = doc.createElement('p');
	const title = doc.createElement('strong');
	title.textContent = 'Current recipe';
	if (current.configuration) {
		title.append(` (Configuration ${current.configuration})`);
	}
	intro.append(
		title,
		' is the command you can copy from Overview, not necessarily the latest passing test.'
	);
	target.append(intro);
	const change = doc.createElement('p');
	const name = experiment.configuration
		? `Configuration ${experiment.configuration}`
		: 'The experiment';
	const patch = experiment.indexPatch;
	if (patch) {
		change.append(
			`${name} replaced ${experiment.engine}’s ${patch.component} with the patch from `,
			pullRequestLink(doc, patch.project, patch.pr, `${experiment.engine} PR #${patch.pr}`),
			'. The published command uses the original.'
		);
	} else {
		change.textContent = `${name} passed, but its launch settings differ from the published command.`;
	}
	target.append(change);
	const comparison = recipeComparison(experiment, current);
	if (comparison) {
		const result = doc.createElement('p');
		result.textContent = comparison;
		target.append(result);
	}
}

function showConfigurations(
	details: HTMLDetailsElement,
	history: FitHistory | undefined,
	signal: AbortSignal
) {
	const list = details.querySelector('dl');
	if (!list) {
		return;
	}
	list.replaceChildren();
	const configurations = Object.entries(history?.configurations ?? {});
	details.hidden = !configurations.length;
	if (!history || details.hidden) {
		details.open = false;
		return;
	}
	const doc = details.ownerDocument;
	const add = (name: string, values: string[]) => {
		const row = doc.createElement('div');
		row.className = 'grid gap-x-4 gap-y-1 py-2 @sm:grid-cols-[9rem_1fr]';
		const term = doc.createElement('dt');
		term.className = 'font-semibold';
		term.textContent = name;
		const description = doc.createElement('dd');
		appendConfiguration(description, values.join(' · '));
		row.append(term, description);
		list.append(row);
	};
	const shared =
		configurations.length > 1
			? configurations[0][1].filter((value) =>
					configurations.every(([, settings]) => settings.includes(value))
				)
			: [];
	const runs = groupBy(history.events, (event) => event.configuration);
	for (const [number, settings] of configurations) {
		const group = runs.get(Number(number));
		const current = group?.find(({ status }) => status === 'current');
		const event = current ?? group?.[0];
		const values = [event?.configurationLabel ?? (current ? 'Current recipe' : 'Experiment')];
		if (event?.precision) {
			values.push(event.precision);
		}
		for (const setting of settings) {
			if (!shared.includes(setting)) {
				values.push(setting);
			}
		}
		add(`Config ${number}`, values);
	}
	if (shared.length) {
		add('Shared settings', shared);
	}
	rememberDisclosure(details, 'configurations', signal);
}

function trendHeader(doc: Document, timeline: ReturnType<typeof trendInfo>) {
	const header = doc.createElement('header');
	const row = doc.createElement('div');
	row.className = 'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1';
	const title = doc.createElement('h4');
	title.className = 'text-base font-semibold';
	appendConfiguration(title, timeline.configuration);
	const hardware = doc.createElement('span');
	hardware.className = 'font-medium';
	hardware.textContent = timeline.title;
	row.append(title, hardware);
	header.append(row);
	if (timeline.workload) {
		const workload = doc.createElement('p');
		workload.className = 'text-muted-foreground mt-1 text-sm text-pretty';
		workload.textContent = timeline.workload;
		header.append(workload);
	}
	return header;
}

function comparisonRun(
	doc: Document,
	event: HistoryEvent,
	options: TimelineOptions,
	settings: string
) {
	const item = doc.createElement('li');
	const point = doc.createElement('div');
	point.className = 'fit-plot-point';
	const name = doc.createElement('div');
	const title = doc.createElement('strong');
	if (event.status === 'current') {
		labelStatus(title, event, options.currentTested);
	} else {
		const origin = runOrigin(event, true);
		appendConfiguration(
			title,
			event.configurationLabel ?? [origin, STATUS[event.status]].filter(Boolean).join(' · ')
		);
	}
	name.append(title);
	if (event.configuration !== undefined) {
		const config = doc.createElement('span');
		config.className = 'text-muted-foreground';
		config.textContent = `Config ${event.configuration}`;
		name.append(config);
	}
	if (settings) {
		const tag = doc.createElement('span');
		tag.textContent = settings;
		name.append(tag);
	}
	const measured = timestamp(doc, historyDate(event));
	measured.prepend('Measured ');
	name.append(measured);
	point.append(name);
	item.append(point);
	runNotes(item, event, { revisionShown: options.shared, grouped: true });
	if (event.streaming) {
		item.append(streamingDetails(doc, event.streaming, options.signal));
	}
	return { item, point };
}

function showTrends(
	target: HTMLElement,
	groups: HistoryEvent[][],
	remaining: Set<HistoryEvent>,
	options: TimelineOptions
) {
	target.replaceChildren();
	const visible = groups.filter((group) => group.some((event) => remaining.has(event)));
	const workloads = groupBy(visible, ([event]) =>
		JSON.stringify([event.checkpoint, workloadKey(event)])
	);
	for (const matches of workloads.values()) {
		if (
			matches.length > 1 &&
			showComparison(target, matches, remaining, options.signal, (event, settings) =>
				comparisonRun(target.ownerDocument, event, options, settings)
			)
		) {
			continue;
		}
		for (const group of matches) {
			if (group.length > 1) {
				showTrend(target, group, remaining, options);
			}
		}
	}
}

function showTrend(
	target: HTMLElement,
	group: HistoryEvent[],
	remaining: Set<HistoryEvent>,
	options: TimelineOptions
) {
	const doc = target.ownerDocument;
	const timeline = trendInfo(group);
	const article = doc.createElement('article');
	article.className = 'fit-trend';
	const heading = trendHeader(doc, timeline);
	const note = doc.createElement('p');
	note.className = 'text-muted-foreground mt-1';
	note.textContent =
		'Percentages compare each batch with the previous run of the same configuration.';
	heading.append(note);
	const list = doc.createElement('ol');
	list.setAttribute('aria-label', `${timeline.configuration} runs, newest first`);
	for (let index = group.length - 1; index >= 0; index -= 1) {
		const event = group[index];
		if (remaining.delete(event)) {
			// The preceding measurement can be on another page.
			const rates = trendRates(event, group[index - 1]);
			list.append(historyRow(doc, event, options, undefined, rates));
		}
	}
	article.append(heading, list);
	target.append(article);
}

// Explain shared failures once, but keep each attempt's timestamp, build and revision.
function showFailures(target: HTMLElement, page: HistoryEvent[], remaining: Set<HistoryEvent>) {
	target.replaceChildren();
	const [first] = remaining;
	if (first?.status !== 'failed' || !first.gpu) {
		return false;
	}
	const measured = page.find((event) => !remaining.has(event))?.gpu;
	if (!measured || measured === first.gpu) {
		return false;
	}
	const distinctHardware = page.every((event) =>
		remaining.has(event)
			? event.status === 'failed' && event.gpu === first.gpu
			: event.gpu === measured
	);
	if (!distinctHardware) {
		return false;
	}
	const doc = target.ownerDocument;
	const heading = doc.createElement('h3');
	const attempts = remaining.size === 1 ? 'attempt' : 'attempts';
	heading.className = 'text-lg font-semibold';
	heading.textContent = `${remaining.size} failed ${attempts} on ${first.gpu}`;
	const note = doc.createElement('p');
	note.className = 'mt-1 text-base';
	const sameReason =
		remaining.size > 1 &&
		!!first.detail &&
		page.every(
			(event) =>
				!remaining.has(event) ||
				(event.detail === first.detail && workloadKey(event) === workloadKey(first))
		);
	if (sameReason) {
		if (first.workload) {
			note.append(`${first.workload}: `);
		}
		note.append(`${first.detail} `);
	}
	note.append(`The measurements above came from separate runs on ${measured}.`);
	target.append(heading, note);
	return sameReason;
}

function setupTimeline(doc: Document, site: Window) {
	const rows = element(doc, 'history-rows');
	const recipe = element(doc, 'history-recipe');
	const configurations = element<HTMLDetailsElement>(doc, 'history-configurations');
	const revision = element(doc, 'history-revision');
	const controls = element(doc, 'history-controls');
	const filter = element<HTMLSelectElement>(doc, 'history-filter');
	const previous = element<HTMLButtonElement>(doc, 'history-newer');
	const next = element<HTMLButtonElement>(doc, 'history-older');
	const range = element(doc, 'history-range');
	const method = element(doc, 'history-method');
	const trends = element(doc, 'history-trends');
	const performance = element(doc, 'history-performance');
	const failed = element(doc, 'history-failures');
	const notes = element<HTMLDetailsElement>(doc, 'history-notes');
	let historyController = new AbortController();
	let pageCharts = new AbortController();
	let events: HistoryEvent[] = [];
	let visible = events;
	let shared = false;
	let currentTested = false;
	let groups: HistoryEvent[][] = [];
	let pageStart = 0;
	const render = (start: number) => {
		pageCharts.abort();
		pageCharts = new AbortController();
		const end = Math.min(start + PAGE_SIZE, visible.length);
		pageStart = start;
		const page = visible.slice(start, end);
		const remaining = new Set(page);
		const options: TimelineOptions = { currentTested, shared, signal: pageCharts.signal };
		showTrends(trends, groups, remaining, options);
		performance.hidden = !trends.childElementCount;
		options.summarized = showFailures(failed, page, remaining);
		const entries = doc.createDocumentFragment();
		let previousDay: string | undefined;
		for (const event of remaining) {
			const day = DAY.format(Date.parse(historyDate(event)));
			entries.append(historyRow(doc, event, options, previousDay === day ? undefined : day));
			previousDay = day;
		}
		const rates = page.some((event) => event.throughput);
		notes.hidden = !rates;
		method.textContent = rates ? BATCH_METHOD : '';
		if (page.some((event) => event.energy)) {
			method.append(` ${ENERGY_METHOD}`);
		}
		rows.replaceChildren(entries);
		range.textContent = controls.hidden ? '' : `${start + 1}–${end} of ${visible.length}`;
		const singlePage = visible.length <= PAGE_SIZE;
		previous.hidden = singlePage;
		next.hidden = singlePage;
		previous.disabled = start === 0;
		next.disabled = end === visible.length;
	};
	const applyFilter = () => {
		const option = FILTERS.find(([label]) => label === filter.value);
		visible = option ? events.filter(option[1]) : events;
	};
	const restorePage = () => {
		const query = new URLSearchParams(site.location.search);
		const saved = sharedOption(query, 'historyFilter');
		if (saved && Array.from(filter.options).some(({ value }) => value === saved)) {
			filter.value = saved;
			applyFilter();
		}
		const page = Number(sharedOption(query, 'historyPage'));
		const start = (page - 1) * PAGE_SIZE;
		render(Number.isInteger(page) && start > 0 && start < visible.length ? start : 0);
	};
	const navigate = (start: number) => {
		render(start);
		const url = new URL(site.location.href);
		setOption(url.searchParams, 'historyPage', start > 0 && start / PAGE_SIZE + 1);
		setOption(url.searchParams, 'historyFilter', filter.selectedIndex > 0 && filter.value);
		replaceLink(site, url);
	};
	const turn = (offset: number, button: HTMLButtonElement, other: HTMLButtonElement) => {
		navigate(pageStart + offset);
		if (button.disabled) {
			other.focus();
		}
	};
	previous.addEventListener('click', () => turn(-PAGE_SIZE, previous, next));
	next.addEventListener('click', () => turn(PAGE_SIZE, next, previous));
	filter.addEventListener('change', () => {
		applyFilter();
		navigate(0);
	});
	return (history?: FitHistory, choice?: ModelChoice) => {
		events = history?.events ?? [];
		const current = events.find(({ status }) => status === 'current');
		const testedVersion = choice?.testedVersion;
		currentTested = !!testedVersion && (!current?.build || current.build === testedVersion);
		visible = events;
		historyController.abort();
		historyController = new AbortController();
		groups = trendGroups(events, { includeSingles: true });
		explainRecipe(recipe, current, events, choice);
		showConfigurations(configurations, history, historyController.signal);
		if (history) {
			rememberDisclosure(notes, 'notes', historyController.signal);
		} else {
			notes.open = false;
		}
		const [first] = events;
		shared =
			!!first &&
			events.every(
				(event) =>
					event.checkpoint === history?.checkpoint &&
					event.revision === first.revision &&
					event.modelScope === first.modelScope
			);
		revision.textContent = shared ? 'Revision: ' : '';
		if (shared) {
			appendRevision(revision, first);
		}
		controls.hidden = events.length <= PAGE_SIZE;
		filter.replaceChildren();
		if (!controls.hidden) {
			const add = (label: string) => {
				const option = doc.createElement('option');
				option.textContent = label;
				filter.append(option);
			};
			add('All entries');
			for (const [label, matches] of FILTERS) {
				if (events.some(matches) && !events.every(matches)) {
					add(label);
				}
			}
			filter.hidden = filter.length === 1;
		}
		if (events.length) {
			restorePage();
		} else {
			pageCharts.abort();
			trends.replaceChildren();
			performance.hidden = true;
			failed.replaceChildren();
			rows.replaceChildren();
			notes.hidden = true;
			method.textContent = '';
			range.textContent = '';
		}
	};
}

function showComparisons(container: HTMLElement, comparisons: FitHistory['comparisons']) {
	const doc = container.ownerDocument;
	container.replaceChildren();
	let target = container;
	if (comparisons.length > 1) {
		const details = doc.createElement('details');
		const summary = doc.createElement('summary');
		summary.textContent = 'Compare configurations';
		details.append(summary);
		container.append(details);
		rememberDisclosure(details, 'compare');
		target = details;
	}
	for (const comparison of comparisons) {
		const p = doc.createElement('p');
		p.className = 'mb-2 last:mb-4';
		if (typeof comparison === 'string') {
			p.textContent = comparison;
		} else {
			const { label, source, gpu, workload } = comparison;
			p.append(`${label}. Matched weights: ${source.checkpoint} at `);
			appendRevision(p, source, true);
			p.append(` on ${gpu ?? 'the same GPUs'}.`);
			if (workload) {
				p.append(` ${workload}.`);
			}
		}
		target.append(p);
	}
}

export function setupRecipeHistory(doc: Document, site: Window) {
	const tabs = element(doc, 'tabs');
	const overview = element(doc, 'output');
	const panel = element(doc, 'history');
	const overviewTab = element<HTMLButtonElement>(doc, 'overview-tab');
	const historyTab = element<HTMLButtonElement>(doc, 'history-tab');
	const selectTab = setupTabs([
		{ tab: overviewTab, panel: overview },
		{ tab: historyTab, panel },
	]);
	const model = element(doc, 'history-model');
	const comparisons = element(doc, 'history-comparisons');
	const status = element(doc, 'history-status');
	const retry = element(doc, 'history-retry');
	const timeline = setupTimeline(doc, site);
	let current: ModelChoice | undefined;
	let request: AbortController | undefined;
	const load = async () => {
		if (panel.hidden || !current || request) {
			return;
		}
		const { id, checkpoint } = current;
		const controller = new AbortController();
		request = controller;
		retry.hidden = true;
		status.textContent = 'Loading recipe history…';
		try {
			const response = await site.fetch(`/recipe-history/${encodeURIComponent(id)}.json`, {
				signal: AbortSignal.any([controller.signal, AbortSignal.timeout(LOAD_TIMEOUT)]),
			});
			if (!response.ok) {
				throw new Error('History unavailable');
			}
			const history: FitHistory = await response.json();
			if (request !== controller) {
				return;
			}
			if (history.selection !== id || history.checkpoint !== checkpoint) {
				throw new Error('Mismatched recipe history');
			}
			timeline(history, current);
			showComparisons(comparisons, history.comparisons);
			status.textContent = history.events.length ? '' : 'No changes or tests recorded yet.';
		} catch {
			if (request === controller) {
				request = undefined;
				status.textContent = 'Could not load this recipe’s history.';
				retry.hidden = false;
			}
		}
	};
	const activate = (showHistory?: boolean) => {
		const url = new URL(site.location.href);
		const selected = showHistory ?? sharedOption(url.searchParams, 'tab') === 'history';
		selectTab(selected ? historyTab : overviewTab);
		setOption(url.searchParams, 'tab', selected && 'history');
		replaceLink(site, url);
		if (!selected) {
			panel.removeAttribute('tabindex');
			return;
		}
		// Loading and empty histories may not have any focusable content.
		panel.tabIndex = 0;
		void load();
	};
	overviewTab.addEventListener('click', () => activate(false));
	historyTab.addEventListener('click', () => activate(true));
	retry.addEventListener('click', () => {
		historyTab.focus();
		void load();
	});
	return (choice?: ModelChoice) => {
		const next = choice && choice.value !== choice.checkpoint ? choice : undefined;
		if (current && current.id === next?.id) {
			return;
		}
		request?.abort();
		request = undefined;
		current = next;
		tabs.hidden = !current;
		model.textContent = current ? `${current.checkpoint} · ${current.detail}` : '';
		timeline();
		comparisons.replaceChildren();
		retry.hidden = true;
		status.textContent = '';
		if (!current) {
			activate(false);
			overview.removeAttribute('role');
			overview.removeAttribute('aria-labelledby');
			return;
		}
		overview.setAttribute('role', 'tabpanel');
		overview.setAttribute('aria-labelledby', overviewTab.id);
		activate();
	};
}
