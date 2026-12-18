import { investorCampaign } from '@/lib/investor-campaign.ts';
import { rentalCampaign, VISIT_PATTERN } from '@/lib/rental-campaign.ts';

const ENDPOINT = '/api/attribution';
const CONSOLE = 'https://console.hotaisle.app';
const SITE_ORIGINS = ['https://hotaisle.xyz', 'https://www.hotaisle.xyz'];
const CONSOLE_LINKS = `a[target="_blank"]:is([href="${CONSOLE}"], [href="${CONSOLE}/"])`;
const VISIT_KEY = 'hotaisle:rental-visit';
const INVESTOR_KEY = 'hotaisle:investor-campaign';

function forgetCampaign(site: Window) {
	site.localStorage.removeItem(VISIT_KEY);
	site.localStorage.removeItem(INVESTOR_KEY);
	site.sessionStorage.removeItem(VISIT_KEY);
}

function canMeasure(site: Window) {
	if (optedOut(site)) {
		forgetCampaign(site);
		return false;
	}
	return true;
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
		}
	} finally {
		if (site.localStorage.getItem(VISIT_KEY) === marker) {
			site.localStorage.removeItem(VISIT_KEY);
		}
	}
}

function attachRentalHandoff(doc: Document, site: Window) {
	let sentVisit: string | null = null;
	const click = async (event: MouseEvent) => {
		if (
			event.defaultPrevented ||
			!event.cancelable ||
			event.altKey ||
			event.shiftKey ||
			(event.type === 'auxclick' && event.button !== 1)
		) {
			return;
		}
		const visit = rentalVisit(site);
		if (!visit) {
			return;
		}
		try {
			// Leave the visible link clean for copy-link, accessibility and outbound analytics.
			const handoff = doc.createElement('a');
			handoff.href = `${CONSOLE}/#ref=${visit}`;
			handoff.target = '_blank';
			handoff.rel = 'noopener noreferrer';
			handoff.click();
			event.preventDefault();
			if (sentVisit !== visit) {
				sentVisit = visit;
				await post(site, new URLSearchParams({ kind: 'console_click', visit }));
			}
		} catch {
			/* Attribution must never interrupt navigation. */
		}
	};
	for (const link of doc.querySelectorAll<HTMLAnchorElement>(CONSOLE_LINKS)) {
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
		if (params.has('utm_source')) {
			await startRentalVisit(site, params);
		}
		if (rentalVisit(site)) {
			attachRentalHandoff(doc, site);
		}
	} catch {
		/* Privacy mode, denied storage and network failures keep the original link. */
	}
}
