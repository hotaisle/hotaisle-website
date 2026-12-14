/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { handleRentalAttribution } from '@/worker/rental-attribution.ts';

const visitPattern = /^[a-f0-9]{32}$/u;
const origin = 'https://hotaisle.xyz';
const input = {
	kind: 'landing_view',
	utm_medium: 'paid_social',
	utm_source: 'twitter',
	utm_content: 'fetch_more_memory_339_web',
	utm_campaign: 'mi300x_rentals',
	utm_term: 'web_rental_intent',
};
const request = (
	fields: Record<string, string> | URLSearchParams,
	headers: Record<string, string> = {}
) => {
	const body = new URLSearchParams(fields);
	return new Request(`${origin}/api/attribution`, {
		method: 'POST',
		body,
		headers: { Origin: origin, 'Content-Length': String(body.toString().length), ...headers },
	});
};
function capture() {
	const events: unknown[] = [];
	const env = {
		ATTRIBUTION_LIMIT: { limit: () => Promise.resolve({ success: true }) },
		ATTRIBUTION_QUEUE: {
			send: (message: unknown) => {
				events.push(message);
				return Promise.resolve();
			},
		},
	};
	return { events, env };
}

describe('rental attribution endpoint', () => {
	test('mints an opaque reference and forwards only bounded campaign values', async () => {
		const { env, events } = capture();
		const reply = await handleRentalAttribution(
			request(
				{ ...input, foo: 'private' },
				{ 'User-Agent': 'iPhone', 'CF-Connecting-IP': '192.0.2.4' }
			),
			env
		);
		const visit = await reply.text();
		expect(visit).toMatch(visitPattern);
		expect(reply.headers.get('cache-control')).toBe('no-store');
		expect(
			(await handleRentalAttribution(request({ kind: 'console_click', visit }), env)).status
		).toBe(204);
		expect(events).toEqual([
			{
				v: 1,
				visit,
				kind: 'landing_view',
				at: expect.any(Number),
				source: 'twitter',
				medium: 'paid_social',
				campaign: 'mi300x_rentals',
				creative: input.utm_content,
				term: input.utm_term,
				country: 'XX',
				device: 'mobile',
			},
			{ v: 1, kind: 'console_click', at: expect.any(Number), visit },
		]);
	});

	test.each([
		{
			query: 'utm_source=flopper&utm_medium=sponsor&utm_campaign=hot-aisle&utm_content=pricing&twclid=private-id',
			expected: {
				source: 'flopper',
				medium: 'sponsor',
				campaign: 'hot-aisle',
				creative: 'pricing',
			},
		},
		{
			query: 'utm_source=newsletter',
			expected: { source: 'newsletter', medium: '', campaign: '', creative: '' },
		},
	])('attributes a $expected.source landing', async ({ query, expected }) => {
		const { env, events } = capture();
		const fields = new URLSearchParams(query);
		fields.set('kind', 'landing_view');
		const reply = await handleRentalAttribution(request(fields), env);
		const visit = await reply.text();
		expect(visit).toMatch(visitPattern);
		expect(events).toEqual([
			{
				v: 1,
				kind: 'landing_view',
				at: expect.any(Number),
				visit,
				...expected,
				term: '',
				country: 'XX',
				device: 'unknown',
			},
		]);
	});

	test('rejects ambiguous source labels', async () => {
		const { env, events } = capture();
		const fields = new URLSearchParams(input);
		fields.append('utm_source', 'another-source');
		expect((await handleRentalAttribution(request(fields), env)).status).toBe(400);
		expect(events).toEqual([]);
	});

	test('keeps registered X visits under the existing Twitter source', async () => {
		const { env, events } = capture();
		const reply = await handleRentalAttribution(request({ ...input, utm_source: 'x' }), env);
		expect(await reply.text()).toMatch(visitPattern);
		expect(events).toMatchObject([{ source: 'twitter', creative: input.utm_content }]);
	});

	const rejected: { headers?: Record<string, string>; fields?: Record<string, string> }[] = [
		{ headers: { Origin: 'https://example.org' } },
		{ headers: { 'Sec-GPC': '1' } },
		{ headers: { DNT: '1' } },
		{ headers: { 'Content-Length': '1024' } },
		{ fields: { utm_source: '' } },
		{ fields: { utm_content: 'x'.repeat(65) } },
		{ fields: { utm_term: 'user@example.com' } },
		{ fields: { kind: 'rental_created' } },
		{ fields: { kind: 'console_click', visit: 'user@example.com' } },
	];
	test.each(rejected)(
		'drops invalid or opted-out requests %o',
		async (row: { headers?: Record<string, string>; fields?: Record<string, string> }) => {
			const { env, events } = capture();
			await handleRentalAttribution(request({ ...input, ...row.fields }, row.headers), env);
			expect(events).toHaveLength(0);
		}
	);
	test('rejects an oversized body even when its declared length is small', async () => {
		const { env, events } = capture();
		const result = await handleRentalAttribution(
			request({ ...input, padding: 'x'.repeat(513) }, { 'Content-Length': '128' }),
			env
		);
		expect(result.status).toBe(413);
		expect(events).toHaveLength(0);
	});
	test('does not issue a reference when queueing fails', async () => {
		const { env } = capture();
		env.ATTRIBUTION_QUEUE.send = () => {
			throw new Error('unavailable');
		};
		expect((await handleRentalAttribution(request(input), env)).status).toBe(503);
	});
});
