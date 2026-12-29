import type { FitAction, FitPlacement } from '@/lib/fit-analytics.ts';
import { FIT_GPU_COUNTS } from '@/lib/fit-analytics.ts';
import { investorCampaign } from '@/lib/investor-campaign.ts';
import { rentalCampaign, VISIT_PATTERN } from '@/lib/rental-campaign.ts';
import { SITE_ORIGINS } from '@/lib/site-counts.ts';

const ENDPOINT = '/api/attribution';
const CONSOLE = 'https://console.hotaisle.app';
const HANDOFF_WAIT_MS = 900;
const CONSOLE_LINKS = `a[target="_blank"]:is([href="${CONSOLE}"], [href="${CONSOLE}/"], #fit-rent-link)`;
export const RENTAL_OPTIONS = FIT_GPU_COUNTS.map((count) => ({
	count,
	href: `${CONSOLE}/?gpus=${count}`,
}));
const VISIT_KEY = 'hotaisle:rental-visit';
const INVESTOR_KEY = 'hotaisle:investor-campaign';

const preparing = new WeakMap<Window, Promise<string | undefined>>();
const wired = new WeakSet<HTMLAnchorElement>();

function forgetCampaign(site: Window) {
	site.localStorage.removeItem(VISIT_KEY);
	site.localStorage.removeItem(INVESTOR_KEY);
	site.sessionStorage.removeItem(VISIT_KEY);
}

export function canMeasure(site: Window) {
	try {
		if (optedOut(site)) {
			forgetCampaign(site);
			return false;
		}
		return true;
	} catch {
		return false;
	}
}

export function rentalVisit(site: Window): string | null {
	try {
		if (!canMeasure(site)) {
			return null;
		}
		const stored = site.localStorage.getItem(VISIT_KEY);
		const legacy = site.sessionStorage.getItem(VISIT_KEY);
		if (legacy) {
			site.sessionStorage.removeItem(VISIT_KEY);
		}
		if (stored !== null) {
			return VISIT_PATTERN.test(stored) ? stored : null;
		}
		if (legacy) {
			const [visit, expires] = legacy.split(':');
			if (
				visit &&
				VISIT_PATTERN.test(visit) &&
				Number.isSafeInteger(Number(expires)) &&
				Number(expires) > Date.now()
			) {
				site.localStorage.setItem(VISIT_KEY, visit);
				return visit;
			}
		}
	} catch {
		// Storage is optional.
	}
	return null;
}

export function inquiryCampaign(site: Window) {
	try {
		if (!canMeasure(site)) {
			return null;
		}
		const params = new URLSearchParams(site.location.search);
		if (params.has('utm_source')) {
			return rentalCampaign(params) ? investorCampaign(Object.fromEntries(params)) : null;
		}
		return investorCampaign(JSON.parse(site.localStorage.getItem(INVESTOR_KEY) ?? 'null'));
	} catch {
		return null;
	}
}

function optedOut(site: Window) {
	try {
		const nav = site.navigator as Navigator & { globalPrivacyControl?: boolean };
		return (
			nav.globalPrivacyControl === true ||
			nav.doNotTrack === '1' ||
			site.localStorage.getItem('hotaisle:analytics') === 'denied' ||
			site.navigator.webdriver
		);
	} catch {
		return true;
	}
}

async function post(site: Window, data: URLSearchParams) {
	return await site.fetch(ENDPOINT, {
		method: 'POST',
		credentials: 'omit',
		referrerPolicy: 'no-referrer',
		redirect: 'error',
		body: data,
		keepalive: true,
		priority: 'low',
	});
}

async function startRentalVisit(site: Window & typeof globalThis, params: URLSearchParams) {
	// A new tagged landing supersedes the previous campaign, even if its labels are rejected.
	forgetCampaign(site);
	const campaign = rentalCampaign(params);
	if (!(campaign && canMeasure(site))) {
		return;
	}
	const investor = investorCampaign(Object.fromEntries(params));
	if (investor) {
		site.localStorage.setItem(INVESTOR_KEY, JSON.stringify(investor));
	}
	// Only the latest landing may finish a handoff, including across tabs.
	const marker = `pending:${site.crypto.randomUUID()}`;
	site.localStorage.setItem(VISIT_KEY, marker);
	try {
		const response = await post(
			site,
			new URLSearchParams({
				kind: 'landing_view',
				utm_campaign: campaign.campaign,
				utm_source: campaign.source,
				utm_medium: campaign.medium,
				utm_content: campaign.creative,
				utm_term: campaign.term,
				// Presence is a signal only. Never forward an X identifier.
				...(campaign.medium === 'paid_social' &&
				(campaign.source === 'twitter' || campaign.source === 'x') &&
				params.get('twclid')?.trim()
					? { x_click: '1' }
					: {}),
			})
		);
		if (!response.ok) {
			return;
		}
		const visit = await response.text();
		if (
			VISIT_PATTERN.test(visit) &&
			canMeasure(site) &&
			site.localStorage.getItem(VISIT_KEY) === marker
		) {
			site.localStorage.setItem(VISIT_KEY, visit);
			site.dispatchEvent(new site.Event('hotaisle:attribution-ready'));
			return visit;
		}
	} finally {
		if (site.localStorage.getItem(VISIT_KEY) === marker) {
			site.localStorage.removeItem(VISIT_KEY);
		}
	}
}

// An untagged calculator visit is independent of campaign acquisition. Generate its
// random reference synchronously so even a first click through Quick Start can carry
// it across navigation. This reference conveys no permissions or billing information.
export async function recordFitAction(
	site: Window & typeof globalThis,
	placement: FitPlacement,
	action: FitAction,
	first = false
) {
	try {
		if (!(SITE_ORIGINS.includes(site.location.origin) && canMeasure(site))) {
			return;
		}
		const pending = preparing.get(site);
		const visit = pending ? await pending : rentalVisit(site);
		if (pending && (!visit || visit !== rentalVisit(site))) {
			return;
		}
		let reference = visit;
		if (!reference) {
			if (
				site.localStorage.getItem(VISIT_KEY) ||
				new URLSearchParams(site.location.search).has('utm_source')
			) {
				return;
			}
			reference = site.crypto.randomUUID().replaceAll('-', '');
			site.localStorage.setItem(VISIT_KEY, reference);
			site.dispatchEvent(new site.Event('hotaisle:attribution-ready'));
		}
		await post(
			site,
			new URLSearchParams({
				kind: 'model_fit',
				visit: reference,
				placement,
				action,
				...(first ? { start: '1' } : {}),
			})
		);
	} catch {
		// Storage, queue and network availability must never block the calculator.
	}
}

function consoleLink(doc: Document, destination: string, visit?: string) {
	const link = doc.createElement('a');
	link.rel = 'noopener noreferrer';
	link.href = visit ? `${destination}#ref=${visit}` : destination;
	return link;
}

// Reserve the requested tab during the gesture. Waiting to open it until after
// the network round trip would let popup blockers swallow the navigation.
async function pendingHandoff(
	site: Window,
	event: MouseEvent,
	destination: string,
	pending: Promise<string | undefined>
) {
	const tab = site.open('about:blank', '_blank');
	if (!tab) {
		return null; // Keep the original link's default action.
	}
	tab.opener = null;
	const doc = tab.document;
	const fallback = consoleLink(doc, destination);
	fallback.textContent = 'Open Hot Aisle Console';
	let followed = false;
	fallback.addEventListener('click', () => {
		followed = true;
	});
	doc.body.append(fallback);
	event.preventDefault();

	let timer: number | undefined;
	const timeout = new Promise<undefined>((resolve) => {
		timer = site.setTimeout(() => resolve(undefined), HANDOFF_WAIT_MS);
	});
	let visit: string | undefined;
	try {
		visit = await Promise.race([pending, timeout]);
	} catch {
		// The plain link must still work after an offline or rejected landing.
	} finally {
		site.clearTimeout(timer);
	}
	if (followed || tab.closed || tab.document !== doc) {
		return null;
	}
	if (!visit || rentalVisit(site) !== visit) {
		fallback.click();
		return null;
	}
	consoleLink(doc, destination, visit).click();
	return visit;
}

function attachRentalHandoff(doc: Document, site: Window) {
	let sentVisit: string | null = null;
	async function click(this: HTMLAnchorElement, event: MouseEvent) {
		const destination = this.href;
		const allowed =
			this.id === 'fit-rent-link'
				? RENTAL_OPTIONS.some(({ href }) => href === destination)
				: destination === `${CONSOLE}/`;
		if (
			!allowed ||
			this.closest('[hidden], [inert]') ||
			event.defaultPrevented ||
			!event.cancelable ||
			event.altKey ||
			event.shiftKey ||
			(event.type === 'auxclick' && event.button !== 1)
		) {
			return;
		}
		try {
			let visit = rentalVisit(site);
			const pending = preparing.get(site);
			if (visit) {
				// Keep the public link clean for copy-link and outbound analytics.
				const handoff = consoleLink(doc, destination, visit);
				handoff.target = '_blank';
				handoff.click();
				event.preventDefault();
			} else if (pending && canMeasure(site)) {
				visit = await pendingHandoff(site, event, destination, pending);
			}
			if (visit && sentVisit !== visit) {
				sentVisit = visit;
				await post(site, new URLSearchParams({ kind: 'console_click', visit }));
			}
		} catch {
			/* Attribution must never interrupt navigation. */
		}
	}
	for (const link of doc.querySelectorAll<HTMLAnchorElement>(CONSOLE_LINKS)) {
		if (wired.has(link)) {
			continue;
		}
		wired.add(link);
		link.addEventListener('click', click);
		link.addEventListener('auxclick', click);
	}
}

// Direct returns keep the last tagged visit. The public Console link always works without it.
export async function prepareRentalLinks(doc: Document) {
	const site = doc.defaultView;
	if (!(site && SITE_ORIGINS.includes(site.location.origin))) {
		return;
	}
	try {
		const params = new URLSearchParams(site.location.search);
		if (
			rentalVisit(site) ||
			params.has('utm_source') ||
			doc.querySelector('[data-fit-calculator]')
		) {
			attachRentalHandoff(doc, site);
		}
		if (params.has('utm_source')) {
			const pending = startRentalVisit(site, params);
			preparing.set(site, pending);
			try {
				await pending;
			} finally {
				if (preparing.get(site) === pending) {
					preparing.delete(site);
				}
			}
		}
	} catch {
		/* Privacy mode, denied storage and network failures keep the original link. */
	}
}
