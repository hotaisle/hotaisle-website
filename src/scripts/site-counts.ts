import type { FitCounter, FitPlacement } from '@/lib/fit-analytics.ts';
import type { SiteCounter } from '@/lib/site-counts.ts';
import { METRICS_PATH, SITE_ORIGINS } from '@/lib/site-counts.ts';

// The same aggregate signal for every privacy setting. This function has no
// storage, attribution or campaign access, and cannot send arbitrary data.
export async function recordCounts(
	site: Window,
	placement: FitPlacement | 'site',
	metrics: (FitCounter | SiteCounter)[]
) {
	try {
		if (
			!(metrics.length && SITE_ORIGINS.includes(site.location.origin)) ||
			site.navigator.webdriver
		) {
			return;
		}
		const body = new URLSearchParams({ placement });
		for (const metric of metrics) {
			body.append('metric', metric);
		}
		await site.fetch(METRICS_PATH, {
			method: 'POST',
			credentials: 'omit',
			referrerPolicy: 'no-referrer',
			redirect: 'error',
			body,
			keepalive: true,
			priority: 'low',
		});
	} catch {
		// Lost counts must never interfere with calculation or navigation.
	}
}

export function observeOnce(
	picker: Element | null,
	site: Window & typeof globalThis,
	onView: () => void
) {
	if (!picker || typeof site.IntersectionObserver !== 'function' || site.navigator.webdriver) {
		return;
	}
	const doc = picker.ownerDocument;
	const threshold = 0.5;
	let visible = false;
	let measured = false;
	const check = () => {
		if (visible && !doc.hidden && !measured) {
			measured = true;
			observer.disconnect();
			doc.removeEventListener('visibilitychange', check);
			onView();
		}
	};
	const observer = new site.IntersectionObserver(
		(entries) => {
			const entry = entries.at(-1);
			visible = !!entry?.isIntersecting && entry.intersectionRatio >= threshold;
			check();
		},
		{ threshold }
	);
	observer.observe(picker);
	doc.addEventListener('visibilitychange', check);
}

// All flags are discarded on navigation. Nothing in this module reads storage,
// the visitor's campaign, the content of a form or a customer identifier.
const recorded = new WeakMap<Window, Set<SiteCounter>>();
const initialized = new WeakSet<Document>();
function countPage(site: Window, ...keys: SiteCounter[]) {
	let seen = recorded.get(site);
	if (!seen) {
		seen = new Set();
		recorded.set(site, seen);
	}
	const metrics: SiteCounter[] = [];
	for (const key of keys) {
		if (!seen.has(key)) {
			seen.add(key);
			metrics.push(key);
		}
	}
	void recordCounts(site, 'site', metrics);
}

export function countCapacity(site: Window, status: 'reserved' | 'deleted', opened = false) {
	if (!opened && site.document.hidden) {
		return;
	}
	const visible = status === 'deleted' ? 'capacity_view' : 'provision_view';
	if (opened) {
		countPage(site, visible, status === 'deleted' ? 'capacity_open' : 'provision_open');
	} else {
		countPage(site, visible);
	}
}

function countOnActivation(doc: Document, selector: string, onActivate: () => void) {
	for (const link of doc.querySelectorAll(selector)) {
		link.addEventListener('click', onActivate, true);
		link.addEventListener(
			'auxclick',
			(event) => {
				if ('button' in event && event.button === 1) {
					onActivate();
				}
			},
			true
		);
	}
}
function formCounts(doc: Document, site: Window & typeof globalThis) {
	const form = doc.querySelector<HTMLFormElement>('form[data-inquiry]');
	if (!form) {
		return;
	}
	const investor = form.dataset.inquiry === 'investor';
	const view = investor ? 'investor_form' : 'contact_view';
	form.addEventListener('focusin', () => countPage(site, view));
	form.addEventListener(
		'submit',
		() => {
			if (
				!(
					form.querySelector('fieldset')?.disabled ||
					form.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled
				) &&
				form.checkValidity()
			) {
				countPage(site, view, investor ? 'investor_submit' : 'contact_submit');
			}
		},
		true
	);
	try {
		observeOnce(form.querySelector('#inquiry-name'), site, () => countPage(site, view));
	} catch {
		// Focus and submit still count if observation is unavailable.
	}
}

export function initializeSiteCounts(doc: Document) {
	const site = doc.defaultView;
	if (
		!site ||
		initialized.has(doc) ||
		site.navigator.webdriver ||
		!SITE_ORIGINS.includes(site.location.origin)
	) {
		return;
	}
	initialized.add(doc);
	formCounts(doc, site);
	const stack = doc.querySelector('#ha-machine-status-signal');
	if (stack) {
		doc.addEventListener('visibilitychange', () => {
			if (doc.hidden) {
				return;
			}
			for (const signal of stack.querySelectorAll<HTMLElement>(
				'.is-active:not(.is-exiting)[data-status]'
			)) {
				const { status } = signal.dataset;
				if (status === 'reserved' || status === 'deleted') {
					countCapacity(site, status);
				}
			}
		});
	}
	const path = site.location.pathname.endsWith('/')
		? site.location.pathname.slice(0, -1)
		: site.location.pathname;
	let view: SiteCounter;
	switch (path) {
		case '/pricing':
			view = 'pricing_view';
			countOnActivation(doc, 'main a[href="/quick-start"]', () =>
				countPage(site, 'pricing_view', 'pricing_quick_start')
			);
			countOnActivation(doc, 'main a[href="/will-it-fit"]', () =>
				countPage(site, 'pricing_view', 'pricing_fit')
			);
			break;
		case '/quick-start':
			view = 'quick_start_view';
			countOnActivation(doc, 'a[data-console-cta]', () =>
				countPage(site, 'quick_start_view', 'quick_start_console')
			);
			break;
		case '/investors':
			view = 'investor_view';
			countOnActivation(doc, '[data-investor-cta="hero"]', () =>
				countPage(site, 'investor_view', 'investor_cta')
			);
			countOnActivation(doc, '[data-investor-email]', () =>
				countPage(site, 'investor_view', 'investor_email')
			);
			break;
		default:
			return;
	}
	const show = () => {
		if (!doc.hidden) {
			doc.removeEventListener('visibilitychange', show);
			countPage(site, view);
		}
	};
	doc.addEventListener('visibilitychange', show);
	show();
}
