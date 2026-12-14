import { rentalCampaign, VISIT_PATTERN } from '@/lib/rental-campaign.ts';

const ENDPOINT = '/api/attribution';
const CONSOLE = 'https://console.hotaisle.app';
const SITE_ORIGINS = ['https://hotaisle.xyz', 'https://www.hotaisle.xyz'];
const CONSOLE_LINKS = `a[target="_blank"]:is([href="${CONSOLE}"], [href="${CONSOLE}/"])`;
const VISIT_KEY = 'hotaisle:rental-visit';
const REF_LIFETIME = 2 * 60 * 60 * 1000;

export function rentalVisit(site: Window): string | null {
	try {
		const stored = site.sessionStorage.getItem(VISIT_KEY);
		if (!stored) {
			return null;
		}
		const [visit, expires] = stored.split(':', 2);
		if (visit && VISIT_PATTERN.test(visit) && Date.now() < Number(expires) && !optedOut(site)) {
			return visit;
		}
		site.sessionStorage.removeItem(VISIT_KEY);
		return null;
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
	site.sessionStorage.removeItem(VISIT_KEY);
	const campaign = rentalCampaign(params);
	if (!campaign || optedOut(site)) {
		return;
	}
	const expires = Date.now() + REF_LIFETIME;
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
	if (VISIT_PATTERN.test(visit) && !optedOut(site)) {
		site.sessionStorage.setItem(VISIT_KEY, `${visit}:${expires}`);
		site.dispatchEvent(new site.Event('hotaisle:attribution-ready'));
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

// Untagged navigation in the same tab keeps the visit; the public Console link always works without it.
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
