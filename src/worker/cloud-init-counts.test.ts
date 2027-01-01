import { expect, test } from 'bun:test';
import { SHA256 } from 'bun';
import { cloudInitCatalog } from '@/lib/cloud-init-catalog.ts';
import { FIT_ORIGIN, modelCloudInitPath, recipeCloudInitPath } from '@/lib/fit-cloud-init.ts';
import { presetModel } from '@/lib/fit-models.ts';
import { RECIPES } from '@/lib/inference-recipes.ts';
import { DEFAULT_FIT_SETTINGS } from '@/lib/model-fit.ts';
import worker from '@/worker/index.ts';

const model = presetModel('Qwen/Qwen3-8B');
if (!model) {
	throw new Error('Missing test preset');
}
const preset =
	FIT_ORIGIN + modelCloudInitPath(model, { ...DEFAULT_FIT_SETTINGS, engine: 'sglang' });
const demo = `${FIT_ORIGIN}/private-inference/${RECIPES[0].slug}.yaml`;
const cluster = FIT_ORIGIN + recipeCloudInitPath('Qwen/Qwen3.8', 1);

function collect(status = 200) {
	const tasks: Promise<unknown>[] = [];
	const events: unknown[] = [];
	const env = {
		ASSETS: {
			fetch: (_request: Request) =>
				Promise.resolve(new Response('#cloud-config', { status })),
		},
		ATTRIBUTION_QUEUE: {
			send: (event: unknown) => {
				events.push(event);
				return Promise.resolve();
			},
		},
	};
	const load = (url: string, init?: RequestInit) =>
		worker.fetch(new Request(url, init), env as never, {
			waitUntil: (task) => tasks.push(task),
		});
	return { tasks, events, load, env };
}

test('counts each successful YAML GET, including provisioning clients, without tracking the URL or caller', async () => {
	const { tasks, events, load } = collect();
	const headers = {
		'User-Agent': 'hotManager',
		'X-Content-SHA256': 'a'.repeat(64),
		Cookie: 'private',
		Referer: 'https://private.invalid/',
		'CF-Connecting-IP': '192.0.2.5',
	};
	const responses = await Promise.all([
		load(preset, { headers }),
		load(preset, { headers }),
		load(`${preset}&omp=1`),
		load(cluster),
		load(`${demo}?source=private`, { headers: { 'User-Agent': 'curl/8' } }),
	]);
	const texts = await Promise.all(responses.map((r) => r.text()));
	expect(texts.every((text) => text.startsWith('#cloud-config'))).toBe(true);
	await Promise.all(tasks);
	const hashes = texts.map((body) => SHA256.hash(body, 'hex'));
	expect(new Set(hashes).size).toBe(4);
	const base = {
		sha256: hashes[0],
		v: 1,
		kind: 'cloud_init_count',
		action: 'yaml_load',
		file: 'standard',
		delivery: expect.any(String),
		at: expect.any(Number),
		label: expect.any(String),
		testedAt: null,
		recipe: 'preset-sglang-bf16-qwen3-8b',
		model: 'Qwen/Qwen3-8B',
		engine: 'SGLang',
	};
	// Responses are hashed asynchronously, so queue messages can arrive out of order.
	const order = (event: unknown) => hashes.indexOf((event as { sha256: string }).sha256);
	expect(events.toSorted((a, b) => order(a) - order(b))).toEqual([
		base,
		base,
		{ ...base, file: 'omp', sha256: hashes[2] },
		{
			...base,
			file: 'node2',
			sha256: hashes[3],
			...cloudInitCatalog()['recipe:Qwen/Qwen3.8'],
		},
		{
			...base,
			file: 'private',
			sha256: hashes[4],
			recipe: `demo-${RECIPES[0].slug}`,
			model: RECIPES[0].model,
			engine: 'vLLM',
		},
	]);
	expect(new Set(events.map((event) => (event as { delivery: string }).delivery)).size).toBe(5);
	expect(JSON.stringify(events)).not.toContain('source=private');
});

test.each([
	['GET', '/private-inference', ''],
	['GET', '/private-inference', '/'],
	['GET', '/recipes', ''],
	['GET', '/recipes', '/'],
	['HEAD', '/recipes', ''],
	['HEAD', '/recipes', '/'],
])('serves %s %s boot URLs directly and counts only downloads %#', async (method, base, suffix) => {
	const { tasks, events, load, env } = collect();
	const query = `?sha256=${'a'.repeat(64)}&source=one%20two`;
	env.ASSETS.fetch = (request) => {
		expect(request.method).toBe(method);
		expect(request.url).toBe(`${demo}${query}`);
		return Promise.resolve(new Response(method === 'GET' ? '#cloud-config' : null));
	};
	const url = `${FIT_ORIGIN}${base}/${RECIPES[0].slug}.yaml${suffix}${query}`;
	const response = await load(url, { method });
	expect(response.status).toBe(200);
	expect(response.headers.has('Location')).toBe(false);
	expect(await response.text()).toBe(method === 'GET' ? '#cloud-config' : '');
	await Promise.all(tasks);
	const event = { file: 'private', recipe: `demo-${RECIPES[0].slug}` };
	expect(events).toMatchObject(method === 'GET' ? [event] : []);
});

test('skips HEAD, prefetch, unknown templates, invalid parameters and non-production hosts', async () => {
	const { tasks, events, load } = collect();
	await Promise.all([
		load(preset, { method: 'HEAD' }),
		load(demo, { method: 'HEAD' }),
		load(demo, { method: 'POST' }),
		load(preset, { headers: { 'Sec-Purpose': 'prefetch;prerender' } }),
		load(demo, { headers: { Purpose: 'prefetch' } }),
		load(`${FIT_ORIGIN}/private-inference/unlisted.yaml`),
		load(`${preset}&private=token`),
		load(preset.replace(FIT_ORIGIN, 'https://preview.invalid')),
		load(demo.replace('.yaml', '')),
	]);
	await Promise.all(tasks);
	expect(events).toEqual([]);
});

test('fingerprints exact public bytes without reading the delivered stream or trusting a caller', async () => {
	const { tasks, events, load, env } = collect();
	const body = '#cloud-config\r\n# 🚀\r\n';
	env.ASSETS.fetch = () => Promise.resolve(new Response(body));
	const response = await load(`${demo}?sha256=${'f'.repeat(64)}`);
	await Promise.all(tasks);
	expect(response.bodyUsed).toBe(false);
	expect(await response.text()).toBe(body);
	expect(events).toMatchObject([{ sha256: SHA256.hash(body, 'hex') }]);
	env.ASSETS.fetch = () => Promise.resolve(new Response('not YAML'));
	await load(demo);
	await Promise.all(tasks);
	expect(events).toHaveLength(1);
});

test.each([206, 404, 500])(
	'ignores unsuccessful or partial static responses (%i)',
	async (status) => {
		const { tasks, events, load } = collect(status);
		expect((await load(demo)).status).toBe(status);
		await Promise.all(tasks);
		expect(events).toEqual([]);
	}
);

test('queue failure cannot change a successful YAML delivery', async () => {
	const { tasks, load, env } = collect();
	env.ATTRIBUTION_QUEUE.send = () => Promise.reject(new Error('offline'));
	const normal = await worker.fetch(new Request(preset));
	expect(await (await load(preset)).text()).toEqual(await normal.text());
	expect(await (await load(demo)).text()).toBe('#cloud-config');
	await Promise.all(tasks);
});
