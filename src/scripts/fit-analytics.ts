import type { FitAction, FitCounter, FitEvent, FitSelection } from '@/lib/fit-analytics.ts';
import { FIT_GPU_COUNTS } from '@/lib/fit-analytics.ts';
import type { FitEstimate, FitSettings } from '@/lib/model-fit.ts';
import { canMeasure, RENTAL_OPTIONS, recordFitAction } from '@/scripts/rental-attribution.ts';
import { trackSiteEvent } from '@/scripts/site-analytics.ts';
import { observeOnce, recordCounts, recordRecipe } from '@/scripts/site-counts.ts';

const copies = [
	'#fit-command-copy',
	'#fit-serve-copy',
	'#fit-tested-serve-copy',
	'#fit-router-copy',
];
type Lookup = Extract<FitEvent, { name: 'model_fit_lookup' }>;

function lookupAction(type: Lookup['lookup_type'], status: Lookup['lookup_status']) {
	if (status === 'invalid') {
		return 'invalid_lookup';
	}
	if (status !== 'started') {
		return;
	}
	return type === 'recipe' ? 'recipe_lookup' : 'lookup';
}

function lookupCounter({ lookup_status: status, lookup_type: type }: Lookup): FitCounter {
	if (status === 'invalid' || type === 'unknown') {
		return 'invalid';
	}
	const source = type === 'hugging_face' ? 'model' : 'recipe';
	return `${source}_${status}`;
}

// Page flags live only for this calculator instance. An interaction proves
// visibility even if the observer is missing or the picker is offscreen.
function pageCounters() {
	const seen = new Set<FitCounter>();
	return (event: FitEvent | 'rent_view', selectedEngine = false) => {
		const metrics: FitCounter[] = [];
		const once = (key: FitCounter) => {
			if (!seen.has(key)) {
				seen.add(key);
				metrics.push(key);
			}
		};
		if (event === 'rent_view') {
			once(event);
			return metrics;
		}
		once('view');
		if (event.name !== 'model_fit_view') {
			once('start');
		}
		switch (event.name) {
			case 'model_fit_result':
				once('calculated');
				metrics.push(event.engine);
				if (selectedEngine) {
					metrics.push(`choose_${event.engine}`);
				}
				if (event.fit_result === 'no_fit') {
					metrics.push('no_fit');
				}
				break;
			case 'model_fit_lookup':
				metrics.push(lookupCounter(event));
				break;
			case 'model_fit_rent_click':
				once('handoff');
				once('console');
				once('rent_view');
				once('rent_click');
				once(`rent_${event.result_type}`);
				break;
			case 'model_fit_console_click':
			case 'model_fit_quick_start_click':
				once('handoff');
				once(event.name === 'model_fit_console_click' ? 'console' : 'quick_start');
				break;
			case 'model_fit_launch_copy':
				once('launch_copy');
				break;
			case 'model_fit_cloud_copy':
				once('cloud_copy');
				break;
			case 'model_fit_cloud_download':
				once('cloud_download');
				break;
			default:
				break;
		}
		return metrics;
	};
}

export function initializeFitAnalytics(calculator: HTMLElement, site: Window & typeof globalThis) {
	const placement = calculator.dataset.fitPlacement === 'standalone' ? 'standalone' : 'homepage';
	// GA records individual interactions. The private funnel needs each milestone
	// only once per page, even if a visitor compares many configurations.
	const sent = new Set<FitAction>();
	const counters = pageCounters();
	let activeRecipe: string | undefined;
	const track = (event: FitEvent, action?: FitAction, selectedEngine = false) => {
		// Only the unlinked, fixed-label counts can run without attribution consent.
		void recordCounts(site, placement, counters(event, selectedEngine));
		if (action === 'rent_recipe') {
			recordRecipe(site, placement, activeRecipe, 'rent_click');
		} else if (
			action === 'launch_copy' ||
			action === 'cloud_copy' ||
			action === 'cloud_download' ||
			action === 'console'
		) {
			recordRecipe(site, placement, activeRecipe, action);
		}
		if (!canMeasure(site)) {
			return;
		}
		const first = !sent.size;
		if (action && first) {
			trackSiteEvent(site, { name: 'model_fit_start', placement });
		}
		trackSiteEvent(site, event);
		if (action && !sent.has(action)) {
			sent.add(action);
			void recordFitAction(site, placement, action, first);
		}
	};

	const rent = calculator.querySelector<HTMLAnchorElement>('#fit-rent-link');
	try {
		observeOnce(calculator.querySelector('#fit-model'), site, () =>
			track({ name: 'model_fit_view', placement })
		);
		observeOnce(rent, site, () => {
			void recordCounts(site, placement, counters('rent_view'));
		});
	} catch {
		// Privacy extensions can disable observation independently of the calculator.
	}
	if (rent) {
		const activated = (event: MouseEvent) => {
			if (
				event.defaultPrevented ||
				(event.type === 'auxclick' && event.button !== 1) ||
				rent.closest('[hidden], [inert]')
			) {
				return;
			}
			const option = RENTAL_OPTIONS.find(({ href }) => href === rent.href);
			const { resultType } = rent.dataset;
			if (option && (resultType === 'estimate' || resultType === 'recipe')) {
				track(
					{
						name: 'model_fit_rent_click',
						placement,
						result_type: resultType,
						gpu_count: option.count,
					},
					`rent_${resultType}`
				);
			}
		};
		rent.addEventListener('click', activated, true);
		rent.addEventListener('auxclick', activated, true);
	}
	for (const selector of copies) {
		calculator
			.querySelector(selector)
			?.addEventListener('hotaisle:command-copied', () =>
				track({ name: 'model_fit_launch_copy', placement }, 'launch_copy')
			);
	}
	calculator
		.querySelector('#fit-cloud-copy')
		?.addEventListener('hotaisle:command-copied', () =>
			track({ name: 'model_fit_cloud_copy', placement }, 'cloud_copy')
		);
	for (const [id, name, action] of [
		['fit-quick-start', 'model_fit_quick_start_click', 'quick_start'],
		['fit-console', 'model_fit_console_click', 'console'],
		['fit-cloud-download', 'model_fit_cloud_download', 'cloud_download'],
	] as const) {
		const link = calculator.querySelector<HTMLAnchorElement>(`#${id}`);
		if (!link) {
			continue;
		}
		const activated = (event: MouseEvent) => {
			if (event.defaultPrevented || !link.hasAttribute('href') || link.closest('[hidden]')) {
				return;
			}
			if (event.type === 'click' || event.button === 1) {
				track({ name, placement }, action);
			}
		};
		// Observe the original activation before the existing Console handoff.
		link.addEventListener('click', activated, true);
		link.addEventListener('auxclick', activated, true);
	}

	return {
		search(id?: string) {
			recordRecipe(site, placement, id, 'search');
		},
		recipe(id?: string, failed = false) {
			activeRecipe = failed ? undefined : id;
			recordRecipe(site, placement, id, failed ? 'failed' : 'loaded');
		},
		select(selection: FitSelection) {
			track(
				{ name: 'model_fit_select', placement, selection_type: selection },
				selection === 'hugging_face' ? undefined : selection
			);
		},
		lookup(type: Lookup['lookup_type'], status: Lookup['lookup_status']) {
			track(
				{ name: 'model_fit_lookup', placement, lookup_type: type, lookup_status: status },
				lookupAction(type, status)
			);
		},
		result(fit: FitEstimate, engine: FitSettings['engine'], selectedEngine = false) {
			// The raw layout count on a failed estimate is the largest machine tried.
			const gpus = FIT_GPU_COUNTS.find((n) => Number(n) === fit.title.gpus);
			track(
				{
					name: 'model_fit_result',
					placement,
					engine,
					fit_result: gpus ? 'fits' : 'no_fit',
					gpu_count: gpus ?? 'none',
				},
				gpus ? `fit_${gpus}` : 'no_fit',
				selectedEngine
			);
		},
	};
}
