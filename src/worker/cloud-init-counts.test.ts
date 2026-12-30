import { expect, test } from 'bun:test';
import { cloudInitCatalog } from '@/lib/cloud-init-catalog.ts';
import { FIT_ORIGIN, modelCloudInitPath, recipeCloudInitPath } from '@/lib/fit-cloud-init.ts';
import { presetModel } from '@/lib/fit-models.ts';
import { RECIPES, recipeURL } from '@/lib/inference-recipes.ts';
import { DEFAULT_FIT_SETTINGS } from '@/lib/model-fit.ts';
import worker from '@/worker/index.ts';

const model = presetModel('Qwen/Qwen3-8B');
if (!model) {
	throw new Error('Missing test preset');
}
const preset =
	FIT_ORIGIN + modelCloudInitPath(model, { ...DEFAULT_FIT_SETTINGS, engine: 'sglang' });
const demo = recipeURL(RECIPES[0]);
const cluster = FIT_ORIGIN + recipeCloudInitPath('Qwen/Qwen3.8', 1);

function collect(status = 200) {
	const tasks: Promise<unknown>[] = [];
	const events: unknown[] = [];
	const env = {
		ASSETS: { fetch: () => Promise.resolve(new Response('#cloud-config', { status })) },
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
		'User-Agent': 'Go-http-client/2.0',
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
	const base = {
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
	expect(events).toEqual([
		base,
		base,
		{ ...base, file: 'omp' },
		{
			...base,
			file: 'node2',
			...cloudInitCatalog()['recipe:Qwen/Qwen3.8'],
		},
		{
			...base,
			file: 'private',
			recipe: `demo-${RECIPES[0].slug}`,
			model: RECIPES[0].model,
			engine: 'vLLM',
		},
	]);
	expect(new Set(events.map((event) => (event as { delivery: string }).delivery)).size).toBe(5);
	expect(JSON.stringify(events)).not.toContain('source=private');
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
