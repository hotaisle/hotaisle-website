/// <reference types="bun-types" />

import { describe, expect, setSystemTime, test } from 'bun:test';
import { sleep } from 'bun';
import { Window } from 'happy-dom';
import { VISIT_PATTERN } from '@/lib/rental-campaign.ts';
import { prepareRentalLinks, recordFitAction, rentalVisit } from '@/scripts/rental-attribution.ts';

const landing =
	'https://hotaisle.xyz/quick-start?utm_source=twitter&utm_medium=paid_social&utm_campaign=mi300x_rentals&utm_term=gpu_inference&utm_content=fetch_more_memory_339&private=omit';
const visit = 'a'.repeat(32);
const sponsorQuery =
	'utm_source=flopper&utm_medium=sponsor&utm_campaign=hot-aisle&utm_content=pricing';

function stubAttribution(page: Window, calls: URLSearchParams[]) {
	Object.defineProperty(page.navigator, 'webdriver', { value: false });
	Object.assign(page, {
		fetch: (_url: string, options: RequestInit) => {
			const body = new URLSearchParams(String(options.body));
			calls.push(body);
			return Promise.resolve(
				body.get('kind') === 'landing_view'
					? new Response(visit)
					: new Response(null, { status: 204 })
			);
		},
	});
}

function copyPersistentStorage(from: Window, to: Window) {
	for (let index = 0; index < from.localStorage.length; index += 1) {
		const key = from.localStorage.key(index);
		if (key !== null) {
			to.localStorage.setItem(key, from.localStorage.getItem(key) ?? '');
		}
	}
}

describe('rental handoff', () => {
	test('records an X arrival without analytics scripts or the raw click ID', async () => {
		const page = new Window({ url: `${landing}&twclid=private-click-value` });
		const calls: URLSearchParams[] = [];
		try {
			stubAttribution(page, calls);
			await prepareRentalLinks(page.document as unknown as Document);
			expect(calls[0]?.get('x_click')).toBe('1');
			expect(calls[0]?.toString()).not.toContain('private-click-value');
			expect(rentalVisit(page as unknown as typeof window)).toBe(visit);
			page.history.replaceState(null, '', `/?${sponsorQuery}&twclid=private-click-value`);
			await prepareRentalLinks(page.document as unknown as Document);
			expect(calls[1]?.has('x_click')).toBe(false);
		} finally {
			await page.happyDOM.close();
		}
	});
	test.each([true, false])(
		'keeps the public link clean and respects privacy opt-out %s',
		async (denied) => {
			const page = new Window({ url: landing });
			try {
				const doc = page.document as unknown as Document;
				doc.body.innerHTML =
					'<div><code>ssh admin.hotaisle.app</code><button data-copy-command-button></button></div>';
				const link = doc.createElement('a');
				link.href = 'https://console.hotaisle.app';
				link.dataset.consoleCta = 'hero';
				link.target = '_blank';
				const opened: string[] = [];
				const create = doc.createElement.bind(doc);
				Object.assign(doc, {
					createElement(name: string) {
						const element = create(name);
						if (name === 'a') {
							element.click = () => {
								opened.push((element as HTMLAnchorElement).href);
							};
						}
						return element;
					},
				});
				doc.body.append(link);
				const calls: string[] = [];
				Object.defineProperty(page.navigator, 'webdriver', { value: false });
				if (denied) {
					page.localStorage.setItem('hotaisle:analytics', 'denied');
				}
				Object.assign(page, {
					fetch: (_url: string, opts: RequestInit) => {
						calls.push(String(opts.body));
						return Promise.resolve(new Response(visit));
					},
				});
				await prepareRentalLinks(doc);
				expect(rentalVisit(page as unknown as Parameters<typeof rentalVisit>[0])).toBe(
					denied ? null : visit
				);
				expect(link.hash).toBe('');
				expect(doc.querySelector('code')?.textContent).toBe('ssh admin.hotaisle.app');
				link.addEventListener('click', (e) => e.preventDefault());
				link.click();
				link.click();
				expect(calls).toHaveLength(denied ? 0 : 2);
				expect(opened).toEqual(
					denied ? [] : new Array(2).fill(`https://console.hotaisle.app/#ref=${visit}`)
				);
				expect(link.href).toBe('https://console.hotaisle.app/');
				page.localStorage.setItem('hotaisle:analytics', 'denied');
				expect(
					rentalVisit(page as unknown as Parameters<typeof rentalVisit>[0])
				).toBeNull();
				link.click();
				expect(opened).toHaveLength(denied ? 0 : 2);
				expect(calls.join('')).not.toContain('omit');
				if (!denied) {
					expect(calls[1]).toContain(`visit=${visit}`);
				}
			} finally {
				await page.happyDOM.close();
			}
		}
	);

	const sponsorVisit = {
		kind: 'landing_view',
		...Object.fromEntries(new URLSearchParams(sponsorQuery)),
		utm_term: '',
	};

	const cases = [
		['/quick-start', 5000, true],
		['/blog/introducing-hotaisle-console', 5000, true],
		['/quick-start', 2 * 60 * 60 * 1000, true],
		['/quick-start', 5 * 365 * 86_400_000, true],
		['/quick-start?utm_source=%3Ctag%3E', 5000, false],
	] as const;

	test.each(cases)('sponsor handoff: %s at %d ms', async (path, elapsed, handedOff) => {
		const homepage = new Window({ url: `https://hotaisle.xyz/?${sponsorQuery}&twclid=ignore` });
		const next = new Window({ url: `https://hotaisle.xyz${path}` });
		const calls: URLSearchParams[] = [];
		const opened: string[] = [];
		const now = Date.now();
		try {
			setSystemTime(now);
			stubAttribution(homepage, calls);
			await prepareRentalLinks(homepage.document as unknown as Document);
			copyPersistentStorage(homepage, next);
			setSystemTime(now + elapsed);
			stubAttribution(next, calls);
			const { document: page } = next;
			const link = page.createElement('a');
			link.href = 'https://console.hotaisle.app/';
			link.target = '_blank';
			page.body.append(link);
			const create = page.createElement.bind(page);
			Object.assign(page, {
				createElement(name: string) {
					const element = create(name);
					if (element instanceof next.HTMLAnchorElement) {
						element.click = () => {
							opened.push(element.href);
						};
					}
					return element;
				},
			});
			await prepareRentalLinks(page as unknown as Document);
			link.addEventListener('click', (event) => event.preventDefault());
			link.click();
			expect(calls.map((body) => Object.fromEntries(body))).toEqual(
				handedOff ? [sponsorVisit, { kind: 'console_click', visit }] : [sponsorVisit]
			);
			expect(opened).toEqual(handedOff ? [`https://console.hotaisle.app/#ref=${visit}`] : []);
			expect(link.hash).toBe('');
		} finally {
			setSystemTime();
			await homepage.happyDOM.close();
			await next.happyDOM.close();
		}
	});
});

describe('calculator handoff', () => {
	test.each([
		'success',
		'blocked',
		'failed',
		'timeout',
		'denied',
		'superseded',
		'closed',
		'manual',
	])('Console click during a pending landing · %s', async (scenario) => {
		const page = new Window({ url: landing });
		const tab = new Window();
		const popup = { document: tab.document, opener: page, closed: false };
		try {
			const doc = page.document as unknown as Document;
			const link = doc.createElement('a');
			const destination = 'https://console.hotaisle.app/?gpus=4';
			link.id = 'fit-rent-link';
			link.target = '_blank';
			doc.body.append(link);
			const response = Promise.withResolvers<Response>();
			const calls: URLSearchParams[] = [];
			stubAttribution(page, calls);
			const capture = page.fetch;
			const opened: string[] = [];
			let opens = 0;
			let expire: (() => void) | undefined;
			const create = tab.document.createElement.bind(tab.document);
			Object.assign(tab.document, {
				createElement(name: string) {
					const node = create(name);
					if (node instanceof tab.HTMLAnchorElement) {
						node.click = () => opened.push(node.href);
					}
					return node;
				},
			});
			Object.assign(page, {
				fetch: () => response.promise,
				open: () => {
					opens += 1;
					return scenario === 'blocked' ? null : popup;
				},
				setTimeout: (fn: () => void) => {
					expire = fn;
					return 42;
				},
				clearTimeout: () => undefined,
			});
			const preparing = prepareRentalLinks(doc);
			link.href = destination;
			let originalAllowed = false;
			link.addEventListener('click', (event) => {
				originalAllowed = !event.defaultPrevented;
				event.preventDefault();
			});
			link.click();
			expect(opens).toBe(1);
			link.href = 'https://console.hotaisle.app/?gpus=2';
			expect(originalAllowed).toBe(scenario === 'blocked');
			if (scenario !== 'blocked') {
				expect(popup.opener).toBeNull();
			}
			expect(link.hash).toBe('');
			expect(opened).toEqual([]);
			Object.assign(page, { fetch: capture });
			if (scenario === 'denied') {
				page.localStorage.setItem('hotaisle:analytics', 'denied');
			} else if (scenario === 'superseded') {
				page.localStorage.setItem('hotaisle:rental-visit', 'b'.repeat(32));
			} else if (scenario === 'closed') {
				popup.closed = true;
			} else if (scenario === 'manual') {
				const fallback = tab.document.querySelector('a');
				expect(fallback?.href).toBe(destination);
				fallback?.addEventListener('click', (event) => event.preventDefault());
				fallback?.dispatchEvent(new tab.MouseEvent('click', { cancelable: true }));
				opened.push(fallback?.href ?? '');
			} else if (scenario === 'timeout') {
				expire?.();
			}
			if (scenario === 'failed') {
				response.reject(new Error('Offline'));
			} else {
				response.resolve(new Response(visit));
			}
			await preparing;
			// Let the listener finish the handoff and its click event in the same turn.
			await sleep(0);
			if (scenario === 'success') {
				expect(opened).toEqual([`${destination}#ref=${visit}`]);
				expect(calls.map((body) => Object.fromEntries(body))).toEqual([
					{ kind: 'console_click', visit },
				]);
			} else {
				const skipped = scenario === 'blocked' || scenario === 'closed';
				expect(opened).toEqual(skipped ? [] : [destination]);
				expect(calls).toEqual([]);
			}
		} finally {
			await page.happyDOM.close();
			await tab.happyDOM.close();
		}
	});

	test('an interaction during a tagged landing uses that campaign after it resolves', async () => {
		const page = new Window({ url: landing });
		try {
			const doc = page.document as unknown as Document;
			const pending = Promise.withResolvers<Response>();
			const calls: URLSearchParams[] = [];
			stubAttribution(page, calls);
			const capture = page.fetch;
			Object.assign(page, { fetch: () => pending.promise });
			const preparing = prepareRentalLinks(doc);
			if (!doc.defaultView) {
				throw new Error('Missing window');
			}
			const selecting = recordFitAction(doc.defaultView, 'homepage', 'preset');
			Object.assign(page, { fetch: capture });
			pending.resolve(new Response(visit));
			await Promise.all([preparing, selecting]);
			expect(calls.map((body) => Object.fromEntries(body))).toEqual([
				{ kind: 'model_fit', placement: 'homepage', action: 'preset', visit },
			]);
			expect(rentalVisit(doc.defaultView)).toBe(visit);
		} finally {
			await page.happyDOM.close();
		}
	});
	test('a first Quick Start click persists synchronously and a later tagged landing supersedes it', async () => {
		const page = new Window({ url: 'https://hotaisle.xyz/' });
		const next = new Window({ url: 'https://hotaisle.xyz/quick-start' });
		try {
			const calls: URLSearchParams[] = [];
			stubAttribution(page, calls);
			stubAttribution(next, calls);
			const site = (page.document as unknown as Document).defaultView;
			const doc = next.document as unknown as Document;
			if (!(site && doc.defaultView)) {
				throw new Error('Missing window');
			}
			const send = recordFitAction(site, 'homepage', 'quick_start');
			copyPersistentStorage(page, next);
			await send;
			await prepareRentalLinks(doc);
			const reference = rentalVisit(doc.defaultView) ?? '';
			expect(reference).toMatch(VISIT_PATTERN);
			expect(calls.map((body) => Object.fromEntries(body))).toEqual([
				{
					kind: 'model_fit',
					placement: 'homepage',
					action: 'quick_start',
					visit: reference,
				},
			]);
			next.history.replaceState(null, '', landing);
			await prepareRentalLinks(doc);
			expect(rentalVisit(doc.defaultView)).toBe(visit);
		} finally {
			await Promise.all([page.happyDOM.close(), next.happyDOM.close()]);
		}
	});
});

describe('long-lived website attribution', () => {
	test('a delayed landing response cannot overwrite a newer visit', async () => {
		const page = new Window({ url: landing });
		const doc = page.document as unknown as Document;
		const pending = Promise.withResolvers<Response>();
		const second = 'b'.repeat(32);
		try {
			Object.defineProperty(page.navigator, 'webdriver', { value: false });
			Object.assign(page, { fetch: () => pending.promise });
			const first = prepareRentalLinks(doc);
			page.history.replaceState(null, '', `/?${sponsorQuery}`);
			Object.assign(page, { fetch: () => Promise.resolve(new Response(second)) });
			await prepareRentalLinks(doc);
			pending.resolve(new Response(visit));
			await first;
			expect(rentalVisit(page as unknown as Parameters<typeof rentalVisit>[0])).toBe(second);
			expect(page.localStorage.getItem('hotaisle:rental-visit')).toBe(second);
			expect(page.localStorage.length).toBe(1);
		} finally {
			await page.happyDOM.close();
		}
	});
	test('expired legacy references cannot overwrite newer campaigns or start a visit', async () => {
		const page = new Window({ url: 'https://hotaisle.xyz/quick-start' });
		try {
			stubAttribution(page, []);
			const key = 'hotaisle:rental-visit';
			const site = page as unknown as Parameters<typeof rentalVisit>[0];
			page.sessionStorage.setItem(key, `${visit}:${Date.now() - 1}`);
			expect(rentalVisit(site)).toBeNull();
			expect(page.sessionStorage.getItem(key)).toBeNull();
			expect(page.localStorage.getItem(key)).toBeNull();
			const newer = 'c'.repeat(32);
			page.sessionStorage.setItem(key, `${visit}:${Date.now() + 60_000}`);
			page.localStorage.setItem(key, newer);
			expect(rentalVisit(site)).toBe(newer);
			expect(page.sessionStorage.getItem(key)).toBeNull();
		} finally {
			await page.happyDOM.close();
		}
	});
	test('privacy denial removes persistent and legacy references', async () => {
		const page = new Window({ url: landing });
		try {
			stubAttribution(page, []);
			const key = 'hotaisle:rental-visit';
			page.sessionStorage.setItem(key, `${visit}:${Date.now() + 60_000}`);
			expect(rentalVisit(page as unknown as Parameters<typeof rentalVisit>[0])).toBe(visit);
			expect(page.sessionStorage.getItem(key)).toBeNull();
			expect(page.localStorage.getItem(key)).toContain(visit);
			Object.defineProperty(page.navigator, 'globalPrivacyControl', { value: true });
			expect(rentalVisit(page as unknown as Parameters<typeof rentalVisit>[0])).toBeNull();
			expect(page.localStorage.getItem(key)).toBeNull();
		} finally {
			await page.happyDOM.close();
		}
	});
});
