const GA4_STREAM = 'G-WK50QJ22FB';
const CAMPAIGN_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
const UNAVAILABLE_MESSAGE =
	'We couldn’t confirm your inquiry. Try again later or email hello@hotaisle.ai.';
type EventName = 'investor_cta_click' | 'investor_email_click' | 'investor_inquiry_submit';
type SiteWindow = Window &
	Pick<typeof globalThis, 'FormData'> & {
		dataLayer?: unknown[];
		gtag?: (command: 'event', name: EventName, metadata: Record<string, string>) => void;
	};

function track(site: SiteWindow, name: EventName, placement: string) {
	// Use the existing tag and its consent settings. Keep all form values out of Analytics.
	const params = { send_to: GA4_STREAM, placement };
	try {
		if (site.gtag) {
			site.gtag('event', name, params);
			return;
		}
		if (!site.dataLayer) {
			return;
		}
		function queueCommand(..._command: unknown[]) {
			// biome-ignore lint/complexity/noArguments: Google Tag Manager reads the Arguments object for gtag commands.
			site.dataLayer?.push(arguments);
		}
		queueCommand('event', name, params);
	} catch {
		// A disabled analytics tag must never interrupt a contact request.
	}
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
	if (!(site && form && status && button) || form.dataset.ready) {
		return;
	}
	doc.querySelector('[data-investor-cta="hero"]')?.addEventListener('click', () =>
		track(site, 'investor_cta_click', 'hero')
	);
	doc.querySelector('[data-investor-email]')?.addEventListener('click', () =>
		track(site, 'investor_email_click', 'inquiry')
	);
	form.addEventListener('submit', async (event) => {
		event.preventDefault();
		if (button.disabled || !form.reportValidity()) {
			return;
		}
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
			track(site, 'investor_inquiry_submit', 'inquiry');
		} else {
			button.disabled = false;
			status.textContent = errorMessage;
		}
		status.focus();
	});
	form.dataset.ready = 'true';
	form.hidden = false;
}
