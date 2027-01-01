/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { MODEL_CHOICES } from '@/lib/fit-directory.ts';
import { METRICS_PATH } from '@/lib/site-counts.ts';
import worker from '@/worker/index.ts';
import { mailResolver } from '@/worker/mail-route-fixture.ts';
import { handlePageCounts, handleRentalAttribution } from '@/worker/rental-attribution.ts';
import { calculatorChoices } from '../../scripts/recipe_history_site.ts';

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
test('passes only the paid X click indicator on an eligible landing', async () => {
	const { events, env } = capture();
	const send = (source: string) =>
		handleRentalAttribution(
			request({ ...input, utm_source: source, x_click: '1', twclid: 'untrusted-value' }),
			env
		);
	await send('twitter');
	await send('linkedin');
	expect(events[0]).toMatchObject({ xClick: true });
	expect(events[1]).not.toHaveProperty('xClick');
	expect(JSON.stringify(events)).not.toContain('untrusted-value');
});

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

describe('anonymous calculator counts', () => {
	const sample = 'placement=standalone&metric=view&metric=start';
	const counter = (payload = sample, headers: Record<string, string> = {}) =>
		new Request(origin + METRICS_PATH, {
			method: 'POST',
			body: new URLSearchParams(payload),
			headers: { Origin: origin, 'Content-Length': String(payload.length), ...headers },
		});
	test('resolves only public selections and enriches them from the deployed catalog', async () => {
		const ids = new Set<string>();
		await Promise.all(
			calculatorChoices.map(async ({ id, value, label, detail, checkpoint, testedAt }) => {
				const { env, events } = capture();
				const response = await handlePageCounts(
					counter(`placement=site&recipe=${id}&action=search`, { DNT: '1' }),
					env
				);
				if (!URL.canParse(value)) {
					expect(response.status).toBe(400);
					expect(events).toHaveLength(0);
					return;
				}
				expect(response.status).toBe(204);
				expect(ids.has(id)).toBe(false);
				ids.add(id);
				expect(events.at(-1)).toEqual({
					v: 1,
					kind: 'recipe_count',
					recipe: id,
					model: checkpoint,
					engine: expect.any(String),
					placement: 'site',
					action: 'search',
					label: `${label} · ${detail}`,
					testedAt: testedAt ? Date.parse(testedAt) : null,
					delivery: expect.any(String),
					at: expect.any(Number),
				});
			})
		);
	});
	test.each([
		'&visit=private',
		'&recipe=other',
		'&action=search',
		'&query=personal',
		'&label=other',
		'&metric=view',
		'&testedAt=1',
		`&sha256=${'f'.repeat(64)}`,
	])('rejects extra recipe data %s', async (extra) => {
		const { env, events } = capture();
		const id = MODEL_CHOICES.find((choice) => choice.live)?.id;
		const sampleRecipe = `placement=homepage&recipe=${id}&action=rent_click`;
		const invalid = [
			sampleRecipe + extra,
			sampleRecipe.replace(String(id), 'unknown-recipe'),
			sampleRecipe.replace('homepage', 'site'),
			sampleRecipe.replace('rent_click', 'custom'),
			sampleRecipe.replace('rent_click', 'yaml_load'),
			sampleRecipe.replace('homepage', 'console'),
		];
		const responses = await Promise.all(
			invalid.map((payload) => handlePageCounts(counter(payload), env))
		);
		expect(responses.every((response) => response.status === 400)).toBe(true);
		expect(events).toEqual([]);
	});
	test.each([{}, { 'Sec-GPC': '1' }, { DNT: '1' }] as Record<string, string>[])(
		'keeps only placement and counters with headers %o',
		async (headers) => {
			const { events, env } = capture();
			const replies = await Promise.all([
				handlePageCounts(counter(sample, headers), env),
				handlePageCounts(counter(sample, headers), env),
			]);
			expect(replies.map((reply) => reply.status)).toEqual([204, 204]);
			expect(await Promise.all(replies.map((reply) => reply.text()))).toEqual(['', '']);
			const [a, b] = events as { delivery: string; at: number }[];
			expect(a.delivery).not.toBe(b.delivery);
			expect(a.at % 60_000).toBe(0);
			expect(events[0]).toEqual({
				v: 1,
				kind: 'fit_count',
				rentAvailable: true,
				metrics: ['view', 'start'],
				placement: 'standalone',
				at: expect.any(Number),
				delivery: expect.any(String),
			});
		}
	);
	test.each([
		`&visit=${'a'.repeat(32)}`,
		'&start=1',
		'&metric=anything',
		'&metric=view',
		'&model=private',
		'&placement=homepage',
		'&delivery=abc',
		'&optedOut=1',
		'&rentAvailable=true',
	])('drops ambiguous or identifying data %s', async (extra) => {
		const { events, env } = capture();
		expect((await handlePageCounts(counter(sample + extra), env)).status).toBe(400);
		expect(events).toEqual([]);
	});
	test.each(['rent_estimate', 'rent_recipe'])(
		'accepts an initial %s activation',
		async (type) => {
			const { events, env } = capture();
			const metrics = [
				'view',
				'start',
				'handoff',
				'console',
				'rent_view',
				'rent_click',
				type,
			];
			const payload = `placement=homepage&metric=${metrics.join('&metric=')}`;
			expect((await handlePageCounts(counter(payload), env)).status).toBe(204);
			expect(events).toMatchObject([{ kind: 'fit_count', metrics, rentAvailable: true }]);
		}
	);
	test.each(['Cookie', 'Referer', 'Authorization', 'Origin'])(
		'rejects %s on a counter',
		async (key) => {
			const { events, env } = capture();
			expect(
				(await handlePageCounts(counter(sample, { [key]: 'private' }), env)).status
			).toBe(400);
			expect(events).toEqual([]);
		}
	);
	test.each([
		{ verifiedBotCategory: 'AI Crawler' },
		{ verifiedBotCategory: 'Search Engine Crawler' },
		{ botManagement: { verifiedBot: true } },
	])('ignores verified automation even with a browser user agent %#', async (cf) => {
		const { env, events } = capture();
		const headers = { 'User-Agent': 'Mozilla/5.0 (Android) Chrome/135 Mobile' };
		const tagged = request(input, headers);
		const fit = request(
			{
				kind: 'model_fit',
				placement: 'standalone',
				visit: 'a'.repeat(32),
				action: 'recipe_lookup',
			},
			headers
		);
		const responses = await Promise.all(
			[tagged, fit].map((req) => handleRentalAttribution(Object.assign(req, { cf }), env))
		);
		expect(responses.map((res) => res.status)).toEqual([204, 204]);
		expect(
			(await handlePageCounts(Object.assign(counter(sample, headers), { cf }), env)).status
		).toBe(204);
		expect(events).toEqual([]);
	});

	test('empty bot metadata and spoofed browser headers do not exclude a visitor', async () => {
		const { env, events } = capture();
		const cf = { verifiedBotCategory: '', botManagement: { verifiedBot: false } };
		const headers = { 'CF-Verified-Bot-Category': 'AI Crawler' };
		const res = await handleRentalAttribution(
			Object.assign(request(input, headers), { cf }),
			env
		);
		expect(res.status).toBe(200);
		await handlePageCounts(Object.assign(counter(sample, headers), { cf }), env);
		expect(events).toHaveLength(2);
	});
	test('never promotes opt-outs to attributable starts and honors rate limits', async () => {
		const { events, env } = capture();
		const fields = {
			kind: 'model_fit',
			placement: 'homepage',
			visit: 'a'.repeat(32),
			action: 'fit_1',
			start: '1',
		};
		await handleRentalAttribution(request(fields, { DNT: '1' }), env);
		await handleRentalAttribution(request(fields, { 'Sec-GPC': '1' }), env);
		expect(events).toEqual([]);
		expect((await handleRentalAttribution(request(fields), env)).status).toBe(204);
		expect(events).toMatchObject([{ kind: 'model_fit', start: expect.any(String) }]);
		expect(
			(await handleRentalAttribution(request({ ...fields, start: 'private' }), env)).status
		).toBe(400);
		env.ATTRIBUTION_LIMIT.limit = () => Promise.resolve({ success: false });
		expect((await handlePageCounts(counter(), env)).status).toBe(429);
		expect(events).toHaveLength(1);
	});
});

describe('website counters and inquiry confirmations', () => {
	test.each(['contact', 'investor'])(
		'counts an accepted %s message only after email service confirmation',
		async (kind) => {
			const { env, events } = capture();
			const tasks: Promise<unknown>[] = [];
			const ctx = { waitUntil: (p: Promise<unknown>) => tasks.push(p) };
			const url = `${origin}/api/${kind}-inquiry`;
			const body = {
				name: 'Private',
				email: 'test@example.com',
				intent: 'lead',
				message: 'private message',
				topic: 'compute',
			};
			const bindings = {
				...env,
				INQUIRY_DNS: mailResolver(),
				INQUIRY_RATE_LIMIT: { limit: () => Promise.resolve({ success: true }) },
				INQUIRY_EMAIL: { send: () => Promise.resolve({ messageId: '' }) },
			};
			const send = () =>
				worker.fetch(
					new Request(url, {
						method: 'POST',
						headers: { Origin: origin, 'Content-Type': 'application/json', DNT: '1' },
						body: JSON.stringify(body),
					}),
					bindings as never,
					ctx
				);
			expect((await send()).status).toBe(422);
			expect(tasks).toHaveLength(0);
			body.email = 'test@hotaisle.ai';
			expect((await send()).status).toBe(503);
			expect(tasks).toHaveLength(0);
			bindings.INQUIRY_EMAIL.send = () => Promise.resolve({ messageId: 'private-receipt' });
			expect((await send()).status).toBe(200);
			await Promise.all(tasks);
			expect(events).toEqual([
				{
					kind: 'site_count',
					v: 1,
					at: expect.any(Number),
					delivery: expect.any(String),
					placement: 'site',
					metrics: [`${kind}_accepted`],
				},
			]);
			bindings.ATTRIBUTION_QUEUE.send = () => Promise.reject(new Error('queue unavailable'));
			expect((await send()).status).toBe(200);
			await Promise.all(tasks);
			expect(events).toHaveLength(1);
		}
	);
	test.each(['investor_accepted', 'contact_accepted', 'view', 'unknown', 'contact@private.test'])(
		'does not accept %s from a page',
		async (metric) => {
			const { env, events } = capture();
			const body = new URLSearchParams({ placement: 'site', metric });
			const result = await handlePageCounts(
				new Request(origin + METRICS_PATH, {
					method: 'POST',
					headers: { Origin: origin, 'Content-Length': String(body.toString().length) },
					body,
				}),
				env
			);
			expect(result.status).toBe(400);
			expect(events).toEqual([]);
		}
	);
});

describe('rental attribution endpoint', () => {
	const fit = {
		kind: 'model_fit',
		visit: 'a'.repeat(32),
		placement: 'homepage',
		action: 'fit_4',
	};
	test.each(['rent_estimate', 'rent_recipe'])('accepts attributed %s', async (action) => {
		const { env, events } = capture();
		expect((await handleRentalAttribution(request({ ...fit, action }), env)).status).toBe(204);
		expect(events).toMatchObject([{ ...fit, action }]);
	});
	test.each(['homepage', 'standalone'])(
		'forwards only fixed calculator values on %s',
		async (placement) => {
			const { env, events } = capture();
			expect(
				(await handleRentalAttribution(request({ ...fit, placement }), env)).status
			).toBe(204);
			expect(events).toEqual([{ ...fit, placement, at: expect.any(Number), v: 1 }]);
		}
	);
	test.each([
		{ ...fit, action: 'rental_created' },
		{ ...fit, action: 'rent_view' },
		{ ...fit, action: 'rent_click' },
		{ ...fit, visit: 'private' },
		{ ...fit, action: 'fit_77' },
		{ ...fit, placement: 'https://example.com' },
		{ ...fit, input: 'private/model' },
	])('rejects unexpected calculator data %o', async (fields) => {
		const { env, events } = capture();
		expect((await handleRentalAttribution(request(fields), env)).status).toBe(400);
		expect(events).toEqual([]);
	});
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
