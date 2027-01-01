import type { ChartView } from '@/lib/fit-chart-data.ts';
import { mountBenchmark } from '@/scripts/benchmark-chart.ts';

// Leave the actual table in place unless the interactive host mounted successfully.
export function showChart(target: HTMLElement, views: ChartView[], signal: AbortSignal) {
	const site = target.ownerDocument.defaultView;
	if (!(views.length && site?.IntersectionObserver) || signal.aborted) {
		return;
	}
	const observer = new site.IntersectionObserver(
		([entry]) => {
			if (!entry.isIntersecting || signal.aborted) {
				return;
			}
			observer.disconnect();
			try {
				mountBenchmark(target, views, signal);
			} catch (error) {
				console.error('Unable to render benchmark chart.', error);
			}
		},
		{ rootMargin: '300px' }
	);
	observer.observe(target);
	signal.addEventListener('abort', () => observer.disconnect(), { once: true });
}
