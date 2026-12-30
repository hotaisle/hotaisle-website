import type { InvestorIntent } from '@/lib/inquiry.ts';
import { isFeedbackPlacement, isInvestorIntent } from '@/lib/inquiry.ts';
import { inquiryCampaign } from '@/scripts/rental-attribution.ts';
import { trackSiteEvent } from '@/scripts/site-analytics.ts';

const UNAVAILABLE_MESSAGE =
	'We couldn’t confirm your inquiry. Try again later or email hello@hotaisle.ai.';
type IntentChoices = Record<InvestorIntent, HTMLInputElement>;

function initializeInquiryLinks(
	doc: Document,
	site: Window,
	fields: HTMLFieldSetElement,
	intent: IntentChoices
) {
	const selectIntent = (hash: string) => {
		let choice: keyof IntentChoices;
		if (hash === '#investor-introduction') {
			choice = 'introduction';
		} else if (hash === '#investor-inquiry') {
			choice = 'lead';
		} else {
			return readIntent(intent);
		}
		if (!fields.disabled) {
			intent[choice].checked = true;
		}
		return choice;
	};
	selectIntent(site.location.hash);
	site.addEventListener('hashchange', () => selectIntent(site.location.hash));
	for (const link of doc.querySelectorAll<HTMLAnchorElement>('[data-investor-cta="hero"]')) {
		link.addEventListener('click', () => {
			// The current fragment may already match, in which case hashchange won't fire.
			const choice = selectIntent(link.hash);
			trackSiteEvent(site, {
				name: 'investor_cta_click',
				placement: 'hero',
				investor_intent: choice,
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
	if (intent.investment.checked) {
		return 'investment';
	}
	return intent.introduction.checked ? 'introduction' : 'lead';
}

async function sendInquiry(
	site: Window,
	action: string,
	data: Record<string, unknown>
): Promise<string | null> {
	const response = await site.fetch(action, {
		body: JSON.stringify(data),
		headers: { 'Content-Type': 'application/json' },
		method: 'POST',
		mode: 'same-origin',
		redirect: 'error',
		referrerPolicy: 'origin',
		signal: AbortSignal.timeout(20_000),
	});
	if (!response.ok) {
		console.warn('Inquiry request failed.', {
			status: response.status,
			ray: response.headers.get('cf-ray'),
		});
		switch (response.status) {
			case 400:
				return 'Check your details and try again.';
			case 422:
				return 'We couldn’t verify that your email domain accepts mail. Check your email address or try again later.';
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
	console.warn('Inquiry response did not confirm delivery.');
	return UNAVAILABLE_MESSAGE;
}

export function initializeInquiryForm(doc: Document) {
	const site = doc.defaultView;
	const form = doc.querySelector<HTMLFormElement>('form[data-inquiry]');
	const fields = form?.querySelector('fieldset');
	const status = form?.querySelector<HTMLElement>('#inquiry-status');
	const button = form?.querySelector<HTMLButtonElement>('button[type="submit"]');
	if (!(site && form && fields && status && button) || form.dataset.ready) {
		return;
	}
	const investor = form.dataset.inquiry === 'investor';
	const { contactPlacement } = form.dataset;
	const placement =
		contactPlacement === 'quick_start' || isFeedbackPlacement(contactPlacement)
			? contactPlacement
			: 'contact';
	const noun = investor ? 'inquiry' : 'message';
	if (investor) {
		const lead = fields.querySelector<HTMLInputElement>('#inquiry-lead');
		const introduction = fields.querySelector<HTMLInputElement>('#inquiry-introduction');
		const investment = fields.querySelector<HTMLInputElement>('#inquiry-investment');
		if (!(lead && introduction && investment)) {
			return;
		}
		initializeInquiryLinks(doc, site, fields, { lead, introduction, investment });
	} else {
		button.addEventListener('click', () =>
			trackSiteEvent(site, { name: 'contact_submit_click', placement })
		);
	}
	form.addEventListener('submit', async (event) => {
		event.preventDefault();
		if (button.disabled || !form.reportValidity()) {
			return;
		}
		const data: Record<string, unknown> = Object.fromEntries(new site.FormData(form));
		if (investor) {
			data.campaign = inquiryCampaign(site);
		}
		fields.disabled = true;
		button.disabled = true;
		status.textContent = `Sending your ${noun}…`;
		let errorMessage: string | null;
		try {
			errorMessage = await sendInquiry(site, form.action, data);
		} catch (error) {
			console.warn('Inquiry response unavailable.', {
				error: error instanceof Error ? error.name : undefined,
			});
			errorMessage = UNAVAILABLE_MESSAGE;
		}
		if (errorMessage) {
			fields.disabled = false;
			button.disabled = false;
			status.textContent = errorMessage;
		} else {
			status.textContent = `Thank you. Your ${noun} has been sent to Hot Aisle.`;
			if (!investor) {
				trackSiteEvent(site, { name: 'contact_inquiry_submit', placement });
			} else if (isInvestorIntent(data.intent)) {
				trackSiteEvent(site, {
					name: 'investor_inquiry_submit',
					placement: 'inquiry',
					investor_intent: data.intent,
				});
			}
		}
		status.focus({ preventScroll: true });
		status.scrollIntoView({ block: 'nearest' });
	});
	form.dataset.ready = 'true';
	form.hidden = false;
}
