import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import PricingPage from '@/components/pages/PricingPage.tsx';

describe('Pricing page storage', () => {
	test('lists dedicated NVMe per GPU on both VM tiers and keeps bare-metal storage', () => {
		const page = renderToStaticMarkup(<PricingPage />);

		expect(page.split('Dedicated 15.36 TB NVMe drive per GPU')).toHaveLength(3);
		expect(page).not.toContain('12TB NVMe Storage');
		expect(page).toContain('2TB RAM + 122TB NVMe');
	});
});
