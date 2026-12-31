/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { InferenceFeedback } from '@/components/InferenceFeedback.tsx';
import ContactPage from '@/components/pages/ContactPage.tsx';
import InvestorsPage from '@/components/pages/InvestorsPage.tsx';
import QuickStartPage from '@/components/pages/QuickStartPage.tsx';
import { initializeInquiryForm } from '@/scripts/inquiry-form.ts';
import { prepareRentalLinks } from '@/scripts/rental-attribution.ts';
import { webMcpTools } from '@/scripts/webmcp-tools.ts';
import type { InquiryBindings, InquiryMessage } from '@/worker/inquiry.ts';
import { handleInquiry } from '@/worker/inquiry.ts';
import { mailResolver } from '@/worker/mail-route-fixture.ts';

const INQUIRY_PAGES = {
	'/contact': ContactPage,
	'/investors': InvestorsPage,
	'/quick-start': QuickStartPage,
	'/will-it-fit': () => createElement(InferenceFeedback, { placement: 'will_it_fit' }),
	'/private-inference': () => createElement(InferenceFeedback, { placement: 'recipes' }),
} as const;
const ORIGIN = 'https://hotaisle.xyz';
const DEV_ORIGIN = 'https://localhost:4174';
const ACTION = `${ORIGIN}/api/investor-inquiry`;
const CONTACT_ACTION = `${ORIGIN}/api/contact-inquiry`;
const DEV_ACTION = `${DEV_ORIGIN}/api/investor-inquiry`;
const EMAIL = 'ada@hotaisle.ai';
const UNROUTABLE = 'reply-only@mailbox.hotaisle-verify.invalid';
const DETAILS = { name: 'Ada Example', email: EMAIL, intent: 'lead' };
const UTM =
	'utm_source=twitter&utm_medium=paid_social&utm_campaign=lead_investor&utm_term=infra_followers&utm_content=week02_group_chat';
function request(
	data: unknown,
	{ origin = ORIGIN, contentType = 'application/json', url = ACTION } = {}
) {
	return new Request(url, {
		body: JSON.stringify(data),
		headers: { Origin: origin, 'Content-Type': contentType, 'CF-Connecting-IP': '192.0.2.1' },
		method: 'POST',
	});
}
function inbox(success = true) {
	const mail: InquiryMessage[] = [];
	const env: InquiryBindings = {
		INQUIRY_DNS: mailResolver(),
		INQUIRY_EMAIL: {
			send: (message) => {
				mail.push(message);
				return Promise.resolve({ messageId: 'test-id' });
			},
		},
		INQUIRY_RATE_LIMIT: { limit: () => Promise.resolve({ success }) },
	};
	return { mail, env };
}

describe('Website reply addresses', () => {
	test.each([CONTACT_ACTION, ACTION])('rejects an unverified mail route at %s', async (url) => {
		const { env, mail } = inbox();
		const body = { ...DETAILS, topic: 'support', message: 'Help' };
		env.INQUIRY_DNS = mailResolver({
			'hotaisle.ai MX': [{ type: 15, data: '0 .' }],
			'hotaisle.ai A': [{ type: 1, data: '1.1.1.1' }],
		});
		const response = await handleInquiry(request(body, { url }), env);
		expect(response.status).toBe(422);
		expect(await response.json()).toEqual({ accepted: false });
		expect(mail).toEqual([]);
	});
});

describe('Investor email endpoint', () => {
	test('keeps delivery addresses fixed and directs replies to the submitted email', async () => {
		const { env, mail } = inbox();
		const email = 'ada+round@hotaisle.ai';
		const result = await handleInquiry(
			request({
				...DETAILS,
				email,
				replyTo: 'other@example.org',
				to: 'other@example.org',
				subject: 'invalid',
				from: EMAIL,
				campaign: {
					utm_campaign: 'lead_investor',
					utm_source: 'twitter',
					utm_medium: 'paid_social',
					utm_content: EMAIL,
				},
			}),
			env
		);
		expect(await result.json()).toEqual({ accepted: true });
		expect(result.headers.get('cache-control')).toBe('no-store');
		expect(mail).toHaveLength(1);
		expect(mail[0].to).toBe('hello@hotaisle.ai');
		expect(mail[0].from).toBe('support@hotaisle.app');
		expect(mail[0].replyTo).toBe(email);
		expect(mail[0].subject).toContain('leading the round');
		expect(mail[0].text).not.toContain('Campaign');
	});
	test('allows the local form only with the local binding and matching origin', async () => {
		const { env, mail } = inbox();
		const local = { origin: DEV_ORIGIN, url: DEV_ACTION };
		expect((await handleInquiry(request(DETAILS, local), env)).status).toBe(403);
		env.INQUIRY_DEV_ORIGIN = DEV_ORIGIN;
		expect((await handleInquiry(request(DETAILS, { url: DEV_ACTION }), env)).status).toBe(403);
		expect(await (await handleInquiry(request(DETAILS, local), env)).json()).toEqual({
			accepted: true,
		});
		expect(mail).toHaveLength(1);
	});
	test.each([
		{ email: 'a@invalid' },
		{ email: 'ada@grokbot.com' },
		{ email: 'ada@reply.GrokBot.COM' },
		{ name: ' ' },
		{ email: 'a@example.org\nb@example.org' },
		{ email: 'ada@example.org\r\nBcc:other@example.org' },
		{ email: 'ada,other@example.org' },
		{ intent: 'other' },
		{ firm: 'x\ny' },
		{ fax: 'spam' },
		{ note: 'a'.repeat(1201) },
		{ extra: 'z'.repeat(13_000) },
	])('rejects invalid content without sending mail %#', async (bad) => {
		const { env, mail } = inbox();
		expect((await handleInquiry(request({ ...DETAILS, ...bad }), env)).status).toBe(400);
		expect(mail).toHaveLength(0);
	});
	test('rejects cross-origin requests, wrong formats, missing bindings, excessive traffic and provider failure', async () => {
		const { env, mail } = inbox(false);
		expect((await handleInquiry(new Request(ACTION), env)).status).toBe(405);
		expect(
			(await handleInquiry(request(DETAILS, { origin: 'https://example.org' }), env)).status
		).toBe(403);
		expect(
			(await handleInquiry(request(DETAILS, { contentType: 'text/plain' }), env)).status
		).toBe(415);
		expect((await handleInquiry(request(DETAILS))).status).toBe(503);
		expect((await handleInquiry(request(DETAILS), env)).status).toBe(429);
		expect(mail).toHaveLength(0);
		const failed = inbox();
		failed.env.INQUIRY_EMAIL = { send: () => Promise.reject(new Error('test failure')) };
		expect((await handleInquiry(request(DETAILS), failed.env)).status).toBe(503);
	});
});

function createFixture(hash = '', path: keyof typeof INQUIRY_PAGES = '/investors') {
	const contact = path !== '/investors';
	const window = new Window({ url: `${ORIGIN}${path}?${UTM}&unrelated=ignored${hash}` });
	const { document } = window;
	Object.defineProperty(window.navigator, 'webdriver', { value: false });
	const { env, mail } = inbox();
	const dataLayer: Record<string, unknown>[] = [];
	let requests = 0;
	Object.assign(window, {
		dataLayer,
		fetch: (url: string, init: RequestInit) => {
			if (url === '/api/attribution') {
				return Promise.resolve(new Response('a'.repeat(32)));
			}
			requests += 1;
			expect(url).toBe(contact ? CONTACT_ACTION : ACTION);
			expect(init.method).toBe('POST');
			const body = JSON.parse(String(init.body));
			return handleInquiry(request(body, { url }), env);
		},
	});
	document.body.innerHTML = renderToStaticMarkup(createElement(INQUIRY_PAGES[path]));
	const doc = document as unknown as Document;
	// Stop navigation and mail clients while still testing the real click handlers.
	for (const link of doc.querySelectorAll('a')) {
		link.addEventListener('click', (event) => event.preventDefault());
	}
	initializeInquiryForm(doc);
	initializeInquiryForm(doc);
	const form = doc.querySelector<HTMLFormElement>('form[data-inquiry]');
	if (!form) {
		throw new Error('Missing form');
	}
	for (const [key, value] of Object.entries({
		name: DETAILS.name,
		email: EMAIL,
		...(contact
			? { message: 'Private text', company: 'Test company' }
			: { note: 'Private text', firm: 'Test firm' }),
	})) {
		const control = form.querySelector<HTMLInputElement>(`[name="${key}"]`);
		if (control) {
			control.value = value;
		}
	}
	const submit = () =>
		form.dispatchEvent(
			new window.Event('submit', { cancelable: true, bubbles: true }) as unknown as Event
		);
	const settled = () =>
		new Promise<void>((resolve) => {
			const observer = new window.MutationObserver(() => {
				if (document.querySelector('#inquiry-status')?.textContent?.startsWith('Sending')) {
					return;
				}
				observer.disconnect();
				resolve();
			});
			const status = document.querySelector('#inquiry-status');
			if (status) {
				observer.observe(status, { childList: true });
			}
		});
	return {
		doc,
		form,
		env,
		mail,
		dataLayer,
		submit,
		settled,
		requests: () => requests,
		close: () => window.happyDOM.close(),
	};
}

function fillTool(doc: Document) {
	const tool = webMcpTools(doc).find(({ name }) => name === 'hotaisle_fill_inquiry');
	if (!tool) {
		throw new Error('Missing inquiry tool');
	}
	return tool;
}

describe('Reply address correction', () => {
	test.each(Object.keys(INQUIRY_PAGES) as (keyof typeof INQUIRY_PAGES)[])(
		'keeps the draft on %s and only sends after the address is corrected',
		async (path) => {
			const f = createFixture('', path);
			try {
				const email = f.form.querySelector<HTMLInputElement>('#inquiry-email');
				if (!email) {
					throw new Error('Missing email input');
				}
				email.value = UNROUTABLE;
				const rejected = f.settled();
				f.submit();
				await rejected;
				expect(f.mail).toEqual([]);
				expect(f.dataLayer).toEqual([]);
				expect(f.doc.activeElement?.textContent).toContain('Check your email address');
				expect(f.form.querySelector('textarea')?.value).toBe('Private text');
				expect(email.value).toBe(UNROUTABLE);
				expect(f.form.querySelector('fieldset')?.disabled).toBe(false);
				expect(f.form.querySelector('button')?.disabled).toBe(false);

				email.value = EMAIL;
				const corrected = f.settled();
				f.submit();
				await corrected;
				expect(f.mail.map(({ replyTo }) => replyTo)).toEqual([EMAIL]);
				expect(f.mail[0].text).toContain('Private text');
				expect(f.dataLayer.map((command) => command[1])).toEqual([
					path === '/investors' ? 'investor_inquiry_submit' : 'contact_inquiry_submit',
				]);
			} finally {
				await f.close();
			}
		}
	);
});

describe('WebMCP inquiry drafts', () => {
	for (const [page, topic, subject] of [
		['/contact', 'partnerships', 'Partnerships'],
		['/quick-start', 'support', 'Customer support'],
		['/investors', 'investment', 'Interest in investing'],
		['/private-inference', 'recipes', 'Private inference demo feedback'],
		['/will-it-fit', 'will_it_fit', 'Will it fit? Feedback'],
	] as const) {
		test(`fills ${page} without sending and submits only the user’s edits`, async () => {
			const f = createFixture('', page);
			try {
				f.form.reset();
				const message = 'What about <b>this</b>?';
				const feedback = page === '/private-inference' || page === '/will-it-fit';
				const organization = 'Example Co';
				const result = await fillTool(f.doc).execute({
					topic,
					name: 'Sam',
					email: EMAIL,
					message,
					...(feedback ? {} : { organization }),
				});
				expect(result).toMatchObject({ filled: true, sent: false });
				expect(f.requests()).toBe(0);
				expect(JSON.stringify(result)).not.toContain(EMAIL);
				const draft = f.form.querySelector('textarea');
				if (!draft) {
					throw new Error('Missing message');
				}
				expect(draft.value).toBe(message);
				const edited = 'Edited after review';
				draft.value = edited;
				const done = f.settled();
				f.submit();
				await done;
				expect(f.mail).toHaveLength(1);
				expect(f.mail[0].subject).toContain(subject);
				expect(f.mail[0].replyTo).toBe(EMAIL);
				expect(f.mail[0].text).toContain('Sam');
				expect(f.mail[0].text).toContain(edited);
				expect(f.mail[0].text).not.toContain(message);
				if (!feedback) {
					expect(f.mail[0].text).toContain(organization);
				}
			} finally {
				await f.close();
			}
		});
	}

	test('leaves personal details to the user and never overwrites a draft or accepts approval', async () => {
		const f = createFixture('', '/contact');
		try {
			f.form.reset();
			const fill = fillTool(f.doc);
			const draft = { topic: 'partnerships', message: 'Can we partner?' };
			expect((await fill.execute(draft, { signal: AbortSignal.abort() })).error).toBeString();
			const invalid = [
				{ confirmed: true },
				{ fax: 'spam' },
				{ topic: 'investment' },
				{ email: 'invalid' },
				{ message: 'a'.repeat(1201) },
			];
			const rejected = await Promise.all(
				invalid.map((bad) => fill.execute({ ...draft, ...bad }))
			);
			for (const result of rejected) {
				expect(result.error).toBeString();
			}
			expect(f.form.querySelector('textarea')?.value).toBe('');
			expect((await fill.execute(draft)).sent).toBe(false);
			expect(
				(await fill.execute({ topic: 'support', name: 'Jane', message: 'Replace it' }))
					.error
			).toBeString();
			expect(f.form.querySelector<HTMLInputElement>('#inquiry-name')?.value).toBe('');
			expect(f.form.querySelector<HTMLInputElement>('#inquiry-partnerships')?.checked).toBe(
				true
			);
			expect(f.form.querySelector('textarea')?.value).toBe(draft.message);
			expect(f.requests()).toBe(0);
		} finally {
			await f.close();
		}
	});
});

describe('Contact form', () => {
	test.each([
		['compute', 'Compute and deployment'],
		['support', 'Customer support'],
		['partnerships', 'Partnerships'],
		['other', 'Other'],
	])('sends one %s message and counts only a contact lead', async (topic, subject) => {
		const f = createFixture('', '/contact');
		try {
			f.form.querySelector<HTMLInputElement>(`input[value="${topic}"]`)?.click();
			const done = f.settled();
			expect(f.submit()).toBe(false);
			expect(f.submit()).toBe(false);
			await done;
			expect(f.requests()).toBe(1);
			expect(f.mail).toHaveLength(1);
			expect(f.mail[0].subject).toBe(`Hot Aisle | ${subject}`);
			expect(f.mail[0].replyTo).toBe(EMAIL);
			expect(f.mail[0].text).toContain(EMAIL);
			expect(f.mail[0].text).toContain('Test company');
			expect(f.mail[0].text).toContain('Private text');
			expect(f.mail[0].text).not.toContain('Campaign');
			expect(f.dataLayer.map((command) => Object.values(command))).toEqual([
				[
					'event',
					'contact_inquiry_submit',
					{ send_to: 'G-WK50QJ22FB', placement: 'contact' },
				],
			]);
			expect(f.doc.activeElement?.textContent).toContain('Your message has been sent');
			expect(f.form.hidden).toBe(false);
			expect(f.form.querySelector('fieldset')?.disabled).toBe(true);
		} finally {
			await f.close();
		}
	});

	test.each([
		{ message: undefined },
		{ message: '  \n' },
		{ message: 'a'.repeat(1201) },
		{ company: 'one\ntwo' },
		{ email: 'ada@GrokBot.COM' },
		{ email: 'ada@reply.grokbot.com' },
		{ topic: 'lead' },
		{ topic: 'constructor' },
		{ fax: 'spam' },
	])('rejects invalid contact details even with an investor intent %#', async (bad) => {
		const { env, mail } = inbox();
		const body = { ...DETAILS, topic: 'support', message: 'Help', ...bad };
		const response = await handleInquiry(request(body, { url: CONTACT_ACTION }), env);
		expect(response.status).toBe(400);
		expect(mail).toHaveLength(0);
	});

	test.each([
		['/contact', 'contact'],
		['/quick-start', 'quick_start'],
		['/will-it-fit', 'will_it_fit'],
		['/private-inference', 'recipes'],
	] as const)('tracks two clicks and one lead on %s after retry', async (path, placement) => {
		const f = createFixture('', path);
		try {
			const button = f.form.querySelector<HTMLButtonElement>('button[type="submit"]');
			if (!button) {
				throw new Error('Missing submit button');
			}
			const params = { send_to: 'G-WK50QJ22FB', placement };
			const click = ['event', 'contact_submit_click', params];
			const events = () => f.dataLayer.map((command) => Object.values(command));
			const binding = f.env.INQUIRY_EMAIL;
			f.env.INQUIRY_EMAIL = { send: () => Promise.reject(new Error('test failure')) };
			const failed = f.settled();
			button.click();
			await failed;
			expect(events()).toEqual([click]);
			expect(f.doc.activeElement?.textContent).toContain('Try again later');
			expect(f.form.querySelector('textarea')?.value).toBe('Private text');
			expect(f.form.querySelector('fieldset')?.disabled).toBe(false);
			f.env.INQUIRY_EMAIL = binding;
			const retried = f.settled();
			button.click();
			button.click();
			await retried;
			expect(f.mail).toHaveLength(1);
			expect(f.mail[0].to).toBe('hello@hotaisle.ai');
			expect(f.mail[0].replyTo).toBe(EMAIL);
			if (path === '/will-it-fit') {
				expect(f.mail[0].subject).toContain('Will it fit?');
			} else if (path === '/private-inference') {
				expect(f.mail[0].subject).toContain('Private inference demo');
			}
			expect(f.mail[0].text).toContain('Private text');
			expect(events()).toEqual([click, click, ['event', 'contact_inquiry_submit', params]]);
		} finally {
			await f.close();
		}
	});
});

describe('Investor contact measurement', () => {
	test.each(['return', 'opt-out', 'new-source'] as const)(
		'keeps only eligible tags for a later inquiry (%s)',
		async (scenario) => {
			const f = createFixture();
			try {
				const site = f.doc.defaultView;
				if (!site) {
					throw new Error('Missing window');
				}
				await prepareRentalLinks(f.doc);
				const saved = site.localStorage.getItem('hotaisle:investor-campaign');
				expect(JSON.parse(saved ?? 'null')).toEqual(
					Object.fromEntries(new URLSearchParams(UTM))
				);
				site.sessionStorage.clear();
				site.history.replaceState(
					null,
					'',
					scenario === 'new-source' ? '/investors?utm_source=other' : '/investors'
				);
				if (scenario === 'opt-out') {
					site.localStorage.setItem('hotaisle:analytics', 'denied');
				}
				await prepareRentalLinks(f.doc);
				const done = f.settled();
				f.submit();
				await done;
				expect(f.mail).toHaveLength(1);
				expect(f.mail[0].text.includes('week02_group_chat / infra_followers')).toBe(
					scenario === 'return'
				);
				expect(f.mail[0].text).not.toContain('a'.repeat(32));
				expect(f.mail[0].text).not.toContain('ignored');
			} finally {
				await f.close();
			}
		}
	);
	test.each([
		['', 'lead'],
		['#investor-inquiry', 'lead'],
		['#investor-introduction', 'introduction'],
		['#unrelated', 'lead'],
	])(
		'preselects the right intent for direct visits to %s and lets the visitor switch',
		async (hash, expected) => {
			const f = createFixture(hash);
			try {
				const choices = f.form.querySelectorAll<HTMLInputElement>('input[name="intent"]');
				const selected = () =>
					[...choices].filter((choice) => choice.checked).map((choice) => choice.value);
				expect(selected()).toEqual([expected]);
				expect(f.dataLayer).toHaveLength(0);
				for (const [id, value] of [
					['investor-introduction', 'introduction'],
					['investor-inquiry', 'lead'],
				]) {
					expect(f.doc.querySelector<HTMLElement>(`#${id}`)?.tabIndex).toBe(-1);
					f.doc.querySelector<HTMLAnchorElement>(`a[href="#${id}"]`)?.click();
					expect(selected()).toEqual([value]);
					expect(f.form.querySelector<HTMLInputElement>('#inquiry-email')?.value).toBe(
						EMAIL
					);
				}
				expect(f.requests()).toBe(0);
				const done = f.settled();
				f.submit();
				await done;
				expect(f.mail[0].subject).toContain('leading the round');
				expect(f.dataLayer.at(-1)?.[2]).toMatchObject({ investor_intent: 'lead' });
			} finally {
				await f.close();
			}
		}
	);
	test('radio choices are exclusive and a manual change overrides the introduction link', async () => {
		const f = createFixture('#investor-introduction');
		try {
			const choices = [...f.form.querySelectorAll<HTMLInputElement>('input[name="intent"]')];
			expect(choices.find((choice) => choice.checked)?.value).toBe('introduction');
			f.doc.querySelector<HTMLInputElement>('#inquiry-investment')?.click();
			expect(
				choices.filter((choice) => choice.checked).map((choice) => choice.value)
			).toEqual(['investment']);
			expect(f.requests()).toBe(0);
			f.doc.querySelector<HTMLAnchorElement>('[data-investor-email]')?.click();
			expect(f.dataLayer.at(-1)?.[2]).toMatchObject({ investor_intent: 'investment' });
			const done = f.settled();
			f.submit();
			await done;
			expect(f.mail[0].subject).toContain('investing in Hot Aisle');
			expect(f.dataLayer.at(-1)?.[2]).toMatchObject({ investor_intent: 'investment' });
		} finally {
			await f.close();
		}
	});
	test('distinguishes both hero links and email from an accepted introduction and ignores double submits', async () => {
		const f = createFixture();
		try {
			for (const link of f.doc.querySelectorAll<HTMLElement>(
				'[data-investor-cta],[data-investor-email]'
			)) {
				link.click();
			}
			expect(f.dataLayer.map((command) => command[1])).toEqual([
				'investor_cta_click',
				'investor_cta_click',
				'investor_email_click',
			]);
			expect(f.dataLayer.map((command) => command[2])).toMatchObject([
				{ investor_intent: 'lead', placement: 'hero' },
				{ investor_intent: 'introduction', placement: 'hero' },
				{ investor_intent: 'introduction', placement: 'inquiry' },
			]);
			const done = f.settled();
			expect(f.submit()).toBe(false);
			expect(f.submit()).toBe(false);
			await done;
			expect(f.requests()).toBe(1);
			expect(f.mail).toHaveLength(1);
			expect(f.mail[0].subject).toContain('introduction');
			expect(f.mail[0].text).toContain('week02_group_chat / infra_followers');
			expect(f.mail[0].text).toContain(EMAIL);
			expect(f.mail[0].text).not.toContain('ignored');
			expect(f.form.hidden).toBe(false);
			expect(f.form.querySelector('fieldset')?.disabled).toBe(true);
			expect(f.form.querySelector('button')?.disabled).toBe(true);
			expect(f.doc.activeElement?.textContent).toContain('Your inquiry has been sent');
			expect(f.dataLayer).toHaveLength(4);
			expect(f.dataLayer[3][1]).toBe('investor_inquiry_submit');
			expect(f.dataLayer[3][2]).toEqual({
				send_to: 'G-WK50QJ22FB',
				placement: 'inquiry',
				investor_intent: 'introduction',
			});
			f.doc.querySelector<HTMLAnchorElement>('a[href="#investor-inquiry"]')?.click();
			expect(f.dataLayer.at(-1)?.[2]).toMatchObject({ investor_intent: 'lead' });
			expect(f.form.querySelector<HTMLInputElement>('#inquiry-introduction')?.checked).toBe(
				true
			);
			for (const personal of [EMAIL, 'Ada Example', 'Test firm', 'Private text']) {
				expect(JSON.stringify(f.dataLayer)).not.toContain(personal);
			}
		} finally {
			await f.close();
		}
	});
	test.each([
		['delivery failure', 'Try again later or email hello@hotaisle.ai.'],
		['invalid details', 'Check your details and try again.'],
		['rate limit', 'Too many attempts. Please wait'],
	])('%s preserves the form and never signals a successful lead', async (reason, message) => {
		const f = createFixture();
		try {
			switch (reason) {
				case 'delivery failure':
					f.env.INQUIRY_EMAIL = {
						send: () => Promise.reject(new Error('test failure')),
					};
					break;
				case 'invalid details': {
					const name = f.form.querySelector<HTMLInputElement>('input[name="name"]');
					if (name) {
						name.value = ' ';
					}
					break;
				}
				case 'rate limit':
					f.env.INQUIRY_RATE_LIMIT = {
						limit: () => Promise.resolve({ success: false }),
					};
					break;
				default:
					throw new Error(`Unknown failure: ${reason}`);
			}
			const done = f.settled();
			f.submit();
			await done;
			expect(f.requests()).toBe(1);
			expect(f.form.hidden).toBe(false);
			expect(f.form.querySelector<HTMLInputElement>('input[name="email"]')?.value).toBe(
				EMAIL
			);
			expect(f.form.querySelector('fieldset')?.disabled).toBe(false);
			expect(f.form.querySelector('button')?.disabled).toBe(false);
			expect(f.doc.querySelector('#inquiry-status')?.textContent).toContain(message);
			expect(f.dataLayer).toHaveLength(0);
		} finally {
			await f.close();
		}
	});
});
