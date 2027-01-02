import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import JsonLd from '@/components/seo/JsonLd.tsx';

function readGraph() {
	const markup = renderToStaticMarkup(<JsonLd />);
	const json = markup.slice(markup.indexOf('>') + 1, markup.lastIndexOf('</script>'));
	return JSON.parse(json)['@graph'];
}

describe('Public rental offers in shared JSON-LD', () => {
	test('lists only rentable MI300X configurations, not planned MI355X capacity', () => {
		const graph = readGraph();
		const service = graph.find((entry: { '@type': string }) => entry['@type'] === 'Service');
		expect(service.description).not.toContain('MI355X');
		expect(service.hasOfferCatalog.itemListElement).toHaveLength(4);
		expect(JSON.stringify(service.hasOfferCatalog)).not.toContain('MI355X');
	});

	test.each([
		['1x AMD MI300X VM', 2.99, 1],
		['2x AMD MI300X VM', 5.98, 60],
		['4x AMD MI300X VM', 11.96, 120],
		['8x AMD MI300X bare metal', 27.12, 480],
	] as const)(
		'publishes hourly allocation rate and minute minimum for %s',
		(name, price, minimum) => {
			const service = readGraph().find(
				(entry: { '@type': string }) => entry['@type'] === 'Service'
			);
			const offer = service.hasOfferCatalog.itemListElement.find(
				(entry: { itemOffered: { name: string } }) => entry.itemOffered.name === name
			);
			expect(offer).toMatchObject({
				'@type': 'Offer',
				eligibleQuantity: {
					'@type': 'QuantitativeValue',
					minValue: minimum,
					unitCode: 'MIN',
				},
				priceSpecification: {
					'@type': 'UnitPriceSpecification',
					price,
					priceCurrency: 'USD',
					referenceQuantity: { '@type': 'QuantitativeValue', unitCode: 'HUR', value: 1 },
				},
				url: 'https://hotaisle.xyz/pricing',
			});
			expect(offer.availability).toBeUndefined();
		}
	);
});
