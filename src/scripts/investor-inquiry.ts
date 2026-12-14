import { trackSiteEvent } from '@/scripts/site-analytics.ts';

const CAMPAIGN_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
const UNAVAILABLE_MESSAGE =
	'We couldn’t confirm your inquiry. Try again later or email hello@hotaisle.ai.';
type SiteWindow = Window & Pick<typeof globalThis, 'FormData'>;
type IntentChoices = Record<'lead' | 'introduction', HTMLInputElement>;

function initializeInquiryLinks(doc: Document, site: Window, intent: IntentChoices) {
	const selectIntent = (hash: string) => {
		if (hash === '#investor-introduction') {
			intent.introduction.checked = true;
		} else if (hash === '#investor-inquiry') {
			intent.lead.checked = true;
		}
	};
	selectIntent(site.location.hash);
	site.addEventListener('hashchange', () => selectIntent(site.location.hash));
	for (const link of doc.querySelectorAll<HTMLAnchorElement>('[data-investor-cta="hero"]')) {
		link.addEventListener('click', () => {
			// The current fragment may already match, in which case hashchange won't fire.
			selectIntent(link.hash);
			trackSiteEvent(site, {
				name: 'investor_cta_click',
				placement: 'hero',
				investor_intent: readIntent(intent),
			});
		});
	}
	doc.querySelector('[data-investor-email]')?.addEventListener('click', () =>
		trackSiteEvent(site, {
			name: 'investor_email_click',
			placement: 'inquiry',
			investor_intent: readIntent(intent),
		})
	);
}

function readIntent(intent: IntentChoices) {
	return intent.introduction.checked ? 'introduction' : 'lead';
}

async function sendInquiry(site: SiteWindow, form: HTMLFormElement): Promise<string | null> {
	const data = new site.FormData(form);
	const params = new URLSearchParams(site.location.search);
	const campaign = Object.fromEntries(CAMPAIGN_KEYS.map((key) => [key, params.get(key)]));
	const response = await site.fetch(form.action, {
		body: JSON.stringify({ ...Object.fromEntries(data.entries()), campaign }),
		headers: { 'Content-Type': 'application/json' },
		method: 'POST',
		mode: 'same-origin',
		redirect: 'error',
		referrerPolicy: 'origin',
		signal: AbortSignal.timeout(20_000),
	});
	if (!response.ok) {
		console.warn('Investor inquiry request failed.', {
			status: response.status,
			ray: response.headers.get('cf-ray'),
		});
		switch (response.status) {
			case 400:
				return 'Check your details and try again.';
			case 429:
				return 'Too many attempts. Please wait before trying again, or email hello@hotaisle.ai.';
			default:
				return UNAVAILABLE_MESSAGE;
		}
	}
	const result: unknown = await response.json();
	if (
		typeof result === 'object' &&
		result !== null &&
		'accepted' in result &&
		result.accepted === true
	) {
		return null;
	}
	console.warn('Investor inquiry response did not confirm delivery.');
	return UNAVAILABLE_MESSAGE;
}

export function initializeInvestorInquiry(doc: Document) {
	const site = doc.defaultView;
	const form = doc.querySelector<HTMLFormElement>('#investor-contact');
	const status = doc.querySelector<HTMLElement>('#inquiry-status');
	const button = form?.querySelector<HTMLButtonElement>('button[type="submit"]');
	const lead = form?.querySelector<HTMLInputElement>('#inquiry-lead');
	const introduction = form?.querySelector<HTMLInputElement>('#inquiry-introduction');
	if (!(site && form && status && button && lead && introduction) || form.dataset.ready) {
		return;
	}
	const intent = { lead, introduction };
	initializeInquiryLinks(doc, site, intent);
	form.addEventListener('submit', async (event) => {
		event.preventDefault();
		if (button.disabled || !form.reportValidity()) {
			return;
		}
		const submittedIntent = readIntent(intent);
		button.disabled = true;
		status.textContent = 'Sending your inquiry…';
		const errorMessage = await sendInquiry(site, form).catch((error: unknown) => {
			console.warn('Investor inquiry response unavailable.', {
				error: error instanceof Error ? error.name : undefined,
			});
			return UNAVAILABLE_MESSAGE;
		});
		if (errorMessage === null) {
			form.hidden = true;
			form.reset();
			status.textContent = 'Thank you. Your inquiry has been sent to Hot Aisle.';
			trackSiteEvent(site, {
				name: 'investor_inquiry_submit',
				placement: 'inquiry',
				investor_intent: submittedIntent,
			});
		} else {
			button.disabled = false;
			status.textContent = errorMessage;
		}
		status.focus();
	});
	form.dataset.ready = 'true';
	form.hidden = false;
}
