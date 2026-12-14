/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Navbar } from '@/components/layout/Navbar.tsx';
import PricingPage, { generateMetadata } from '@/components/pages/PricingPage.tsx';
import QuickStartPage from '@/components/pages/QuickStartPage.tsx';
import { MI300X_BARE_METAL_PRICE, MI300X_BARE_METAL_TERMS } from '@/lib/pricing.ts';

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
});
