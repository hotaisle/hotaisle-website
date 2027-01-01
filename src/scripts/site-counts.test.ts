/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { METRICS_PATH } from '@/lib/site-counts.ts';
import { countCapacity, initializeSiteCounts } from '@/scripts/site-counts.ts';

function page(path: string, markup: string) {
	const window = new Window({ url: `https://hotaisle.xyz${path}?utm_source=private` });
	const doc = window.document as unknown as Document;
	const site = doc.defaultView;
	if (!site) {
		throw new Error('Missing window');
	}
	Object.defineProperty(site.navigator, 'webdriver', { value: false });
	Object.defineProperty(site.navigator, 'globalPrivacyControl', { value: true });
	const counts: string[] = [];
	const calls: { url: string; init: RequestInit }[] = [];
	Object.assign(site, {
		fetch: (url: string, init: RequestInit) => {
			const body = new URLSearchParams(String(init.body));
			calls.push({ url, init });
			counts.push(...body.getAll('metric'));
			return Promise.resolve(new Response(null, { status: 204 }));
		},
	});
	doc.body.innerHTML = markup;
	doc.addEventListener('click', (event) => event.preventDefault());
	doc.addEventListener('submit', (event) => event.preventDefault());
	initializeSiteCounts(doc);
	initializeSiteCounts(doc);
	return { doc, site, window, calls, counts };
}
describe('anonymous website activity', () => {
	test.each([
		{
			path: '/pricing/',
			markup: '<main><a href="https://recipes.hotaisle.app/"></a><a href="/quick-start"></a></main>',
			expected: ['pricing_view', 'pricing_fit', 'pricing_quick_start'],
		},
		{
			path: '/quick-start',
			markup: '<a data-console-cta="hero"></a><a data-console-cta="header"></a>',
			expected: ['quick_start_view', 'quick_start_console'],
		},
		{
			path: '/investors',
			markup: '<a data-investor-cta="hero"></a><a data-investor-email></a>',
			expected: ['investor_view', 'investor_cta', 'investor_email'],
		},
	])('counts once per visible page and action on $path', async ({ path, markup, expected }) => {
		const { doc, site, window, calls, counts } = page(path, markup);
		try {
			for (const link of doc.querySelectorAll('a')) {
				link.dispatchEvent(new site.MouseEvent('auxclick', { button: 2 }));
				link.click();
				link.click();
			}
			expect(counts).toEqual([...expected]);
			expect(site.localStorage.length).toBe(0);
			for (const call of calls) {
				expect(call.url).toBe(METRICS_PATH);
				expect(call.init).toMatchObject({
					credentials: 'omit',
					referrerPolicy: 'no-referrer',
					redirect: 'error',
				});
				const params = new URLSearchParams(String(call.init.body));
				expect(params.get('placement')).toBe('site');
				expect([...new Set(params.keys())]).toEqual(['placement', 'metric']);
				expect(String(call.init.body)).not.toContain('private');
			}
		} finally {
			await window.happyDOM.close();
		}
	});
	test.each(['investor', 'contact'])(
		'keeps %s form input and delivery details out of page counters',
		async (kind) => {
			const { doc, site, window, counts } = page(
				'/',
				`<form data-inquiry="${kind}"><fieldset><input id="inquiry-name" value="private" required><input type="email" value="a@example.com"></fieldset></form>`
			);
			try {
				const form = doc.querySelector('form');
				if (!form) {
					throw new Error('Missing form');
				}
				const field = form.querySelector('input');
				const fields = form.querySelector('fieldset');
				if (!(field && fields)) {
					throw new Error('Missing fields');
				}
				field.focus();
				field.value = '';
				form.requestSubmit();
				field.value = 'private';
				fields.disabled = true;
				form.requestSubmit();
				expect(counts).toEqual([kind === 'contact' ? 'contact_view' : 'investor_form']);
				fields.disabled = false;
				form.requestSubmit();
				form.requestSubmit();
				expect(counts).toEqual([
					kind === 'contact' ? 'contact_view' : 'investor_form',
					`${kind}_submit`,
				]);
				expect(site.localStorage.length).toBe(0);
			} finally {
				await window.happyDOM.close();
			}
		}
	);
	test('counts only foreground alert types and one activation per type', async () => {
		const { doc, window, site, counts } = page(
			'/',
			'<div id="ha-machine-status-signal"><div data-status="deleted" class="ha-machine-home-signal is-active"></div></div>'
		);
		try {
			Object.defineProperty(doc, 'hidden', { configurable: true, value: true });
			countCapacity(site, 'deleted');
			expect(counts).toEqual([]);
			Object.defineProperty(doc, 'hidden', { value: false });
			doc.dispatchEvent(new site.Event('visibilitychange'));
			countCapacity(site, 'deleted', true);
			countCapacity(site, 'deleted', true);
			countCapacity(site, 'reserved');
			expect(counts).toEqual(['capacity_view', 'capacity_open', 'provision_view']);
		} finally {
			await window.happyDOM.close();
		}
	});
});
