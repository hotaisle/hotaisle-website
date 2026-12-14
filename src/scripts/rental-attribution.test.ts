/// <reference types="bun-types" />
import { describe, expect, setSystemTime, test } from 'bun:test';
import { Window } from 'happy-dom';
import { prepareRentalLinks, rentalVisit } from '@/scripts/rental-attribution.ts';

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

function copyTabSession(from: Window, to: Window) {
	for (let index = 0; index < from.sessionStorage.length; index += 1) {
		const key = from.sessionStorage.key(index);
		if (key !== null) {
			to.sessionStorage.setItem(key, from.sessionStorage.getItem(key) ?? '');
		}
	}
}

describe('rental handoff', () => {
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
		['/quick-start', 2 * 60 * 60 * 1000, false],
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
			copyTabSession(homepage, next);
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
