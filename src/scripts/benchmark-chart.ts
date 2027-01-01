import { barY, defineChart, group } from '@tanstack/charts';
import { mountChart } from '@tanstack/charts/dom';
import { scaleBand } from '@tanstack/charts/scales/band';
import { scaleLinear } from '@tanstack/charts/scales/linear';
import type { ChartColumn, ChartView } from '@/lib/fit-chart-data.ts';
import { rememberDisclosure } from '@/scripts/fit-url.ts';
import '@/styles/benchmark-chart.css';

const COLORS = ['var(--hot-orange-contrast)', 'var(--accent-foreground)', 'var(--foreground)'];
const COMPACT = new Intl.NumberFormat('en-US', {
	notation: 'compact',
	maximumSignificantDigits: 3,
});
const TICK_LABELS = { fontSize: 12, opacity: 1, thin: true };
const INSPECT = 'Hover, tap or use the arrow keys to inspect values.';

function points(view: ChartView) {
	return view.columns.flatMap((column) =>
		column.values.map((value, index) => ({
			column,
			series: view.series[index],
			value: value?.value ?? null,
			color: COLORS[index % COLORS.length],
		}))
	);
}

type Point = ReturnType<typeof points>[number];

function chartDefinition(view: ChartView) {
	const data = points(view);
	const max = data.reduce((high, { value }) => Math.max(high, value ?? 0), 0);
	const y = {
		scale: scaleLinear()
			.domain([0, max || 1])
			.nice(4),
		grid: { stroke: 'var(--border)', strokeOpacity: 0.7 },
		axis: {
			line: false,
			tickLabels: TICK_LABELS,
			ticks: {
				count: 4,
				size: 0,
				padding: 8,
				format: COMPACT.format,
			},
		},
	};
	const x = scaleBand<string>()
		.domain(view.columns.map((column) => column.x))
		.padding(0.28);
	return defineChart({
		marks: [
			barY(data, {
				x: ({ column }) => column.x,
				y: 'value',
				z: 'series',
				fill: ({ color }) => color,
				layout: group({ padding: 0.08 }),
				maxThickness: 72,
				radius: { end: 3 },
			}),
		],
		focus: 'group-x',
		scales: {
			x: { scale: x, axis: { tickLabels: TICK_LABELS, ticks: { size: 0, padding: 8 } } },
			y,
		},
	});
}

function controls(doc: Document, views: ChartView[]) {
	const header = doc.createElement('div');
	header.className = 'benchmark-heading';
	const metric = doc.createElement('select');
	metric.setAttribute('aria-label', 'Chart metric');
	if (views.length > 1) {
		for (const view of views) {
			const option = doc.createElement('option');
			option.textContent = view.label;
			metric.append(option);
		}
		header.append(metric);
	} else {
		const label = doc.createElement('strong');
		label.textContent = views[0].label;
		header.append(label);
	}
	return { header, metric };
}

function readout(panel: HTMLElement, view: ChartView) {
	const doc = panel.ownerDocument;
	const title = doc.createElement('strong');
	const note = doc.createElement('span');
	note.className = 'benchmark-note';
	panel.replaceChildren(title);
	const cells = view.series.map((label, index) => {
		const cell = doc.createElement('span');
		cell.className = 'benchmark-reading';
		cell.style.setProperty('--series', COLORS[index % COLORS.length]);
		const value = doc.createElement('strong');
		cell.append(`${label}: `, value);
		panel.append(cell);
		return value;
	});
	panel.append(note);
	let current: ChartColumn | undefined;
	return (column: ChartColumn) => {
		if (column === current) {
			return;
		}
		current = column;
		title.textContent = column.title;
		note.textContent = column.note ?? '';
		for (const [index, cell] of cells.entries()) {
			cell.textContent = column.values[index]?.text ?? '—';
		}
	};
}

function plot(surface: HTMLElement, panel: HTMLElement, view: ChartView) {
	const show = readout(panel, view);
	const initial = view.columns.findLast(({ values }) => values.some(Boolean));
	if (initial) {
		show(initial);
	}
	const inspect = (point: { datum: Point } | null) => {
		if (point) {
			show(point.datum.column);
		}
	};
	return mountChart(surface, {
		definition: chartDefinition(view),
		ariaLabel: `${view.label} by ${view.axis}`,
		ariaDescription: INSPECT,
		height: 225,
		onFocusChange: inspect,
		onSelect: inspect,
	});
}

export function mountBenchmark(target: HTMLElement, views: ChartView[], signal: AbortSignal) {
	const doc = target.ownerDocument;
	const chart = doc.createElement('figure');
	chart.className = 'benchmark-chart';
	const { header, metric } = controls(doc, views);
	const surface = doc.createElement('div');
	surface.className = 'benchmark-surface';
	const axis = doc.createElement('span');
	axis.className = 'benchmark-axis';
	axis.textContent = views[0].axis;
	const panel = doc.createElement('div');
	panel.className = 'benchmark-detail';
	panel.setAttribute('role', 'status');
	const footer = doc.createElement('figcaption');
	footer.className = 'benchmark-footer';
	footer.append(panel);
	chart.append(header, surface, axis, footer);
	const fallback = target.firstElementChild;
	target.prepend(chart);
	let host: ReturnType<typeof plot>;
	try {
		host = plot(surface, panel, views[0]);
	} catch (error) {
		chart.remove();
		throw error;
	}
	if (fallback) {
		const exact = doc.createElement('details');
		exact.className = 'benchmark-values';
		const summary = doc.createElement('summary');
		summary.textContent = 'Chart table data';
		exact.append(summary, fallback);
		footer.append(exact);
		rememberDisclosure(exact, target.dataset.valuesKey ?? 'values', signal);
	}
	const restore = () => {
		if (fallback) {
			chart.replaceWith(fallback);
		} else {
			chart.remove();
		}
	};
	const destroy = () => {
		host.destroy();
		restore();
	};
	const redraw = () => {
		const view = views[Math.max(0, metric.selectedIndex)];
		host.destroy();
		try {
			host = plot(surface, panel, view);
		} catch (error) {
			signal.removeEventListener('abort', destroy);
			restore();
			throw error;
		}
	};
	metric.addEventListener('change', redraw);
	signal.addEventListener('abort', destroy, { once: true });
}
