import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import PricingPage from '@/components/pages/PricingPage.tsx';

describe('Pricing page', () => {
	test('lists dedicated NVMe per GPU on both VM tiers and keeps bare-metal storage', () => {
		const page = renderToStaticMarkup(<PricingPage />);

		expect(page.split('Dedicated 15.36 TB NVMe drive per GPU')).toHaveLength(3);
		expect(page).not.toContain('12TB NVMe Storage');
		expect(page).toContain('2TB RAM + 122TB NVMe');
	});
	test('publishes on-demand whole-allocation rates and minimum durations', () => {
		const page = renderToStaticMarkup(<PricingPage />);
		for (const terms of [
			'1x: $2.99/hr · 1-minute minimum',
			'2x: $5.98/hr · 60-minute minimum',
			'4x: $11.96/hr · 120-minute minimum',
			'8x: $27.12/hr · 480-minute minimum',
		]) {
			expect(page).toContain(terms);
		}
		expect(page).toContain('on-demand');
	});
});
