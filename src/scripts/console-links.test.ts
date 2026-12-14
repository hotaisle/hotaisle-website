/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Navbar } from '@/components/layout/Navbar.tsx';
import PricingPage, { generateMetadata } from '@/components/pages/PricingPage.tsx';
import QuickStartPage from '@/components/pages/QuickStartPage.tsx';
import { MI300X_BARE_METAL_PRICE, MI300X_BARE_METAL_TERMS } from '@/lib/pricing.ts';
import { initializeConsoleLinks } from '@/scripts/console-links.ts';

const CONSOLE = 'https://console.hotaisle.app';
const QUICK_START = '/quick-start';
const PAGE = renderToStaticMarkup(createElement(QuickStartPage));
const navbar = (pathname: string) => renderToStaticMarkup(createElement(Navbar, { pathname }));

describe('Quick Start console links', () => {
	test('the whole-server offer and pricing page disclose the same price and reservation minimum', () => {
		for (const text of [
			PAGE,
			renderToStaticMarkup(createElement(PricingPage)),
			generateMetadata().description,
		]) {
			expect(text).toContain(MI300X_BARE_METAL_PRICE);
			expect(text).toContain(MI300X_BARE_METAL_TERMS);
			expect(text).toContain('8-hour minimum');
		}
	});

	test('counts a desktop middle click once and ignores the context menu', async () => {
		const window = new Window();
		try {
			const doc = window.document as unknown as Document;
			const dataLayer: Record<string, unknown>[] = [];
			Object.assign(window, { dataLayer });
			doc.body.innerHTML = PAGE;
			initializeConsoleLinks(doc);
			const link = doc.querySelector('[data-console-cta="hero"]');
			for (const button of [1, 2]) {
				link?.dispatchEvent(
					new window.MouseEvent('auxclick', { button }) as unknown as Event
				);
			}
			expect(dataLayer).toHaveLength(1);
			expect(dataLayer[0][1]).toBe('quick_start_console_click');
			expect(dataLayer[0][2]).toMatchObject({ placement: 'hero' });
		} finally {
			await window.happyDOM.close();
		}
	});

	test.each([QUICK_START, '/quick-start/', '/quick-start/index.html'])(
		'launches directly from both menus on %s',
		async (path) => {
			const window = new Window();
			try {
				const { document } = window;
				document.body.innerHTML = navbar(path);
				expect(document.querySelector('.ha-header-cta')?.getAttribute('href')).toBe(
					CONSOLE
				);
				expect(
					document
						.querySelector('[data-console-cta="mobile_menu"]')
						?.hasAttribute('data-mobile-nav-close')
				).toBe(true);
				expect(
					document.querySelectorAll('[aria-current="page"][href="/quick-start"]')
				).toHaveLength(2);
			} finally {
				await window.happyDOM.close();
			}
		}
	);

	test('keeps the navigation on other pages linked to the Quick Start guide', async () => {
		const window = new Window();
		try {
			const { document } = window;
			document.body.innerHTML = navbar('/pricing');
			expect(document.querySelector('a[data-console-cta]')).toBeNull();
			expect(document.querySelector('.ha-header-cta')?.getAttribute('href')).toBe(
				QUICK_START
			);
		} finally {
			await window.happyDOM.close();
		}
	});

	test.each(['mi300x_rental', 'general'])(
		'tracks one click per console link on the %s page',
		async (variant) => {
			const window = new Window({
				url: 'https://hotaisle.xyz/quick-start?unrelated=private',
			});
			try {
				const doc = window.document as unknown as Document;
				const events: unknown[][] = [];
				Object.assign(window, { gtag: (...args: unknown[]) => events.push(args) });
				doc.body.innerHTML = navbar(QUICK_START) + PAGE;
				doc.documentElement.toggleAttribute(
					'data-mi300x-rental',
					variant === 'mi300x_rental'
				);
				expect(doc.querySelector('h1 [data-quick-start="rental"]')?.textContent).toContain(
					'MI300X'
				);
				expect(doc.querySelector('div[data-quick-start="rental"]')?.textContent).toContain(
					MI300X_BARE_METAL_PRICE
				);
				expect(doc.querySelector('h1 [data-quick-start="general"]')?.textContent).toContain(
					'sign-in'
				);
				expect(doc.querySelector('[data-embedded-terminal]')).not.toBeNull();
				initializeConsoleLinks(doc);
				initializeConsoleLinks(doc);
				expect(events).toHaveLength(0);
				const links = doc.querySelectorAll<HTMLAnchorElement>(`a[href="${CONSOLE}"]`);
				expect([...links].map((link) => link.dataset.consoleCta)).toEqual([
					'header',
					'mobile_menu',
					'hero',
					'web_guide',
				]);
				for (const link of links) {
					expect(link.rel).toContain('noopener');
					expect(link.target).toBe('_blank');
					// Cancel navigation in the test only, after the actual handler runs.
					link.addEventListener('click', (event) => {
						expect(event.defaultPrevented).toBe(false);
						event.preventDefault();
					});
					link.click();
					expect(events.at(-1)).toEqual([
						'event',
						'quick_start_console_click',
						{
							send_to: 'G-WK50QJ22FB',
							placement: link.dataset.consoleCta,
							landing_variant: variant,
						},
					]);
				}
				expect(events).toHaveLength(4);
			} finally {
				await window.happyDOM.close();
			}
		}
	);

	test.each(['absent', 'blocked'])(
		'leaves the link functional when analytics is %s',
		async (state) => {
			const window = new Window();
			try {
				const doc = window.document as unknown as Document;
				doc.body.innerHTML = PAGE;
				if (state === 'blocked') {
					Object.assign(window, {
						gtag: () => {
							throw new Error('Blocked');
						},
					});
				}
				initializeConsoleLinks(doc);
				const link = doc.querySelector<HTMLAnchorElement>('[data-console-cta="hero"]');
				expect(link?.getAttribute('href')).toBe(CONSOLE);
				let allowed = false;
				link?.addEventListener('click', (event) => {
					allowed = !event.defaultPrevented;
					event.preventDefault();
				});
				link?.click();
				expect(allowed).toBe(true);
			} finally {
				await window.happyDOM.close();
			}
		}
	);
});
