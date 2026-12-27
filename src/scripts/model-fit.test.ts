/// <reference types="bun-types" />

import { describe, expect, setSystemTime, test } from 'bun:test';
import { spawnSync, YAML } from 'bun';
import { DOMRect, Window } from 'happy-dom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ModelFit } from '@/components/ModelFit.tsx';
import sglang from '@/data/recipes/sglang.json';
import vllm from '@/data/recipes/vllm.json';
import type { ModelPage } from '@/lib/fit-catalog.ts';
import { MODEL_PAGES } from '@/lib/fit-catalog.ts';
import { CLOUD_INIT_PATH } from '@/lib/fit-cloud-init.ts';
import { MODEL_CHOICES } from '@/lib/fit-directory.ts';
import type { FitModel } from '@/lib/fit-models.ts';
import { FIT_MODELS, MODEL_LOOKUP_PATH } from '@/lib/fit-models.ts';
import { DEFAULT_FIT_SETTINGS, estimateFit, mi300xRental } from '@/lib/model-fit.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import {
	DEEPSEEK_MODEL,
	DEEPSEEK_TEMPLATE,
	QWEN3_MODEL,
	QWEN3_TEMPLATE,
	SGLANG_ROOT,
	VLLM_ORIGIN,
	vllmExample,
	WORLDFLOW_MODEL,
	WORLDFLOW_REPO,
	WORLDFLOW_TEMPLATE,
} from '@/lib/serving-recipes.ts';
import { METRICS_PATH } from '@/lib/site-counts.ts';
import { parameterPosition, renderParameters } from '@/scripts/command-parameters.ts';
import { initializeCopyCommandScript } from '@/scripts/copy-command.ts';
import { initializeFitAnalytics } from '@/scripts/fit-analytics.ts';
import { initializeModelFit } from '@/scripts/model-fit.ts';
import { prepareRentalLinks } from '@/scripts/rental-attribution.ts';
import { handleFitCloudInit } from '@/worker/fit-cloud-init.ts';
import type { HubFetch } from '@/worker/hugging-face.ts';
import type { ModelFitBindings } from '@/worker/model-fit.ts';
import { handleModelFit } from '@/worker/model-fit.ts';
import { ModelFitLimiter } from '@/worker/model-fit-limiter.ts';

const ORIGIN = 'https://hotaisle.xyz';
const CUSTOM = 'Qwen/Qwen3-4B';
const INKLING = 'thinkingmachines/Inkling-2-Small-MXFP8';
const RECIPE_URL = `https://recipes.vllm.ai/${INKLING}?hardware=mi300x`;
const SPECULATION =
	'{"method":"dspark","num_speculative_tokens":7,"draft_sample_method":"probabilistic"}';
const RECIPE = {
	hf_id: INKLING,
	hardware: 'mi300x',
	deploy_type: 'single_node',
	node_count: 1,
	docker_image: 'vllm/vllm-openai-rocm:nightly',
	selection: { hardware: 'mi300x', adjusted: [] },
	env: {},
	argv: [
		'vllm',
		'serve',
		INKLING,
		'--tensor-parallel-size',
		'8',
		'--max-num-seqs',
		'256',
		'--max-model-len',
		'131072',
		'--reasoning-parser',
		'inkling',
		'--speculative-config',
		SPECULATION,
	],
};
const SHA = '1cfa9a7208912126459214e8b04321603b3df60c';
const LAUNCH_OPTION = /(?<!\S)(?:--?[A-Za-z][\w.-]*|[A-Z][A-Z0-9_]*(?==))/gu;
const PINNED_MODEL = /--revision [0-9a-f]{40}\s/u;
const PINNED_CONTAINER = /--entrypoint \S+ \S+@sha256:[0-9a-f]{64}\s/u;
const META = {
	id: CUSTOM,
	sha: SHA,
	safetensors: { parameters: { BF16: 4_022_468_096 }, total: 4_022_468_096 },
};
const CONFIG = {
	architectures: ['Qwen3ForCausalLM'],
	num_hidden_layers: 36,
	num_attention_heads: 32,
	num_key_value_heads: 8,
	hidden_size: 2560,
	vocab_size: 151_936,
	head_dim: 128,
	max_position_embeddings: 40_960,
	tie_word_embeddings: true,
};

const HY_FLASH = 'tencent/Hy4.1-flash';
const HY_SOURCE = 'https://github.com/hotaisle/cloud-init-templates/tree/master/hy4-flash-bf16';
function flashHub(id: string): HubFetch {
	return (url) =>
		Promise.resolve(
			Response.json(
				url.includes('/raw/')
					? {
							architectures: ['HYV4FlashForConditionalGeneration'],
							vision_config: {},
							text_config: { kv_lora_rank: 512 },
						}
					: { id, sha: SHA, safetensors: { totalFileSize: 440_534_097_179 } }
			)
		);
}

const GLM = 'ginsongsong/GLM-5.2-FP8-PTPC';
const GLM_CONFIG = {
	architectures: ['GlmMoeDsaForCausalLM'],
	num_hidden_layers: 78,
	num_attention_heads: 64,
	num_key_value_heads: 64,
	hidden_size: 6144,
	vocab_size: 154_880,
	head_dim: 192,
	max_position_embeddings: 1_048_576,
	kv_lora_rank: 512,
	qk_rope_head_dim: 64,
	index_head_dim: 128,
	indexer_types: Array.from({ length: 78 }, (_, i) => (i < 3 || i % 4 === 2 ? 'full' : 'shared')),
	quantization_config: { quant_method: 'w8a8_fp8' },
};
const glmHub: HubFetch = (url) =>
	Promise.resolve(
		Response.json(
			url.includes('/raw/')
				? GLM_CONFIG
				: { id: GLM, sha: SHA, safetensors: { totalFileSize: 756_277_445_507 } }
		)
	);

const NEMO = 'mistralai/NemoChonk-Nano-95B-A7B-Preview';
const PARAMS = {
	dim: 3072,
	n_layers: 72,
	n_heads: 16,
	n_kv_heads: 1,
	head_dim: 256,
	vocab_size: 262_144,
	max_position_embeddings: 1_048_576,
	vision_encoder: { num_hidden_layers: 30 },
	hybrid_layer_pattern:
		'M-M-M*EMEMEM*EMEMEMEM*EMEMEMEM*EMEMEMEM*EMEMEMEM*EMEMEMEM*EMEMEM*EMEM-M-',
	dsa: { head_dim: 128, fp8_kv_cache: true, fp8_indexer: true },
	gdp: {
		n_qk_heads: 24,
		n_v_heads: 24,
		qk_head_dim: 128,
		v_head_dim: 64,
		conv_kernel_size: 4,
		num_householder: 3,
	},
	quantization: { qformat_weight: 'fp8_e4m3' },
	converted: { PackMxfp4RoutedExperts: true },
};
const SHARDS = [19_998_636_842, 19_978_548_978, 19_998_712_196, 3_314_684_526].map(
	(size, index) => ({
		rfilename: `consolidated-0000${index + 1}-of-00004.safetensors`,
		size,
	})
);

function nativeHub(params: Record<string, unknown>, siblings: readonly unknown[]): HubFetch {
	const meta = { id: NEMO, sha: SHA };
	return (url) => {
		if (url.endsWith(`/${SHA}/config.json`)) {
			return Promise.resolve(new Response(null, { status: 404 }));
		}
		if (url.endsWith(`/${SHA}/params.json`)) {
			return Promise.resolve(Response.json(params));
		}
		if (url.includes(`/revision/${SHA}?`)) {
			return Promise.resolve(Response.json({ ...meta, siblings }));
		}
		return Promise.resolve(Response.json(meta));
	};
}

function request(data: unknown, origin = ORIGIN) {
	return new Request(`${ORIGIN}${MODEL_LOOKUP_PATH}`, {
		method: 'POST',
		body: JSON.stringify(data),
		headers: { 'content-type': 'application/json', origin, 'CF-Connecting-IP': '192.0.2.20' },
	});
}

function lookupBindings(): ModelFitBindings {
	const limits = new Map<string, ModelFitLimiter>();
	return {
		MODEL_FIT_LIMITS: {
			getByName: (key) => {
				const existing = limits.get(key);
				if (existing) {
					return existing;
				}
				const buckets = new Map<string, number[]>();
				let alarm: number | null = null;
				const limiter = new ModelFitLimiter({
					storage: {
						deleteAll: () => Promise.resolve(buckets.clear()),
						getAlarm: () => Promise.resolve(alarm),
						kv: {
							get: (action) => buckets.get(action),
							put: (action, times) => buckets.set(action, times),
						},
						setAlarm: (time) => {
							alarm = time;
							return Promise.resolve();
						},
					},
				});
				limits.set(key, limiter);
				return limiter;
			},
		},
	};
}

const hub: HubFetch = (url, options) => {
	expect(options.redirect).toBe('manual');
	expect(options.signal).toBeDefined();
	if (url === `https://huggingface.co/api/models/${CUSTOM}?expand=safetensors&expand=sha`) {
		return Promise.resolve(Response.json(META));
	}
	expect(url).toBe(`https://huggingface.co/${CUSTOM}/raw/${SHA}/config.json`);
	return Promise.resolve(Response.json(CONFIG));
};

describe('Model fit Worker', () => {
	test('does not follow a redirect from the model registry', async () => {
		const env = lookupBindings();
		const urls: string[] = [];
		const redirect: HubFetch = (url, options) => {
			expect(options.redirect).toBe('manual');
			urls.push(url);
			return Promise.resolve(Response.redirect('https://example.org/other', 302));
		};
		const response = await handleModelFit(request({ model: CUSTOM }), env, redirect);
		expect(response.status).toBe(503);
		expect(urls).toHaveLength(1);
	});

	test.each([{ model: 'https://example.org/a/b' }, { model: CUSTOM, excess: 'x'.repeat(3000) }])(
		'rejects invalid or oversized model lookups %#',
		async (body) => {
			const response = await handleModelFit(request(body), lookupBindings(), hub);
			expect(response.status).toBe(400);
		}
	);

	test('limits concurrent lookups by IP and expires attempts individually', async () => {
		const env = lookupBindings();
		const lookup = () => handleModelFit(request({ model: CUSTOM }), env, hub);
		const start = Date.now();
		try {
			setSystemTime(start);
			expect((await lookup()).status).toBe(200);
			setSystemTime(start + 30_000);
			const remaining = await Promise.all(Array.from({ length: 19 }, lookup));
			for (const response of remaining) {
				expect(response.status).toBe(200);
			}
			expect((await lookup()).status).toBe(429);
			const other = request({ model: CUSTOM });
			other.headers.set('CF-Connecting-IP', '192.0.2.21');
			expect((await handleModelFit(other, env, hub)).status).toBe(200);
			setSystemTime(start + 60_000);
			expect((await lookup()).status).toBe(200);
			expect((await lookup()).status).toBe(429);
		} finally {
			setSystemTime();
		}
	});

	test('rejects cross-origin requests, GETs and lookups without a limiter', async () => {
		const env = lookupBindings();
		const body = { model: CUSTOM };
		const foreign = request(body, 'https://example.org');
		expect((await handleModelFit(foreign, env)).status).toBe(403);
		const get = new Request(`${ORIGIN}${MODEL_LOOKUP_PATH}`);
		expect((await handleModelFit(get, env)).status).toBe(405);
		expect((await handleModelFit(request(body))).status).toBe(503);
		expect((await handleModelFit(request(body), {})).status).toBe(503);
	});

	test('does not send checkpoint-only data to a calculator expecting parameter counts', async () => {
		const env = lookupBindings();
		const response = await handleModelFit(
			request({ model: NEMO }),
			env,
			nativeHub(PARAMS, SHARDS)
		);
		expect(response.status).toBe(422);
		expect(await response.json()).toEqual({ error: expect.stringContaining('Refresh') });

		const standard = await handleModelFit(request({ model: CUSTOM }), env, hub);
		expect(await standard.json()).toMatchObject({
			model: { parameters: META.safetensors.total },
		});
	});

	test.each([
		{ model: 'zai-org/GLM-5.2-FP8', method: 'fp8', supported: true },
		{ model: 'other/GLM-5.2-FP8', method: 'fp8', supported: false },
		{ model: GLM, method: 'fp8', supported: false },
		{ model: 'zai-org/GLM-5.2-FP8', method: 'w8a8_fp8', supported: false },
	])('checks $model with $method for SGLang', async ({ model, method, supported }) => {
		const env = lookupBindings();
		const lookup: HubFetch = (url) =>
			Promise.resolve(
				Response.json(
					url.includes('/raw/')
						? { ...GLM_CONFIG, quantization_config: { quant_method: method } }
						: { id: model, sha: SHA, safetensors: { totalFileSize: 756_277_445_507 } }
				)
			);
		const response = await handleModelFit(
			request({ model, supportsCheckpoints: true, supportsMla: true }),
			env,
			lookup
		);
		expect(response.status).toBe(200);
		const { model: loaded } = (await response.json()) as { model: FitModel };
		const { command } = estimateFit(loaded, {
			...DEFAULT_FIT_SETTINGS,
			engine: 'sglang',
			precision: 'fp8',
		});
		if (!supported) {
			expect(command).toBe('');
			return;
		}
		expect(command).toContain(`--model-path ${model}`);
		expect(command).toContain('--dsa-prefill-backend tilelang');
		expect(command).not.toContain('--quantization');
		expect(command).not.toContain('SGLANG_USE_AITER_FP8_PER_TOKEN');
	});

	test('does not send a replicated GLM cache to a calculator expecting standard KV heads', async () => {
		const response = await handleModelFit(
			request({ model: GLM, supportsCheckpoints: true }),
			lookupBindings(),
			glmHub
		);
		expect(response.status).toBe(422);
		expect(await response.json()).toEqual({ error: expect.stringContaining('Refresh') });
	});

	test.each([
		{ quant_method: 'awq', bits: 4, precision: 'AWQ · 4 bit' },
		{ quant_method: 'gptq', bits: 4, precision: 'GPTQ · 4 bit' },
		{ quant_method: 'fp8', bits: 8, precision: 'FP8' },
	])(
		'uses stored bytes instead of packed element counts for $quant_method',
		async ({ precision, ...quantization }) => {
			const env = lookupBindings();
			const meta = {
				...META,
				safetensors: {
					parameters: { I32: 3_633_315_840, BF16: 389_152_256 },
					total: 4_022_468_096,
					totalFileSize: 2_666_027_672,
				},
			};
			const lookup: HubFetch = (url) =>
				Promise.resolve(
					Response.json(
						url.includes('/raw/')
							? { ...CONFIG, quantization_config: quantization }
							: meta
					)
				);
			const response = await handleModelFit(
				request({ model: CUSTOM, supportsCheckpoints: true }),
				env,
				lookup
			);
			expect(await response.json()).toMatchObject({
				model: { checkpoint: { bytes: 2_666_027_672, precision } },
			});
		}
	);

	test('reads a native Mistral text config with a single weight file', async () => {
		const lookup = nativeHub(
			{
				dim: 4096,
				n_heads: 32,
				n_kv_heads: 8,
				n_layers: 32,
				vocab_size: 32_000,
				max_seq_len: 32_768,
			},
			[{ rfilename: 'consolidated.safetensors', size: 14_000_000_000 }]
		);
		const response = await handleModelFit(
			request({ model: NEMO, supportsCheckpoints: true }),
			lookupBindings(),
			lookup
		);
		expect(await response.json()).toMatchObject({
			model: {
				headDim: 128,
				kvHeads: 8,
				maxContext: 32_768,
				checkpoint: { bytes: 14_000_000_000 },
			},
		});
	});

	test.each([
		{ siblings: SHARDS.slice(1) },
		{ siblings: [...SHARDS.slice(1), SHARDS[1]] },
		{ siblings: [{ ...SHARDS[0], size: -1 }, ...SHARDS.slice(1)] },
		{
			siblings: [
				{ rfilename: 'consolidated-00001-of-00003.safetensors', size: 1024 },
				...SHARDS.slice(1),
			],
		},
		{ siblings: [{ rfilename: 'adapter_model.safetensors', size: 1024 }] },
	])('rejects incomplete or inconsistent weight sets %#', async ({ siblings }) => {
		const response = await handleModelFit(
			request({ model: NEMO }),
			lookupBindings(),
			nativeHub(PARAMS, siblings)
		);
		expect(response.status).toBe(422);
		expect(await response.json()).toMatchObject({
			error: expect.stringContaining('complete set of safetensors'),
		});
	});

	test('keeps weights-only results out of calculators expecting a cache layout', async () => {
		const response = await handleModelFit(
			request({ model: HY_FLASH, supportsCheckpoints: true, supportsMla: true }),
			lookupBindings(),
			flashHub(HY_FLASH)
		);
		expect(response.status).toBe(422);
		expect(await response.json()).toEqual({ error: expect.stringContaining('Refresh') });
	});

	test.each([
		{ architectures: ['OtherForCausalLM'] },
		{ kv_lora_rank: 512 },
		{ vision_config: {} },
	])('counts pinned weight shards without assuming a text cache %#', async (layout) => {
		const lookup: HubFetch = (url) => {
			if (url.includes('/raw/')) {
				return Promise.resolve(Response.json({ ...CONFIG, ...layout }));
			}
			if (url.includes(`/revision/${SHA}?`)) {
				const siblings = [
					{ rfilename: 'model-00001-of-00002.safetensors', size: 5_000_000_000 },
					{ rfilename: 'model-00002-of-00002.safetensors', size: 3_045_000_000 },
				];
				return Promise.resolve(Response.json({ ...META, siblings }));
			}
			return Promise.resolve(Response.json(META));
		};
		const response = await handleModelFit(
			request({ model: CUSTOM, supportsWeightsOnly: true }),
			lookupBindings(),
			lookup
		);
		expect(await response.json()).toEqual({
			model: { id: CUSTOM, revision: SHA, weightBytes: 8_045_000_000 },
		});
	});

	test.each([
		{ bad: { num_key_value_heads: 7 }, reason: 'attention cache' },
		{ bad: { ...GLM_CONFIG, kv_lora_rank: 0 }, reason: 'attention cache' },
		{ bad: { ...GLM_CONFIG, qk_rope_head_dim: null }, reason: 'attention cache' },
		{ bad: { ...GLM_CONFIG, index_head_dim: 64 }, reason: 'attention cache' },
		{ bad: { ...GLM_CONFIG, indexer_types: ['full'] }, reason: 'attention cache' },
		{
			bad: { ...GLM_CONFIG, indexer_types: new Array(78).fill('shared') },
			reason: 'attention cache',
		},
		{ bad: { hidden_size: -2 }, reason: 'dimensions' },
		{ bad: { max_position_embeddings: null }, reason: 'context length' },
		{ bad: { hybrid_layer_pattern: 'M*' }, reason: 'attention cache' },
	])('explains unsupported Hugging Face configurations %#', async ({ bad, reason }) => {
		const lookup: HubFetch = (url) =>
			Promise.resolve(Response.json(url.includes('/raw/') ? { ...CONFIG, ...bad } : META));
		const response = await handleModelFit(request({ model: CUSTOM }), lookupBindings(), lookup);
		expect(response.status).toBe(422);
		expect(await response.json()).toMatchObject({ error: expect.stringContaining(reason) });
	});

	test.each([
		{ status: 401, reason: 'access' },
		{ status: 403, reason: 'access' },
		{ status: 404, reason: 'config.json or params.json' },
	])(
		'distinguishes missing configurations from denied access ($status)',
		async ({ status, reason }) => {
			const lookup: HubFetch = (url) =>
				Promise.resolve(
					url.includes('/raw/')
						? new Response('private details', { status })
						: Response.json(META)
				);
			const response = await handleModelFit(
				request({ model: CUSTOM }),
				lookupBindings(),
				lookup
			);
			expect(response.status).toBe(422);
			const text = await response.text();
			expect(text).toContain(reason);
			expect(text).not.toContain('private details');
		}
	);
});

function modelChoice(value: string) {
	const choice = MODEL_CHOICES.find((entry) => entry.value === value);
	if (!choice) {
		throw new Error(`Missing model choice for ${value}`);
	}
	return choice;
}

function page(hubFetch: HubFetch = hub, standalone = true, suffix = '', guide?: ModelPage) {
	const path = guide?.url ?? '/will-it-fit';
	const site = new Window({ url: standalone ? `${ORIGIN}${path}${suffix}` : `${ORIGIN}/` });
	const actions: Record<string, string>[] = [];
	const metrics: string[] = [];
	const counts: RequestInit[] = [];
	const events: Record<string, string>[] = [];
	Object.defineProperty(site.navigator, 'webdriver', { value: false });
	const doc = site.document as unknown as Document;
	const env = lookupBindings();
	const calls: string[] = [];
	Object.assign(site, {
		gtag: (_command: string, name: string, fields: Record<string, string>) => {
			events.push({ name, ...fields });
		},
		fetch: (url: string, init: RequestInit) => {
			if (url === METRICS_PATH) {
				const params = new URLSearchParams(String(init.body));
				counts.push(init);
				metrics.push(...params.getAll('metric'));
				return Promise.resolve(new Response(null, { status: 204 }));
			}
			if (url === '/api/attribution') {
				actions.push(Object.fromEntries(new URLSearchParams(String(init.body))));
				return Promise.resolve(new Response(null, { status: 204 }));
			}
			calls.push(url);
			const lookup = new Request(url, init);
			lookup.headers.set('Origin', ORIGIN);
			return handleModelFit(lookup, env, hubFetch);
		},
	});
	doc.body.innerHTML = renderToStaticMarkup(createElement(ModelFit, { standalone, guide }));
	initializeModelFit(doc);
	initializeModelFit(doc);
	const field = (id: string) => {
		const node = doc.querySelector<HTMLInputElement>(`#fit-${id}`);
		if (!node) {
			throw new Error(`missing ${id}`);
		}
		return node;
	};
	const change = (id: string, value: string, event = 'input') => {
		const choice = id === 'model' && event === 'change' ? modelChoice(value) : undefined;
		const input = field(id);
		input.value = choice?.label ?? value;
		input.dispatchEvent(
			new site.Event(choice ? 'input' : event, { bubbles: true }) as unknown as Event
		);
		if (choice) {
			const option = doc.querySelector<HTMLElement>(`[id="fit-option-${choice.id}"]`);
			if (!option || option.hidden) {
				throw new Error(`No search result for ${value}`);
			}
			option.click();
		}
	};
	const submit = () =>
		field('lookup').dispatchEvent(
			new site.Event('submit', { cancelable: true }) as unknown as Event
		);
	const settled = () => {
		const node = site.document.querySelector('#fit-lookup-status');
		if (!node) {
			throw new Error('missing lookup status');
		}
		const { promise, resolve } = Promise.withResolvers<void>();
		const observer = new site.MutationObserver(() => {
			if (!node.textContent?.endsWith('…')) {
				observer.disconnect();
				resolve();
			}
		});
		observer.observe(node, { childList: true });
		return promise;
	};
	return { field, calls, site, change, submit, settled, events, actions, doc, metrics, counts };
}

function helpTarget(trigger?: HTMLButtonElement) {
	const id = trigger?.getAttribute('popovertarget');
	return id ? trigger?.ownerDocument.querySelector(`#${id}`) : null;
}

function parameterHelp(code: HTMLElement, option: string) {
	return helpTarget(
		Array.from(code.querySelectorAll('button')).find((button) => button.textContent === option)
	);
}

async function waitForReference(site: Window) {
	const { document } = site;
	const pending = () => document.querySelector('[popover] [aria-busy="true"]');
	if (!pending()) {
		return;
	}
	const { promise, resolve } = Promise.withResolvers<void>();
	const observer = new site.MutationObserver(() => {
		if (!pending()) {
			observer.disconnect();
			resolve();
		}
	});
	observer.observe(document.body, {
		attributes: true,
		attributeFilter: ['aria-busy'],
		subtree: true,
	});
	await promise;
}

function expectParameterHelp(code: HTMLElement) {
	const explained = new Set<string>();
	for (const button of code.querySelectorAll('button')) {
		const help = helpTarget(button);
		const description = help?.querySelector('p')?.textContent;
		if (
			description &&
			!description.startsWith('Not verified') &&
			!help?.querySelector('[aria-busy]') &&
			!description.startsWith('Couldn’t load') &&
			help?.querySelector('a[href]')
		) {
			explained.add(button.textContent.split(' ', 1)[0]);
		}
	}
	const options = code.textContent.match(LAUNCH_OPTION) ?? [];
	expect(options.filter((option) => !explained.has(option))).toEqual([]);
}

describe('Will it fit? parameter help placement', () => {
	const viewport = { clientWidth: 1223, clientHeight: 1213 };
	const hint = new DOMRect(0, 0, 352, 146);
	for (const scroll of [0, 600, 740]) {
		test(`--revision help stays beside the flag after scrolling ${scroll}px`, () => {
			const command = new DOMRect(455, 747 - scroll, 632, 244);
			const flag = new DOMRect(486, 895 - scroll, 84, 20);
			const { left, top } = parameterPosition(flag, command, hint, viewport);
			expect(left).toBeGreaterThan(0);
			expect(left + hint.width).toBeLessThan(command.left);
			expect(top).toBeGreaterThan(0);
			expect(top).toBeLessThan(flag.top);
			expect(top + hint.height).toBeGreaterThan(flag.bottom);
		});
	}

	test('--port help sits below the last line when there is room', () => {
		const command = new DOMRect(455, 747, 632, 244);
		const flag = new DOMRect(640, 955, 50, 20);
		const { left, top } = parameterPosition(flag, command, hint, viewport);
		expect(top).toBeGreaterThan(command.bottom);
		expect(top + hint.height).toBeLessThan(viewport.clientHeight);
		expect(left).toBeLessThan(flag.left);
		expect(left + hint.width).toBeGreaterThan(flag.right);
	});

	test('a tall command on a phone leaves the active line visible', () => {
		const phone = { clientWidth: 390, clientHeight: 750 };
		const command = new DOMRect(16, -300, 358, 1300);
		for (const y of [120, 650]) {
			const flag = new DOMRect(30, y, 84, 20);
			const { left, top } = parameterPosition(flag, command, hint, phone);
			expect(left).toBeGreaterThan(0);
			expect(left + hint.width).toBeLessThan(phone.clientWidth);
			expect(top).toBeGreaterThan(0);
			expect(top + hint.height).toBeLessThan(phone.clientHeight);
			expect(top > flag.bottom || top + hint.height < flag.top).toBe(true);
		}
	});
});

describe('Will it fit? command parameters', () => {
	test('links vLLM options to the exact heading for their spelling and release', async () => {
		const { site, field, doc } = page();
		try {
			const code = field('command');
			const hints = doc.createElement('div');
			hints.id = 'vllm-references';
			doc.body.append(hints);
			const stable = 'https://docs.vllm.ai/en/stable/cli/serve/';
			const links = {
				'org/model': `${stable}#-model`,
				'--attention-backend': `${stable}#-attention-backend`,
				'-tp': `${stable}#-tensor-parallel-size-tp`,
				'--max_model_len': `${stable}#-max-model-len`,
				'--disable-prefix-caching': `${stable}#-enable-prefix-caching-disable-prefix-caching`,
				'--compilation-config.mode': `${stable}#-compilation-config-cc`,
				'--api-server-count': `${stable}#-api-server-count-asc`,
				'--disable-cascade-attn':
					'https://docs.vllm.ai/en/v0.12.0/cli/serve/#-disable-cascade-attn-no-disable-cascade-attn',
				'--max-seq-len-to-capture':
					'https://docs.vllm.ai/en/v0.10.2/cli/serve.html#-max-seq-len-to-capture',
				'--ring':
					'https://docs.vllm.ai/projects/vllm-omni/en/latest/cli/serve/#-ring-ring-degree',
			};
			renderParameters(code, hints, `vllm serve ${Object.keys(links).join(' ')}`, 'vLLM');
			await waitForReference(site);
			for (const [option, href] of Object.entries(links)) {
				expect(parameterHelp(code, option)?.querySelector('a')?.href).toBe(href);
			}
		} finally {
			await site.happyDOM.close();
		}
	});

	for (const { engine, command, links } of [
		{
			engine: 'SGLang',
			command:
				'docker run --device /dev/kfd -e SGLANG_USE_AITER=1 --entrypoint python3 image -m sglang.launch_server --tp-size 2 --attention-backend triton',
			links: {
				'--device': 'https://docs.docker.com/reference/cli/docker/container/run/#device',
				'-e': 'https://docs.docker.com/reference/cli/docker/container/run/#env',
				SGLANG_USE_AITER:
					'https://docs.sglang.io/docs/references/environment_variables#model-specific-options:~:text=SGLANG_USE_AITER',
				'--entrypoint': 'https://docs.docker.com/engine/containers/run/#default-entrypoint',
				'-m': 'https://docs.python.org/3/using/cmdline.html#cmdoption-m',
				'--tp-size':
					'https://docs.sglang.io/docs/advanced_features/server_arguments#runtime-options:~:text=--tensor-parallel-size',
				'--attention-backend':
					'https://docs.sglang.io/docs/advanced_features/server_arguments#kernel-backends-attention-sampling-grammar-gemm:~:text=--attention-backend',
			},
		},
		{
			engine: 'vLLM',
			command: 'HF_HOME=/models VLLM_ROCM_USE_AITER=1 vllm serve org/model',
			links: {
				HF_HOME:
					'https://huggingface.co/docs/huggingface_hub/package_reference/environment_variables#hfhome',
				VLLM_ROCM_USE_AITER:
					'https://docs.vllm.ai/en/v0.36.0/configuration/env_vars/#__codelineno-0-772',
			},
		},
		{
			engine: 'vLLM Router',
			command: 'vllm-router --port 30000',
			links: {
				'--port':
					'https://github.com/vllm-project/router/blob/45bfdfb88a7cff983f083f1ff7949bb6eace1a77/docs/cli_reference.md?plain=1#L52',
			},
		},
		{
			engine: 'curl',
			command: 'curl --connect-timeout 5 localhost:8000/v1/models',
			links: { '--connect-timeout': 'https://curl.se/docs/manpage.html#--connect-timeout' },
		},
	] as const) {
		test(`links each part of a ${engine} command to its own reference`, async () => {
			const { site, field, doc } = page();
			try {
				const code = field('command');
				const hints = doc.createElement('div');
				hints.id = 'command-references';
				doc.body.append(hints);
				renderParameters(code, hints, command, engine);
				await waitForReference(site);
				for (const [option, url] of Object.entries(links)) {
					expect(parameterHelp(code, option)?.querySelector('a')?.href).toBe(url);
				}
			} finally {
				await site.happyDOM.close();
			}
		});
	}

	for (const { engine, options } of [
		{
			engine: 'vLLM',
			options: {
				'--enable-request-id-headers': 'X-Request-Id',
				'--disable-request-id-headers': 'Sets --enable-request-id-headers to false',
				'--disable-fastapi-docs': 'Swagger UI',
				'--headless-client-handshake-address': 'Rust frontend',
				'--max-cudagraph-capture-size': 'Deprecated with model runner V2',
				'--ir-op-priority': 'Deprecated. Sets which kernel implementations',
				'--disable-prefix-caching': 'prefix',
				'--allow-deprecated-quantization': 'quantization',
			},
		},
		{
			engine: 'SGLang',
			options: {
				'--enable-cache-report': 'usage.prompt_tokens_details',
				'--soft-watchdog-timeout': 'dump information',
				'--enable-metrics': 'Prometheus',
				'--dp-size': 'data-parallel replicas',
				'--num-continuous-decode-steps': 'Deprecated. Has no effect.',
				'--enable-shared-experts-attn-tp': '--shared-experts-tp-size',
				'--forward-pass-metrics-ipc-name': 'IPC endpoint',
				'--forward-pass-metrics-worker-id': 'distinguish workers',
			},
		},
	] as const) {
		test(`explains ${engine} reference flags, reversals and deprecations without changing the command`, async () => {
			const { site, field, doc } = page();
			try {
				const code = field('command');
				const hints = doc.createElement('div');
				hints.id = 'external-options';
				doc.body.append(hints);
				const command = Object.keys(options).join(' ');
				renderParameters(code, hints, command, engine);
				await waitForReference(site);
				expect(code.textContent).toBe(command);
				for (const [name, expected] of Object.entries(options)) {
					const hint = parameterHelp(code, name);
					expect(hint?.querySelector('p')?.textContent).toContain(expected);
					expect(hint?.querySelector('a')?.hostname).toBe(
						engine === 'SGLang' ? 'docs.sglang.io' : 'docs.vllm.ai'
					);
				}
				if (engine === 'vLLM') {
					expect(
						parameterHelp(code, '--disable-prefix-caching')?.textContent
					).not.toContain('Sets --enable-prefix-caching');
					expect(
						parameterHelp(code, '--allow-deprecated-quantization')?.querySelector('p')
							?.textContent
					).not.toStartWith('Deprecated');
				}
			} finally {
				await site.happyDOM.close();
			}
		});
	}

	test('explains SGLang aliases and memory limits without adding help to the copied command', async () => {
		const { site, field, doc, change } = page();
		try {
			initializeCopyCommandScript(doc);
			change('context', '32768');
			field('sglang').click();
			const code = field('command');
			expectParameterHelp(code);
			const tensor = parameterHelp(code, '--tp-size');
			expect(tensor?.textContent).toContain('--tensor-parallel-size');
			expect(tensor?.textContent).toContain('GPUs');
			expect(tensor?.querySelector('a')?.hostname).toBe('docs.sglang.io');
			expect(parameterHelp(code, '--context-length')?.textContent).toContain(
				'prompt and generated tokens'
			);
			expect(code.textContent).toContain('--tp-size 2');
			field('command-copy').click();
			expect(await site.navigator.clipboard.readText()).toBe(code.textContent);
			field('vllm').click();
			expect(parameterHelp(code, '--tp-size')).toBeNull();
			expect(
				parameterHelp(code, '--tensor-parallel-size')?.querySelector('a')?.hostname
			).toBe('docs.vllm.ai');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('handles external aliases, obsolete and unknown flags without interpreting quoted values', async () => {
		const payload = JSON.stringify({ label: "don't parse --headless or <img src=x>" });
		const argv = [
			'vllm',
			'serve',
			INKLING,
			'-tp',
			'2',
			'--max_model_len=4096',
			'--additional-config',
			payload,
			'--disable-cascade-attn',
			'--future-switch',
		];
		const { site, field, change, submit, settled } = page(() =>
			Promise.resolve(Response.json({ ...RECIPE, argv }))
		);
		try {
			field('paste').click();
			change('repo', RECIPE_URL);
			submit();
			await settled();
			const code = field('serve');
			expect(parameterHelp(code, '-tp')?.textContent).toContain('--tensor-parallel-size');
			expect(parameterHelp(code, '--max_model_len')?.textContent).toContain(
				'--max-model-len'
			);
			expect(parameterHelp(code, '--disable-cascade-attn')?.textContent).toContain(
				'no longer accepted'
			);
			await waitForReference(site);
			expect(parameterHelp(code, '--future-switch')?.textContent).toContain('Not verified');
			expect(parameterHelp(code, '--future-switch')?.querySelector('a[href]')).toBeNull();
			expect(parameterHelp(code, '--headless')).toBeNull();
			expect(code.querySelector('img')).toBeNull();
			expect(code.textContent).toContain('--headless or <img src=x>');
			expect(field('serve-copy').dataset.copyCommandText).toBe(code.textContent);
		} finally {
			await site.happyDOM.close();
		}
	});
});

describe('Will it fit? model search', () => {
	test('matches a full checkpoint ID and an engine or estimate without requesting anything while typing', async () => {
		const { field, change, calls, site } = page();
		try {
			const input = field('model');
			input.focus();
			change('model', 'QWEN/Qwen3-8b estimate');
			expect(input.getAttribute('aria-activedescendant')).toBe('fit-option-qwen3-8b');
			expect(site.location.search).toBe('');
			input.dispatchEvent(
				new site.KeyboardEvent('keydown', { key: 'Enter' }) as unknown as Event
			);
			expect(input.getAttribute('aria-expanded')).toBe('false');
			expect(field('name').textContent).toBe('Qwen/Qwen3-8B');
			expect(site.location.search).toBe('?model=qwen3-8b');
			expect(calls).toHaveLength(0);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('navigates only matching models and restores the previous choice when a search is canceled', async () => {
		const { field, change, calls, doc, site } = page();
		try {
			const input = field('model');
			const selected = input.value;
			const press = (key: string) =>
				input.dispatchEvent(new site.KeyboardEvent('keydown', { key }) as unknown as Event);
			input.focus();
			change('model', 'qwen3 SGLang');
			const results = doc.querySelectorAll('[role="option"]:not([hidden])');
			expect(results[1].textContent).toContain('SGLang');
			press('ArrowDown');
			expect(input.getAttribute('aria-activedescendant')).toBe(results[1].id);
			press('ArrowUp');
			expect(input.getAttribute('aria-activedescendant')).toBe(results[0].id);
			change('model', 'nonexistent checkpoint');
			expect(field('model-options').hidden).toBe(true);
			expect(input.hasAttribute('aria-activedescendant')).toBe(false);
			press('Enter');
			press('Escape');
			expect(field('model-popup').hidden).toBe(true);
			expect(input.value).toBe(selected);
			expect(site.location.search).toBe('');
			expect(calls).toHaveLength(0);
		} finally {
			await site.happyDOM.close();
		}
	});
});

describe('Will it fit? model links', () => {
	test.each(MODEL_PAGES)('opens $slug on its own checkpoint without a lookup', async (guide) => {
		const { field, doc, calls, site, change } = page(undefined, true, '', guide);
		try {
			const { checkpoint, estimate, recipes } = guide;
			expect(field('name').textContent).toBe(checkpoint);
			expect(field('name').getAttribute('href')).toBe(`https://huggingface.co/${checkpoint}`);
			expect(field('model').value).toBe(
				modelChoice(estimate ? checkpoint : recipes[0].selection).label
			);
			expect(field('estimate').hidden).toBe(!estimate);
			expect(field('recipe').hidden).toBe(!!estimate);
			if (estimate) {
				expect(field('command').textContent).toBe(estimate.command);
				expectParameterHelp(field('command'));
				expectParameterHelp(field('check'));
				const total = field('total').textContent;
				change('sequences', '32');
				expect(field('total').textContent).not.toBe(total);
			}
			for (const { recipe, selection } of recipes) {
				if (selection !== field('repo').value) {
					const option = Array.from(
						doc.querySelectorAll<HTMLInputElement>('input[name="configuration"]')
					).find((input) => input.value === selection);
					expect(option).toBeDefined();
					option?.click();
				}
				expect(field('recipe').hidden).toBe(false);
				expect(field('serve').textContent).toBe(recipe.commands[0]);
				expect(field('verify').textContent).toBe(recipe.checkCommand);
				expectParameterHelp(field('serve'));
				expectParameterHelp(field('verify'));
				if (new URL(selection).hash) {
					expect(field('cloud-init').hidden).toBe(true);
				}
				if (recipe.commands.length > 1) {
					change('node', '1', 'change');
					expect(field('serve').textContent).toBe(recipe.commands[1]);
					expectParameterHelp(field('serve'));
				}
			}
			expect(calls).toHaveLength(0);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('switches away from a guide and back without mixing checkpoints or settings', async () => {
		const guide = MODEL_PAGES.find(({ slug }) => slug === 'qwen3-coder-30b-a3b-instruct');
		if (!guide) {
			throw new Error('Missing Qwen3 Coder guide');
		}
		const { field, site, change } = page(undefined, true, '', guide);
		try {
			change('sequences', '8');
			change('model', guide.recipes[0].selection, 'change');
			expect(field('settings').hidden).toBe(true);
			change('model', 'Qwen/Qwen3-8B', 'change');
			expect(field('heading').textContent).toBe('Qwen3-8B');
			expect(field('configuration').hidden).toBe(true);
			expect(field('command').textContent).toContain('Qwen/Qwen3-8B');
			change('model', guide.checkpoint, 'change');
			expect(field('configuration').hidden).toBe(false);
			expect(field('estimate-option').checked).toBe(true);
			expect(field('command').textContent).toContain(guide.checkpoint);
			expect(field('command').textContent).toContain('--max-num-seqs 8');
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([
		['Qwen/Qwen3-8B', 'Qwen/Qwen3-8B', 0, 'qwen3-8b'],
		[QWEN3_TEMPLATE, QWEN3_MODEL, 1, 'vllm-qwen3-30b-a3b'],
		[DEEPSEEK_TEMPLATE, DEEPSEEK_MODEL, 1, 'sglang-deepseek-r1-0528-aiter'],
		[WORLDFLOW_TEMPLATE, WORLDFLOW_MODEL, 1, 'pytorch-worldflow'],
		[
			`${VLLM_ORIGIN}/openai/gpt-oss-120b?hardware=mi300x`,
			'openai/gpt-oss-120b',
			1,
			'vllm-gpt-oss-120b',
		],
		[
			`${SGLANG_ROOT}DeepSeek/DeepSeek-R1`,
			'deepseek-ai/DeepSeek-R1-0528',
			1,
			'sglang-deepseek-r1-0528',
		],
		[
			`${SGLANG_ROOT}Qwen/Qwen3.8`,
			'Qwen/Qwen3.8-2.4T-A95B-FP8',
			1,
			'sglang-qwen3-8-2-4t-a95b-fp8',
		],
		[
			`${SGLANG_ROOT}Qwen/Qwen3-Coder-Next#quantization=fp8`,
			'Qwen/Qwen3-Coder-Next-FP8',
			1,
			'sglang-qwen3-coder-next-fp8',
		],
	] as const)('reloads %s from the search picker', async (model, expected, requests, id) => {
		const original = page(undefined, true, '?source=guide');
		const { location, history } = original.site;
		const entries = history.length;
		const query = `?source=guide&model=${id}`;
		try {
			original.change('model', model, 'change');
			if (requests) {
				await original.settled();
			}
			expect(history.length).toBe(entries);
			expect(location.search).toBe(query);
			expect(location.hash).toBe('');
		} finally {
			await original.site.happyDOM.close();
		}
		const { field, calls, site, settled } = page(undefined, true, query);
		try {
			if (requests) {
				await settled();
			}
			expect(field('model').value).toBe(modelChoice(model).label);
			expect(field('name').textContent).toBe(expected);
			expect(calls).toHaveLength(requests);
			if (model.includes('#quantization=fp8')) {
				expect(field('cloud-init').hidden).toBe(true);
				expect(field('serve').textContent).toContain(expected);
			}
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([
		['#model=Qwen%2FQwen3-8B', 'Qwen3-8B', 'qwen3-8b'],
		['#serving-recipes', '', 'custom'],
	])('upgrades shared links using %s', async (hash, selection, id) => {
		const { field, site } = page(undefined, true, hash);
		try {
			expect(field('model').value).toBe(selection);
			expect(site.location.href).toBe(`${ORIGIN}/will-it-fit?model=${id}`);
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each(['?', '#'])(
		'ignores unknown %smodel links without making a lookup',
		async (prefix) => {
			const model = 'https://huggingface.co/unknown/repository';
			const suffix = `${prefix}${new URLSearchParams({ model })}`;
			const { field, calls, site } = page(undefined, true, suffix);
			try {
				expect(field('name').textContent).toBe(FIT_MODELS[0].id);
				expect(calls).toHaveLength(0);
			} finally {
				await site.happyDOM.close();
			}
		}
	);

	test('replaces the model without losing the page anchor or other query parameters', async () => {
		const { site, change } = page(undefined, true, '?model=custom&source=guide#models');
		try {
			change('model', 'Qwen/Qwen3-8B', 'change');
			expect(site.location.search).toBe('?model=qwen3-8b&source=guide');
			expect(site.location.hash).toBe('#models');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('editing a recipe clears the saved selection without sharing the input', async () => {
		const { change, site, settled, field } = page();
		try {
			change('model', RECIPE_URL, 'change');
			await settled();
			change('repo', 'https://huggingface.co/private/example');
			expect(field('model').value).toBe('');
			expect(site.location.href).toBe(`${ORIGIN}/will-it-fit?model=custom`);
		} finally {
			await site.happyDOM.close();
		}
	});
});

describe('Will it fit? analytics', () => {
	test('counts a visible picker once without minting a rental visit on scroll', async () => {
		const site = new Window({ url: ORIGIN });
		try {
			const doc = site.document as unknown as Document;
			const events: string[] = [];
			const intersections: ((ratio: number) => void)[] = [];
			const views: string[] = [];
			Object.defineProperty(site.navigator, 'webdriver', { value: false });
			Object.assign(site, {
				gtag: (_command: string, name: string) => events.push(name),
				fetch: (url: string, init: RequestInit) => {
					views.push(`${url}?${String(init.body)}`);
					return Promise.resolve(new Response(null, { status: 204 }));
				},
				IntersectionObserver: class {
					target?: Element;
					constructor(callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {
						intersections.push((ratio) =>
							callback([{ isIntersecting: ratio > 0, intersectionRatio: ratio }])
						);
					}
					observe(target: Element) {
						this.target = target;
					}
					disconnect() {
						expect(this.target?.id).toBe('fit-model');
						intersections.length = 0;
					}
				},
			});
			doc.body.innerHTML = '<input id="fit-model" />';
			if (!doc.defaultView) {
				throw new Error('Missing window');
			}
			initializeFitAnalytics(doc.body, doc.defaultView);
			const [intersect] = intersections;
			intersect(0.3);
			expect(events).toEqual([]);
			expect(views).toEqual([]);
			Object.defineProperty(doc, 'hidden', { configurable: true, value: true });
			intersect(0.5);
			expect(views).toEqual([]);
			Object.defineProperty(doc, 'hidden', { value: false });
			doc.dispatchEvent(new site.Event('visibilitychange') as unknown as Event);
			intersect(1);
			expect(intersections).toHaveLength(0);
			expect(events).toEqual(['model_fit_view']);
			expect(views).toEqual([`${METRICS_PATH}?placement=homepage&metric=view`]);
			expect(site.localStorage.length).toBe(0);
		} finally {
			await site.happyDOM.close();
		}
	});
	test.each([true, false])(
		'measures deliberate estimates only, standalone=%s',
		async (standalone) => {
			const { field, site, change, events, actions } = page(hub, standalone);
			const placement = standalone ? 'standalone' : 'homepage';
			try {
				expect(events).toEqual([]);
				expect(actions).toEqual([]);
				expect(site.localStorage.length).toBe(0);
				change('model', FIT_MODELS[1].id, 'change');
				expect(events).toMatchObject([
					{ name: 'model_fit_start', placement },
					{ name: 'model_fit_select', placement, selection_type: 'preset' },
					{ name: 'model_fit_result', placement, fit_result: 'fits', gpu_count: '1' },
				]);
				change('context', '32768');
				change('context', '32768', 'change');
				expect(events.at(-1)).toMatchObject({ name: 'model_fit_result', gpu_count: '2' });
				change('sequences', '64');
				change('sequences', '128');
				expect(events).toHaveLength(4);
				change('sequences', '128', 'change');
				expect(events.at(-1)).toMatchObject({ fit_result: 'no_fit', gpu_count: 'none' });
				expect(field('actions').hidden).toBe(true);
				expect(actions.map((a) => a.action)).toEqual([
					'preset',
					'fit_1',
					'fit_2',
					'no_fit',
				]);
				expect(actions.every((a) => a.placement === placement)).toBe(true);
				expect(new Set(actions.map((a) => a.visit)).size).toBe(1);
				expect(JSON.stringify([events, actions])).not.toContain(FIT_MODELS[1].id);
			} finally {
				await site.happyDOM.close();
			}
		}
	);
	test('separates lookup attempts, failures and results without collecting input or errors', async () => {
		const { site, change, submit, settled, events, actions, metrics } = page();
		try {
			change('repo', 'https://example.org/private');
			submit();
			expect(events.at(-1)).toMatchObject({ lookup_status: 'invalid' });
			expect(actions).toMatchObject([{ action: 'invalid_lookup', start: '1' }]);
			change('repo', `https://huggingface.co/${CUSTOM}`);
			submit();
			await settled();
			expect(metrics.slice(0, 5)).toEqual([
				'view',
				'start',
				'invalid',
				'model_started',
				'model_success',
			]);
			expect(events.slice(2)).toMatchObject([
				{ lookup_type: 'hugging_face', lookup_status: 'started' },
				{ lookup_type: 'hugging_face', lookup_status: 'success' },
				{ selection_type: 'hugging_face' },
				{ name: 'model_fit_result', fit_result: 'fits' },
			]);
			change('repo', CUSTOM);
			submit();
			change('repo', 'private/alternate');
			await site.happyDOM.waitUntilComplete();
			expect(events.at(-1)).toMatchObject({ lookup_status: 'started' });
			expect(metrics.at(-1)).toBe('model_started');
			const capture = site.fetch;
			Object.assign(site, {
				fetch: (url: string, init: Parameters<typeof capture>[1]) =>
					url === METRICS_PATH
						? capture(url, init)
						: Promise.resolve(new Response('private', { status: 429 })),
			});
			submit();
			await settled();
			expect(events.at(-1)).toMatchObject({ lookup_status: 'rate_limited' });
			expect(metrics.slice(-2)).toEqual(['model_started', 'model_rate_limited']);
			expect(events.filter((e) => e.name === 'model_fit_result')).toHaveLength(1);
			expect(JSON.stringify([events, actions])).not.toContain(CUSTOM);
			expect(JSON.stringify([events, actions])).not.toContain('private');
		} finally {
			await site.happyDOM.close();
		}
	});
	test('only counts successful launch and cloud copies and distinct download and Quick Start activations', async () => {
		const { site, doc, field, events, actions } = page();
		try {
			initializeCopyCommandScript(doc);
			Object.defineProperty(site.navigator, 'clipboard', {
				configurable: true,
				value: {
					writeText: () => Promise.reject(new Error('denied')),
				},
			});
			field('command-copy').click();
			await Promise.resolve();
			expect(events).toEqual([]);
			Object.defineProperty(site.navigator, 'clipboard', {
				value: {
					writeText: () => Promise.resolve(),
				},
			});
			for (const id of ['check-copy', 'command-copy', 'cloud-copy']) {
				field(id).click();
			}
			await Promise.resolve();
			for (const id of ['cloud-download', 'quick-start']) {
				const link = field(id);
				link.addEventListener('click', (e) => e.preventDefault());
				link.click();
				link.dispatchEvent(
					new site.MouseEvent('auxclick', { button: 2 }) as unknown as Event
				);
			}
			expect(events.map((e) => e.name)).toEqual([
				'model_fit_start',
				'model_fit_launch_copy',
				'model_fit_cloud_copy',
				'model_fit_cloud_download',
				'model_fit_quick_start_click',
			]);
			expect(actions.map((e) => e.action)).toEqual([
				'launch_copy',
				'cloud_copy',
				'cloud_download',
				'quick_start',
			]);
			expect(field('quick-start').getAttribute('href')).toBe('/quick-start');
			expect(JSON.stringify([events, actions])).not.toContain(
				field('command').textContent ?? ''
			);
		} finally {
			await site.happyDOM.close();
		}
	});
	test('recipe use hands off the same anonymous visit without a fabricated estimate', async () => {
		const { site, doc, change, field, settled, actions, events, metrics } = page();
		try {
			await prepareRentalLinks(doc);
			change('model', `${SGLANG_ROOT}Qwen/Qwen3.8`, 'change');
			await settled();
			const links: string[] = [];
			const create = doc.createElement.bind(doc);
			Object.assign(doc, {
				createElement(name: string) {
					const el = create(name);
					if (name === 'a') {
						el.click = () => links.push((el as HTMLAnchorElement).href);
					}
					return el;
				},
			});
			field('console').click();
			expect(events.map((e) => e.name)).toEqual([
				'model_fit_start',
				'model_fit_lookup',
				'model_fit_lookup',
				'model_fit_select',
				'model_fit_console_click',
			]);
			expect(actions.map((a) => ('action' in a ? a.action : a.kind))).toEqual([
				'recipe_lookup',
				'recipe',
				'console',
				'console_click',
			]);
			expect(metrics).toEqual([
				'view',
				'start',
				'recipe_started',
				'recipe_success',
				'handoff',
				'console',
			]);
			expect(links).toEqual([`https://console.hotaisle.app/#ref=${actions[0].visit}`]);
			expect(JSON.stringify(events)).not.toContain(actions[0].visit);
		} finally {
			await site.happyDOM.close();
		}
	});
	test.each([true, false])(
		'keeps native page and engine counts when GA is blocked, standalone=%s',
		async (standalone) => {
			const { site, field, change, metrics, actions, counts } = page(hub, standalone);
			try {
				Object.assign(site, {
					gtag: standalone
						? undefined
						: () => {
								throw new Error('disabled');
							},
				});
				change('model', FIT_MODELS[1].id, 'change');
				field('sglang').checked = true;
				change('sglang', 'sglang');
				change('sglang', 'sglang', 'change');
				change('context', '32768');
				change('context', '32768', 'change');
				expect(metrics.filter((metric) => metric !== 'no_fit')).toEqual([
					'view',
					'start',
					'calculated',
					'vllm',
					'sglang',
					'choose_sglang',
					'sglang',
				]);
				expect(actions.filter((a) => a.start === '1')).toHaveLength(1);
				expect(actions[0].visit).toBeTruthy();
				for (const options of counts) {
					expect(options).toMatchObject({
						credentials: 'omit',
						referrerPolicy: 'no-referrer',
						redirect: 'error',
						keepalive: true,
					});
					const params = new URLSearchParams(String(options.body));
					expect(params.get('placement')).toBe(standalone ? 'standalone' : 'homepage');
					expect([...new Set(params.keys())]).toEqual(['placement', 'metric']);
				}
			} finally {
				await site.happyDOM.close();
			}
		}
	);
	test.each(['GPC', 'DNT', 'no storage', 'local'])(
		'counts only anonymous page activity for %s',
		async (mode) => {
			const { site, field, actions, events, metrics, counts, change } = page();
			try {
				if (mode === 'GPC') {
					Object.defineProperty(site.navigator, 'globalPrivacyControl', { value: true });
				}
				if (mode === 'DNT') {
					Object.defineProperty(site.navigator, 'doNotTrack', { value: '1' });
				}
				if (mode === 'no storage') {
					Object.defineProperty(site, 'localStorage', {
						get() {
							throw new Error('blocked');
						},
					});
				}
				if (mode === 'local') {
					site.localStorage.setItem('hotaisle:analytics', 'denied');
				}
				change('model', FIT_MODELS[1].id, 'change');
				const link = field('quick-start');
				link.addEventListener('click', (e) => e.preventDefault());
				link.click();
				link.click();
				expect(actions).toEqual([]);
				expect(events).toEqual([]);
				expect(metrics).toEqual([
					'view',
					'start',
					'calculated',
					'vllm',
					'handoff',
					'quick_start',
				]);
				for (const init of counts) {
					expect([...new Set(new URLSearchParams(String(init.body)).keys())]).toEqual([
						'placement',
						'metric',
					]);
					expect(init).toMatchObject({
						credentials: 'omit',
						referrerPolicy: 'no-referrer',
					});
				}
				if (mode !== 'no storage') {
					expect(site.localStorage.getItem('hotaisle:rental-visit')).toBeNull();
				}
			} finally {
				await site.happyDOM.close();
			}
		}
	);
	test('respects local analytics denial without impairing calculations', async () => {
		const { site, field, change, actions, events } = page();
		try {
			site.localStorage.setItem('hotaisle:analytics', 'denied');
			change('model', FIT_MODELS[1].id, 'change');
			expect(actions).toEqual([]);
			expect(events).toEqual([]);
			expect(field('name').textContent).toBe(FIT_MODELS[1].id);
		} finally {
			await site.happyDOM.close();
		}
	});
});

async function bootFile(field: ReturnType<typeof page>['field']) {
	expect(field('cloud-init').hidden).toBe(false);
	const url = new URL(field('cloud-copy').dataset.copyCommandText ?? '');
	expect(url.origin).toBe(ORIGIN);
	expect(url.pathname).toBe(CLOUD_INIT_PATH);
	for (const id of ['cloud-view', 'cloud-download']) {
		expect(field(id).getAttribute('href')).toBe(url.pathname + url.search);
	}
	const response = handleFitCloudInit(new Request(url), url.searchParams);
	expect(response.status).toBe(200);
	const yaml = await response.text();
	expect(yaml.startsWith('#cloud-config\n')).toBe(true);
	const config = YAML.parse(yaml) as {
		write_files: { path: string; content: string }[];
		runcmd?: string[][];
	};
	const [file, service] = config.write_files;
	expect(file.path).toBe('/usr/local/bin/hotaisle-fit');
	const script = file.content;
	expect(spawnSync(['bash', '-n', '-c', script]).exitCode).toBe(0);
	expect(script).toContain(field('name').textContent ?? '');
	expect(script).not.toContain('--privileged');
	expect(script).toMatch(PINNED_MODEL);
	if (script.includes('"$runtime" run')) {
		expect(script).toMatch(PINNED_CONTAINER);
	}
	if (script.includes('--trust-remote-code')) {
		expect(config.runcmd).toBeUndefined();
		expect(service).toBeUndefined();
	}
	if (config.runcmd) {
		expect(service.path).toBe('/etc/systemd/system/hotaisle-fit.service');
		expect(service.content).toContain(`ExecStart=${file.path}`);
		expect(config.runcmd.at(-1)).toEqual([
			'systemctl',
			'enable',
			'--now',
			'hotaisle-fit.service',
		]);
	}
	return { script, automatic: !!config.runcmd };
}

describe('Will it fit? cloud-init', () => {
	test('hides cloud-init for bare metal and restores boot instructions for a VM', async () => {
		const { site, field, change } = page();
		try {
			change('context', '32768');
			change('sequences', '64');
			expect(field('terms').textContent).toContain('Bare metal');
			expect(field('cloud-init').hidden).toBe(true);
			expect(field('cloud-copy').dataset.copyCommandText).toBeUndefined();
			expect(field('cloud-view').getAttribute('href')).toBeNull();
			expect(field('cloud-start').textContent).toBe('');
			change('sequences', '1');
			expect(field('cloud-init').hidden).toBe(false);
			expect(field('cloud-init').querySelector('summary')?.textContent).toContain('Set up');
			expect(field('cloud-start').textContent).toContain('on boot');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('omits cloud-init for both bare-metal cluster nodes', async () => {
		const { site, field, change, settled } = page();
		try {
			change('model', `${SGLANG_ROOT}Qwen/Qwen3.8`, 'change');
			await settled();
			expect(field('cloud-init').hidden).toBe(true);
			expect(field('cloud-copy').dataset.copyCommandText).toBeUndefined();
			change('node', '1', 'change');
			expect(field('cloud-init').hidden).toBe(true);
			expect(field('cloud-copy').dataset.copyCommandText).toBeUndefined();
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each(FIT_MODELS)('boots $id with the selected engine and sizing', async (model) => {
		const { site, change, field } = page();
		try {
			change('model', model.id, 'change');
			const initial = await bootFile(field);
			expect(initial.automatic).toBe(!model.gated);
			expect(initial.script).toContain(`--revision ${model.revision}`);
			expect(field('cloud-start').querySelector('code')?.textContent).toBe(
				model.gated ? 'sudo hotaisle-fit' : 'sudo journalctl -fu hotaisle-fit'
			);
			expect(initial.script).toContain('-p 127.0.0.1:8000:8000');
			expect(initial.script).toContain(`vllm serve ${model.id}`);
			expect(initial.script).toContain('--max-num-seqs 4');
			field('sglang').click();
			field('fp8').click();
			change('context', '16384', 'change');
			change('sequences', '2');
			const updated = await bootFile(field);
			expect(updated.automatic).toBe(!model.gated);
			expect(updated.script).toContain('-p 127.0.0.1:30000:30000');
			expect(updated.script).toContain('python3 -m sglang.launch_server');
			expect(updated.script).toContain('--quantization fp8');
			expect(updated.script).toContain('--max-running-requests 2');
			expect(updated.script).toContain('--context-length 16384');
			if (model.gated) {
				expect(updated.script).toContain('HF_TOKEN_PATH=/run/hf-token');
			}
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([
		...Object.entries(vllm.recipes).map(([id, recipe]) => vllmExample(id, recipe).url),
		...Object.keys(sglang.recipes).map((id) => `${SGLANG_ROOT}${id}`),
	])('provisions the menu recipe %s', async (url) => {
		const { site, field, change, settled } = page();
		try {
			change('model', url, 'change');
			await settled();
			if (
				field('terms').textContent?.includes('Bare metal') ||
				!field('node-picker').hidden
			) {
				expect(field('cloud-init').hidden).toBe(true);
				expect(field('cloud-copy').dataset.copyCommandText).toBeUndefined();
				expect(field('serve-copy').dataset.copyCommandText).toContain('--revision');
				return;
			}
			const { script, automatic } = await bootFile(field);
			if (url.endsWith('/LFM3')) {
				expect(automatic).toBe(false);
				expect(script).toContain('python3 -m sglang.launch_server');
				expect(script).toContain('--host 127.0.0.1');
			} else {
				const port = url.startsWith(SGLANG_ROOT) ? 30_000 : 8000;
				expect(script).toContain(`-p 127.0.0.1:${port}:${port}`);
				if (script.includes('--trust-remote-code')) {
					expect(field('cloud-start').textContent).toContain('Review the code');
					expect(field('cloud-start').querySelector('code')?.textContent).toBe(
						'sudo hotaisle-fit'
					);
				} else {
					expect(automatic).toBe(!url.endsWith('/Llama3.3-70B'));
				}
			}
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([
		'recipe=__proto__&node=0',
		'recipe=GLM/GLM-5.2&node=1',
		'recipe=GLM/GLM-5.2&node=0&HF_TOKEN=secret',
		'recipe=https://example.org/&node=0',
		'model=org/unknown&engine=vllm&precision=bf16&context=8192&sequences=1',
		'model=Qwen/Qwen3-8B&engine=vllm&precision=bf16&context=8192&sequences=1;echo',
		'model=meta-llama/Llama-3.3-70B-Instruct&engine=vllm&precision=bf16&context=131072&sequences=128',
	])('rejects unsafe, invalid or oversized boots: %s', (query) => {
		const url = new URL(`${ORIGIN}${CLOUD_INIT_PATH}?${query}`);
		expect(handleFitCloudInit(new Request(url), url.searchParams).status).toBe(400);
	});
});

const COOKBOOK = 'https://docs.sglang.io/cookbook/autoregressive/';
const B300_FLASH =
	'https://lmsysorg.mintlify.app/cookbook/autoregressive/GLM/GLM-5.3-Flash#hw=b300&strategy=low-latency&quant=fp8&pdMode=unified&kvDsaPair=fp8-trtllm&bcg=off&mmTransport=auto&hicache=off&parsers=auto';

async function loadCookbookRecipe(recipe: string) {
	const response = await handleModelFit(request({ recipe }), lookupBindings(), hub);
	expect(response.status).toBe(200);
	const result = (await response.json()) as { recipe: ServingRecipe };
	return result.recipe;
}

describe('MI300X SGLang recipes', () => {
	test('shows token instructions only for the gated Llama checkpoint', async () => {
		const { site, field, change, settled } = page();
		const llama = `${SGLANG_ROOT}Meta/Llama3.3-70B`;
		const fp8 = `${llama}#quantization=fp8`;
		const selectRecipe = async (url: string) => {
			change('model', url, 'change');
			await settled();
			expect(field('recipe-instructions').hidden).toBe(false);
		};
		try {
			await selectRecipe(fp8);
			expect(field('recipe-gated').hidden).toBe(true);
			await selectRecipe(llama);
			expect(field('recipe-gated').hidden).toBe(false);
			await selectRecipe(fp8);
			expect(field('recipe-gated').hidden).toBe(true);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('copies a complete AMD Docker launch for DeepSeek R1 0528 FP8', async () => {
		const { site, doc, field, change, settled } = page();
		try {
			initializeCopyCommandScript(doc);
			change('model', `${SGLANG_ROOT}DeepSeek/DeepSeek-R1`, 'change');
			await settled();
			expect(field('runtime').textContent).toContain('Docker');
			const command = field('serve').textContent;
			expect(command).toStartWith('docker run --rm');
			expect(command).toContain('--device=/dev/kfd');
			expect(command).toContain('--device=/dev/dri');
			expect(command).toContain('-p 127.0.0.1:30000:30000');
			expect(command).toContain('--entrypoint python3 lmsysorg/sglang-rocm:');
			expect(command).toMatch(PINNED_CONTAINER);
			expect(command).toContain('-m sglang.launch_server');
			expect(command).toContain('--model-path deepseek-ai/DeepSeek-R1-0528');
			expect(command).toContain('--tp 8');
			expect(command).toContain('--host 0.0.0.0 --port 30000');
			expectParameterHelp(field('serve'));
			field('serve-copy').click();
			expect(await site.navigator.clipboard.readText()).toBe(command);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('shows and copies the selected Qwen machine’s launch command', async () => {
		const { site, doc, field, change, settled } = page();
		const checkCommand = async (rank: number, label: string) => {
			const command = field('serve').textContent;
			expect(field('serve-label').textContent).toContain(label);
			expect(command).toContain(`--node-rank ${rank}`);
			expect(command).toContain('--network host');
			expect(command).toContain('--host 127.0.0.1 --port 30000');
			expect(command).toContain('-e GLOO_SOCKET_IFNAME=');
			expect(field('serve-copy').textContent).toBe('Copy');
			field('serve-copy').click();
			expect(await site.navigator.clipboard.readText()).toBe(command);
		};
		try {
			initializeCopyCommandScript(doc);
			change('model', `${SGLANG_ROOT}Qwen/Qwen3.8`, 'change');
			await settled();
			await checkCommand(0, 'Head node');
			change('node', '1', 'change');
			await checkCommand(1, 'Worker 1');
			change('node', '0', 'change');
			await checkCommand(0, 'Head node');
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each(['', '?q=mi300x', '#text'])(
		'guides directory links to a model page without a lookup: %s',
		async (suffix) => {
			const { site, field, change, submit, calls } = page();
			try {
				field('paste').click();
				change('repo', `https://docs.sglang.io/cookbook/browse/by-modality${suffix}`);
				submit();
				expect(calls).toEqual([]);
				expect(field('lookup-status').textContent).toContain('Search for “mi300x”');
				expect(field('lookup-status').textContent).toContain('open a model');
				expect(field('repo').getAttribute('aria-invalid')).toBe('true');
			} finally {
				await site.happyDOM.close();
			}
		}
	);

	test('explains the hardware change and copies the separate ROCm command, not the pasted B300 settings', async () => {
		const { field, site, change, submit, settled } = page(() =>
			Promise.resolve(Response.json(RECIPE))
		);
		try {
			field('paste').click();
			change('repo', B300_FLASH);
			submit();
			await settled();
			expect(field('title').textContent).toContain('SGLang recipe: 4 × MI300X');
			expect(field('demo').hidden).toBe(false);
			expect(field('demo').getAttribute('href')).toBe('/private-inference');
			expect(field('title').querySelector('strong')?.textContent).toBe('4');
			expect(field('rate').textContent).toBe('$11.96/hr');
			expect(field('recipe-note').hidden).toBe(false);
			expect(field('recipe-note').textContent).toContain('Your link selects B300');
			expect(field('source').getAttribute('href')).toStartWith(
				`${COOKBOOK}GLM/GLM-5.3-Flash#mi300x-`
			);
			const command = field('serve-copy').dataset.copyCommandText;
			expect(command).toContain('127.0.0.1:30000:30000');
			expect(command).toContain('rocm10-mi30x@sha256:');
			expect(command).toContain('sglang.launch_server');
			expect(command).toContain('--model-path zai-org/GLM-5.3-Flash');
			expect(command).toContain('--tp-size 4');
			expect(command).toContain('--dsa-decode-backend tilelang');
			expect(command).not.toContain('trtllm');
			change('model', RECIPE_URL, 'change');
			await settled();
			expect(field('recipe-note').hidden).toBe(true);
			expect(field('title').textContent).toContain('vLLM recipe');
			expect(field('serve-copy').dataset.copyCommandText).not.toContain('sglang');
		} finally {
			await site.happyDOM.close();
		}
	});

	for (const [link, checkpoint, gpus, flag] of [
		['GLM/GLM-5.3-Flash', 'zai-org/GLM-5.3-Flash', 4, '--ep-size 4'],
		['GLM/GLM-5.2', 'zai-org/GLM-5.2-FP8', 8, '--cuda-graph-max-bs 128'],
		['GLM/GLM-5.3', 'zai-org/GLM-5.3', 8, '--cuda-graph-max-bs-decode 128'],
		[
			'GLM/GLM-5.3#hw=mi300x&strategy=low-latency',
			'zai-org/GLM-5.3',
			8,
			'--chunked-prefill-size 131072',
		],
		[
			'GLM/GLM-5.2#strategy=high-throughput&hw=mi300x',
			'zai-org/GLM-5.2-FP8',
			8,
			'--max-running-requests 256',
		],
		['GLM/GLM-5.1#fp8-recommended', 'zai-org/GLM-5.1-FP8', 8, '--disable-custom-all-reduce'],
		['DeepSeek/DeepSeek-R1#hw=mi300x', 'deepseek-ai/DeepSeek-R1-0528', 8, '--tp 8'],
		['DeepSeek/DeepSeek-V4', 'sgl-project/DeepSeek-V4-Flash-FP8', 8, '--attn-dp-size 8'],
		['MiniMax/MiniMax-M3', 'MiniMaxAI/MiniMax-M3-MXFP8', 8, '--quantization mxfp8'],
		[
			'Meta/Llama3.3-70B#hardware=mi300x&quantization=fp8',
			'amd/Llama-3.3-70B-Instruct-FP8-KV',
			1,
			'--tool-call-parser llama3',
		],
		[
			'Qwen/Qwen3-Coder?hardware=mi300x#modelSize=30b&quantization=fp8',
			'Qwen/Qwen3-Coder-30B-A3B-Instruct-FP8',
			1,
			'--tp 1',
		],
		['Qwen/Qwen3-Coder-Next', 'Qwen/Qwen3-Coder-Next', 2, '--tp 2'],
		[
			'Qwen/Qwen3-Coder-Next#hw=mi300x&quantization=fp8',
			'Qwen/Qwen3-Coder-Next-FP8',
			1,
			'--attention-backend triton',
		],
		['Qwen/Qwen2.5-VL#modelsize=32b', 'Qwen/Qwen2.5-VL-32B-Instruct', 2, '--tp 2'],
		['LiquidAI/LFM3#variant=vl', 'LiquidAI/LFM3-VL-2B', 1, '--attention-backend aiter'],
		['InclusionAI/Ling-3.1-flash', 'inclusionAI/Ling-3.1-flash', 8, '--ep 8'],
		['Qwen/Qwen3.8', 'Qwen/Qwen3.8-2.4T-A95B-FP8', 16, '--pp-size 2'],
	] as const) {
		test(`loads ${link} and round-trips the selected MI300X configuration`, async () => {
			const recipe = await loadCookbookRecipe(`${COOKBOOK}${link}`);
			expect(recipe.gpus).toBe(gpus);
			expect(recipe.commands[0]).toContain(`--model-path ${checkpoint}`);
			expect(recipe.commands[0]).toMatch(PINNED_MODEL);
			expect(recipe.commands[0]).toContain(flag);
			expect(recipe.checkCommand).toContain('localhost:30000/v1/models');
			if (gpus === 16) {
				expect(recipe.commands[0]).toContain('--node-rank 0');
				expect(recipe.commands[1]).toContain('--node-rank 1');
				expect(recipe.commands[1]).toContain('HEAD_IP');
			} else {
				expect(recipe.commands).toHaveLength(1);
			}
			expect((await loadCookbookRecipe(recipe.source)).commands).toEqual(recipe.commands);
		});
	}

	for (const recipe of [
		`${COOKBOOK}GLM/GLM-5.3#hw=h100`,
		`${COOKBOOK}GLM/GLM-5.1#hw=b300`,
		`${COOKBOOK}GLM/GLM-5.1#hw=mi300x&quantization=bf16`,
		`${COOKBOOK}Qwen/Qwen3-Coder-Next#hw=mi300x&quantization=fp4`,
		`${COOKBOOK}GLM/GLM-5.2#hw=mi300x&quant=fp4`,
		`${COOKBOOK}GLM/GLM-5.3-Flash#hw=b300&quant=fp4`,
		`${COOKBOOK}Qwen/Qwen3-Coder#modelSize=30b%3Brm`,
		`${COOKBOOK}Qwen/Qwen3-Coder?hardware=b300#hardware=mi300x`,
		`${COOKBOOK}Other/Unknown`,
		'https://docs.sglang.io.example.org/cookbook/autoregressive/GLM/GLM-5.3',
	]) {
		test(`rejects unsupported settings or untrusted sources: ${recipe}`, async () => {
			const response = await handleModelFit(request({ recipe }), lookupBindings(), hub);
			expect(response.status).toBe(422);
		});
	}
});

describe('Tested MI300X templates', () => {
	test.each([WORLDFLOW_REPO, `https://huggingface.co/${WORLDFLOW_MODEL}`, WORLDFLOW_TEMPLATE])(
		'loads a video render instead of a model server for %s',
		async (input) => {
			const { site, field, change, submit, settled } = page();
			try {
				field('paste').click();
				change('repo', input);
				submit();
				await settled();
				expect(field('name').textContent).toBe(WORLDFLOW_MODEL);
				expect(field('tested').hidden).toBe(false);
				expect(field('title').textContent).toContain('1 × MI300X');
				expect(field('settings').hidden).toBe(true);
				expect(field('sample').hidden).toBe(false);
				expect(field('sample').querySelector('video')?.poster).toContain('worldflow.webp');
				expect(field('serve-copy').dataset.copyCommandText).toContain('--output coast');
				expect(field('verify-copy').dataset.copyCommandText).toContain(
					'outputs/coast/rgb.mp4'
				);
				expect(field('cloud-start').textContent).toContain(
					'journalctl -fu worldflow-setup'
				);
				expect(field('cloud-download').getAttribute('href')).toBe(
					`${CLOUD_INIT_PATH}?recipe=TianxingWu%2FWorldFlow&node=0`
				);
				change('model', 'Qwen/Qwen3-8B', 'change');
				expect(field('sample').hidden).toBe(true);
				expect(field('video-intro').hidden).toBe(true);
				expect(field('settings').hidden).toBe(false);
				expect(field('cloud-start').textContent).toContain('journalctl -fu hotaisle-fit');
			} finally {
				await site.happyDOM.close();
			}
		}
	);

	test.each(
		[
			{ model: QWEN3_MODEL, source: QWEN3_TEMPLATE, gpus: 1 },
			{ model: DEEPSEEK_MODEL, source: DEEPSEEK_TEMPLATE, gpus: 8 },
		].flatMap((entry) =>
			[entry.model, `https://huggingface.co/${entry.model}`, entry.source].map((input) => ({
				...entry,
				input,
			}))
		)
	)(
		'loads the hardware-tested configuration for $input',
		async ({ model, source, gpus, input }) => {
			const { site, field, change, submit, settled } = page();
			try {
				field('paste').click();
				change('repo', input);
				submit();
				await settled();
				expect(field('name').textContent).toBe(model);
				expect(field('source').getAttribute('href')).toBe(source);
				expect(field('tested').hidden).toBe(false);
				expect(field('title').textContent).toContain(`${gpus} × MI300X`);
				expect(mi300xRental(gpus)).toEqual({
					rate: field('rate').textContent,
					terms: field('terms').textContent,
				});
				const command = field('serve').textContent;
				expect(field('serve-copy').dataset.copyCommandText).toBe(command);
				expect(command).toContain('-p 127.0.0.1:8000:8000');
				expect(field('verify').textContent).toContain('localhost:8000/v1/models');
				expect(field('trust').hidden).toBe(gpus === 1);
				expect(field('cloud-init').hidden).toBe(gpus === 8);
				if (gpus === 1) {
					expect(command).toContain('VLLM_ROCM_USE_AITER=1');
					expect(command).toContain('--dtype bfloat16');
					expect((await bootFile(field)).automatic).toBe(true);
				} else {
					expect(command).toContain('--kv-cache-dtype fp8_e4m3');
					expect(command).toContain('--attention-backend aiter');
					expect(command).toContain('--trust-remote-code');
					expect(command).toContain('HF_CACHE');
					expect(field('cloud-copy').dataset.copyCommandText).toBeUndefined();
				}
				change('repo', 'invalid');
				expect(field('tested').hidden).toBe(true);
				submit();
				expect(field('repo').getAttribute('aria-invalid')).toBe('true');
				expect(field('tested').hidden).toBe(true);
			} finally {
				await site.happyDOM.close();
			}
		}
	);

	test('only marks the AITER choice tested when switching DeepSeek servers', async () => {
		const guide = MODEL_PAGES.find(({ checkpoint }) => checkpoint === DEEPSEEK_MODEL);
		const { field, site, doc } = page(undefined, true, '', guide);
		try {
			const standard = field('SGLang-option');
			const optimized = field('SGLang-AITER-option');
			expect(standard.checked).toBe(true);
			expect(doc.querySelector(`label[for="${optimized.id}"]`)?.textContent).toContain(
				'SGLang AITER'
			);
			expect(field('tested').hidden).toBe(true);
			const original = field('serve').textContent;
			optimized.click();
			expect(field('tested').hidden).toBe(false);
			expect(field('source').getAttribute('href')).toBe(DEEPSEEK_TEMPLATE);
			expect(field('serve').textContent).toContain('--port 8000');
			expect(field('verify').textContent).toContain('localhost:8000/');
			expect(field('cloud-init').hidden).toBe(true);
			standard.click();
			expect(field('tested').hidden).toBe(true);
			expect(field('serve').textContent).toBe(original);
			expect(field('serve-copy').dataset.copyCommandText).toBe(original);
			expect(field('verify').textContent).toContain('localhost:30000/');
			expect(field('source').getAttribute('href')).toStartWith(SGLANG_ROOT);
		} finally {
			await site.happyDOM.close();
		}
	});
});

describe('MI300X vLLM recipes', () => {
	test.each([HY_FLASH, `https://huggingface.co/${HY_FLASH}`, HY_SOURCE])(
		'loads the reviewed two-GPU BF16 recipe for %s without an upstream lookup',
		async (input) => {
			const { site, field, change, submit, settled } = page();
			try {
				field('paste').click();
				change('repo', input);
				submit();
				await settled();
				expect(field('name').textContent).toBe(HY_FLASH);
				expect(field('tested').hidden).toBe(false);
				expect(field('source').getAttribute('href')).toBe(HY_SOURCE);
				expect(field('title').textContent).toContain('2 × MI300X');
				expect(mi300xRental(2)).toEqual({
					rate: field('rate').textContent,
					terms: field('terms').textContent,
				});
				expect(field('recipe-note').textContent).toContain('Engram');
				expect(field('estimate').hidden).toBe(true);
				expect(field('settings').hidden).toBe(true);
				expect(field('weights-only').hidden).toBe(true);
				expect(field('recipe').hidden).toBe(false);
				expect(field('trust').hidden).toBe(true);
				const command = field('serve').textContent;
				expect(field('serve-copy').dataset.copyCommandText).toBe(command);
				expect(command).toContain(`vllm serve ${HY_FLASH}`);
				expect(command).toContain('--dtype bfloat16');
				expect(command).toContain('--max-model-len 8192');
				expect(command).toContain('--max-num-seqs 4');
				expect(command).toContain('-p 127.0.0.1:8000:8000');
				expect(field('verify').textContent).toContain('localhost:8000/v1/models');
				expect(field('cloud-init').hidden).toBe(false);
				expect(parameterHelp(field('serve'), '-c')?.querySelector('a')?.href).toBe(
					'https://docs.python.org/3/using/cmdline.html#cmdoption-c'
				);
				change('model', 'Qwen/Qwen3-8B', 'change');
				expect(field('tested').hidden).toBe(true);
				expect(field('recipe').hidden).toBe(true);
				expect(field('settings').hidden).toBe(false);
				expect(field('command').textContent).toContain('vllm serve Qwen/Qwen3-8B');
			} finally {
				await site.happyDOM.close();
			}
		}
	);

	test.each([HY_FLASH, QWEN3_MODEL, DEEPSEEK_MODEL])(
		'does not trust a live recipe claiming the tested configuration for %s',
		async (model) => {
			const response = await handleModelFit(
				request({ recipe: `${VLLM_ORIGIN}/${model}?hardware=mi300x` }),
				lookupBindings(),
				() =>
					Promise.resolve(
						Response.json({
							...RECIPE,
							hf_id: model,
							argv: ['vllm', 'serve', model],
							setup: 'untrusted script',
							tested: true,
						})
					)
			);
			expect(response.status).toBe(200);
			const { recipe } = (await response.json()) as { recipe: ServingRecipe };
			expect(recipe.example).toBeUndefined();
			expect(recipe.tested).toBeUndefined();
			expect(recipe.commands[0]).toContain('--entrypoint vllm ');
			expect(recipe.commands[0]).not.toContain('untrusted script');
			expect(recipe.commands[0]).not.toContain('--ipc host');
		}
	);

	test('uses the tested Qwen4 BF16 launch instead of the upstream gfx950 decoder on MI300X', async () => {
		const { site, field, change, settled } = page();
		try {
			const url = `${VLLM_ORIGIN}/Qwen/Qwen4-35B-A3B?hardware=mi300x&variant=bf16`;
			change('model', url, 'change');
			await settled();
			expect(field('tested').hidden).toBe(false);
			expect(field('source').getAttribute('href')).toBe(url);
			expect(field('title').textContent).toContain('1 × MI300X');
			expect(field('trust').hidden).toBe(false);
			expect(field('recipe-note').textContent).toContain(
				'tested text generation on one MI300X'
			);
			const command = field('serve').textContent;
			expect(command).toContain('vllm/vllm-openai-rocm@sha256:');
			expect(command).toContain('serve Qwen/Qwen4-35B-A3B');
			expect(command).toContain('--max-model-len 8192');
			expect(command).toContain('--reasoning-parser qwen4');
			expect(command).not.toContain('VLLM_USE_RUST_FRONTEND');
			expect(command).not.toContain('--monokernel');
			expect(command).not.toContain('--quantization');
			expect(command).not.toContain('--speculative-config');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('a live variant of a reviewed recipe reloads without using the pinned FP8 boot file', async () => {
		const id = 'Qwen/Qwen3.8-27B';
		const url = `${VLLM_ORIGIN}/${id}?hardware=mi300x&variant=default`;
		const fetchRecipe = () =>
			Promise.resolve(
				Response.json({
					...RECIPE,
					hf_id: id,
					selection: { ...RECIPE.selection, variant: 'default' },
					argv: ['vllm', 'serve', id],
				})
			);
		const original = page(fetchRecipe);
		let query: string;
		try {
			original.change('model', url, 'change');
			await original.settled();
			query = original.site.location.search;
			expect(original.field('name').textContent).toBe(id);
		} finally {
			await original.site.happyDOM.close();
		}
		const { site, field, settled } = page(fetchRecipe, true, query);
		try {
			await settled();
			expect(field('repo').value).toBe(url);
			expect(field('model').value).toContain('Qwen3.8-27B');
			expect(field('name').textContent).toBe(id);
			expect(field('serve').textContent).not.toContain(`${id}-FP8`);
			expect(field('cloud-init').hidden).toBe(true);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('links to the source instead of serving a substituted variant', async () => {
		const id = 'Qwen/Qwen3.8-27B';
		const url = `${VLLM_ORIGIN}/${id}?hardware=mi300x&variant=default`;
		const { site, field, change, settled } = page(() =>
			Promise.resolve(
				Response.json({
					...RECIPE,
					hf_id: id,
					selection: { ...RECIPE.selection, variant: 'fp8' },
				})
			)
		);
		try {
			change('model', QWEN3_TEMPLATE, 'change');
			await settled();
			expect(field('tested').hidden).toBe(false);
			change('model', url, 'change');
			expect(field('tested').hidden).toBe(true);
			await settled();
			expect(field('tested').hidden).toBe(true);
			expect(field('lookup-status').textContent).toContain('substituted');
			expect(field('lookup-status').querySelector('a')?.href).toBe(url);
			expect(field('recipe').hidden).toBe(true);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('loads the configured Inkling recipe, not a memory estimate, and copies intact arguments', async () => {
		const urls: string[] = [];
		const { site, field, change, submit, settled } = page((url) => {
			urls.push(url);
			return Promise.resolve(
				Response.json({ ...RECIPE, docker_command: 'docker run --privileged' })
			);
		});
		try {
			field('paste').click();
			change('repo', RECIPE_URL);
			submit();
			await settled();
			expect(urls).toEqual([`https://recipes.vllm.ai/${INKLING}.json?hardware=mi300x`]);
			expect(field('source').getAttribute('href')).toBe(RECIPE_URL);
			expect(field('name').textContent).toBe(INKLING);
			expect(field('estimate').hidden).toBe(true);
			expect(field('settings').hidden).toBe(true);
			expect(field('title').textContent).toContain('8 × MI300X');
			expect(field('rate').textContent).toBe('$27.12/hr');
			expect(field('terms').textContent).toContain('$216.96');
			const command = field('serve-copy').dataset.copyCommandText;
			expect(command).toBe(field('serve').textContent);
			const shell = spawnSync([
				'bash',
				'-c',
				`function docker() { printf '%s\\n' "$@"; }\n${command}`,
			]);
			expect(shell.exitCode).toBe(0);
			const args = shell.stdout.toString().trim().split('\n');
			expect(args).not.toContain('--privileged');
			expect(args).toContain('127.0.0.1:8000:8000');
			expect(args).toContain(RECIPE.docker_image);
			expect(args.slice(args.indexOf('serve'))).toEqual([
				...RECIPE.argv.slice(1),
				'--host',
				'0.0.0.0',
			]);
			expect(field('verify').textContent).toContain('localhost:8000/v1/models');
			change('model', 'Qwen/Qwen3-8B', 'change');
			expect(field('recipe').hidden).toBe(true);
			expect(field('estimate').hidden).toBe(false);
			expect(field('settings').hidden).toBe(false);
			expect(field('name').textContent).toBe('Qwen/Qwen3-8B');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('uses the selected variant, data parallelism, environment and custom port', async () => {
		const urls: string[] = [];
		const { site, field, change, submit, settled } = page((url) => {
			urls.push(url);
			return Promise.resolve(
				Response.json({
					...RECIPE,
					hf_id: 'zai-org/GLM-5.2',
					selection: { ...RECIPE.selection, variant: 'default' },
					env: { VLLM_ROCM_USE_AITER: '1' },
					argv: [
						'vllm',
						'serve',
						'zai-org/GLM-5.2-FP8',
						'--tensor-parallel-size=2',
						'--data-parallel-size',
						'2',
						'--trust-remote-code',
						'--port',
						'8100',
					],
				})
			);
		});
		try {
			field('paste').click();
			change('repo', 'https://recipes.vllm.ai/zai-org/GLM-5.2?variant=default&features=none');
			submit();
			await settled();
			expect(urls).toEqual([
				'https://recipes.vllm.ai/zai-org/GLM-5.2.json?variant=default&features=none&hardware=mi300x',
			]);
			expect(field('name').textContent).toBe('zai-org/GLM-5.2-FP8');
			expect(field('rate').textContent).toBe('$11.96/hr');
			expect(field('trust').hidden).toBe(false);
			expect(field('serve').textContent).toContain('-e VLLM_ROCM_USE_AITER=1');
			expect(field('serve').textContent).toContain('127.0.0.1:8100:8100');
			expect(field('verify').textContent).toContain('localhost:8100/v1/models');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('starts a local router for data-parallel recipes and checks the routed endpoint', async () => {
		const { site, field, change, submit, settled } = page(() =>
			Promise.resolve(
				Response.json({
					...RECIPE,
					argv: ['vllm', 'serve', INKLING, '--data-parallel-size', '8', '--port', '8100'],
					companions: [
						{
							label: 'vLLM Router',
							feature: 'strategy:single_node_dep',
							after: true,
							command: 'vllm-router --host 0.0.0.0 --port 8000',
						},
					],
				})
			)
		);
		try {
			field('paste').click();
			change('repo', RECIPE_URL);
			submit();
			await settled();
			expect(field('router-setup').hidden).toBe(false);
			expectParameterHelp(field('router'));
			expect(field('cloud-init').hidden).toBe(true);
			expect(field('serve').textContent).toContain('127.0.0.1:8100:8100');
			const router = field('router-copy').dataset.copyCommandText;
			expect(router).toContain('--host 127.0.0.1 --port 8000');
			expect(router).toContain('--intra-node-data-parallel-size 8');
			expect(router).toContain('--worker-urls http://127.0.0.1:8100');
			expect(field('verify').textContent).toContain('localhost:8000/v1/models');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('keeps head and worker commands separate instead of quoting one machine', async () => {
		const args = [
			'vllm',
			'serve',
			INKLING,
			'--tensor-parallel-size',
			'16',
			'--nnodes',
			'2',
			'--master-addr',
			'$HEAD_IP',
			'--node-rank',
		];
		const { site, field, change, submit, settled } = page(() =>
			Promise.resolve(
				Response.json({
					...RECIPE,
					argv: undefined,
					deploy_type: 'multi_node',
					node_count: 2,
					env: { GLOO_SOCKET_IFNAME: '$IFACE_NAME' },
					head_argv: [...args, '0'],
					worker_argvs: [[...args, '1', '--headless']],
				})
			)
		);
		try {
			field('paste').click();
			change('repo', `${RECIPE_URL}&strategy=multi_node_tp&nodes=2`);
			submit();
			await settled();
			expect(field('rate').textContent).toBe('');
			expect(field('terms').textContent).toContain('2 machines');
			expect(field('serve').textContent).toContain('--node-rank 0');
			change('node', '1', 'change');
			expect(field('serve-label').textContent).toContain('Worker 1');
			const command = field('serve').textContent;
			expect(command).toContain('--node-rank 1');
			expect(command).toContain('--headless');
			expectParameterHelp(field('serve'));
			expect(field('serve-copy').dataset.copyCommandText).toBe(command);
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([
		'https://recipes.vllm.ai/browse?q=mi300x',
		`https://recipes.vllm.ai.example.org/${INKLING}`,
		`https://user@recipes.vllm.ai/${INKLING}`,
		`https://recipes.vllm.ai:8443/${INKLING}`,
		`${RECIPE_URL}&hardware=b200`,
		`https://recipes.vllm.ai/${INKLING}?hardware=h200`,
	])('does not fetch a catalog, wrong GPU or untrusted URL: %s', async (recipe) => {
		const urls: string[] = [];
		const response = await handleModelFit(request({ recipe }), lookupBindings(), (url) => {
			urls.push(url);
			return Promise.resolve(Response.json(RECIPE));
		});
		expect(urls).toEqual([]);
		expect(response.status).toBe(422);
	});

	test.each([
		{
			args: ['--tensor-parallel-size', '8', '--trust_remote_code'],
			gpus: 8,
			port: 8000,
		},
		{
			args: ['--tensor_parallel_size', '8', '--trust_remote_code'],
			gpus: 8,
			port: 8000,
		},
		{
			args: [
				'--tensor_parallel_size=4',
				'--pipeline_parallel_size',
				'2',
				'--trust-remote-code',
			],
			gpus: 8,
			port: 8000,
		},
		{
			args: [
				'--tensor-parallel-size',
				'1',
				'-tp',
				'8',
				'--port',
				'8000',
				'--port=8100',
				'--trust_remote-code',
			],
			gpus: 8,
			port: 8100,
		},
	])(
		'matches vLLM option aliases and the final sizing and port values %#',
		async ({ args, gpus, port }) => {
			const response = await handleModelFit(
				request({ recipe: RECIPE_URL }),
				lookupBindings(),
				() =>
					Promise.resolve(
						Response.json({ ...RECIPE, argv: ['vllm', 'serve', INKLING, ...args] })
					)
			);
			expect(response.status).toBe(200);
			const { recipe } = (await response.json()) as { recipe: ServingRecipe };
			expect(recipe.gpus).toBe(gpus);
			expect(recipe.trustRemoteCode).toBe(true);
			expect(recipe.commands[0]).toContain(`127.0.0.1:${port}:${port}`);
			expect(recipe.checkCommand).toContain(`localhost:${port}/v1/models`);
		}
	);

	test.each([
		{ hardware: 'b200' },
		{ selection: { hardware: 'h200', adjusted: [] } },
		{ selection: { hardware: 'mi300x', adjusted: [{ param: 'variant' }] } },
		{ hf_id: 'other/model' },
		{ argv: ['sh', '-c', 'vllm serve nope'] },
		{ argv: ['vllm', 'serve', INKLING, '--tensor-parallel-size', 'not-a-number'] },
		{ argv: ['vllm', 'serve', INKLING, '--trust_remote_c'] },
		{ argv: ['vllm', 'serve', INKLING, '--tensor-parallel-siz', '8'] },
		{ argv: ['vllm', 'serve', INKLING, '--config', 'unreviewed.yaml'] },
		{ argv: ['vllm', 'serve', INKLING, '--config=unreviewed.yaml'] },
		{ argv: ['vllm', 'serve', INKLING, '--confi', 'unreviewed.yaml'] },
		{ docker_image: 'example.com/other/image' },
		{ companions: [{ command: 'start-another-service' }] },
		{ env: { LD_PRELOAD: 'unexpected' } },
	])('withholds mismatched or unsafe commands %#', async (fields) => {
		const response = await handleModelFit(
			request({ recipe: RECIPE_URL }),
			lookupBindings(),
			() => Promise.resolve(Response.json({ ...RECIPE, ...fields }))
		);
		expect(response.status).toBe(422);
		expect(await response.json()).not.toHaveProperty('recipe');
	});

	test('never follows redirects away from the recipe endpoint', async () => {
		const urls: string[] = [];
		const response = await handleModelFit(
			request({ recipe: RECIPE_URL }),
			lookupBindings(),
			(url, options) => {
				urls.push(url);
				expect(options.redirect).toBe('manual');
				return Promise.resolve(Response.redirect('https://example.org/another-recipe'));
			}
		);
		expect(response.status).toBe(503);
		expect(urls).toEqual([`https://recipes.vllm.ai/${INKLING}.json?hardware=mi300x`]);
	});

	test('respects explicit Omni GPU counts and keeps quoted JSON a single argument', async () => {
		const model = 'MiniMaxAI/MiniMax-H3-Image';
		const config = '{"mode":"layer","components":["dit","text_encoder"]}';
		const response = await handleModelFit(
			request({ recipe: `${VLLM_ORIGIN}/${model}?hardware=mi300x&variant=dlo` }),
			lookupBindings(),
			() =>
				Promise.resolve(
					Response.json({
						hf_id: model,
						hardware: 'mi300x',
						selection: { hardware: 'mi300x', variant: 'dlo' },
						task: 't2i',
						env: {},
						command: `vllm serve ${model} --num-gpus 1 --diffusion-offload-config '${config}' --omni`,
					})
				)
		);
		expect(await response.json()).toMatchObject({
			recipe: {
				gpus: 1,
				commands: [expect.stringContaining(`--diffusion-offload-config '${config}'`)],
			},
		});
	});

	test.each([
		['/path/to/MiniMax-H3', 200],
		['/path/to/another-model', 422],
		['/var/private', 422],
	] as const)('handles the Omni model directory %s', async (path, status) => {
		const model = 'MiniMaxAI/MiniMax-H3';
		const response = await handleModelFit(
			request({ recipe: `${VLLM_ORIGIN}/${model}?hardware=mi300x&variant=default` }),
			lookupBindings(),
			() =>
				Promise.resolve(
					Response.json({
						hf_id: model,
						hardware: 'mi300x',
						selection: { hardware: 'mi300x', variant: 'default' },
						task: 't2va',
						env: {},
						command: `vllm serve ${path} --trust-remote-code --num-gpus 4 --omni`,
					})
				)
		);
		expect(response.status).toBe(status);
		if (status === 200) {
			expect(await response.json()).toMatchObject({
				recipe: {
					checkpoint: model,
					gpus: 4,
					trustRemoteCode: true,
					note: expect.stringContaining(`hf download ${model} --local-dir ./MiniMax-H3`),
					commands: [expect.stringContaining('vllm serve ./MiniMax-H3')],
				},
			});
		}
	});

	test.each([
		{ model: 'Qwen/Qwen-Image', task: 't2i' },
		{ model: 'GensPI/Vidu-S3', task: null },
	])('keeps $model local without inventing an Omni GPU count', async ({ model, task }) => {
		const response = await handleModelFit(
			request({ recipe: `https://recipes.vllm.ai/${model}` }),
			lookupBindings(),
			() =>
				Promise.resolve(
					Response.json({
						hf_id: model,
						hardware: 'mi300x',
						selection: { hardware: 'mi300x', task },
						task,
						env: {},
						command: `vllm serve ${model} \\\n  --omni`,
					})
				)
		);
		expect(await response.json()).toMatchObject({
			recipe: {
				gpus: null,
				runtime: 'vLLM-Omni',
				commands: [expect.stringContaining('--host 127.0.0.1')],
			},
		});
	});
});

describe('Model fit page to Worker', () => {
	test('offers the pinned SGLang command and SPX requirements for GLM-5.2 PTPC', async () => {
		const { site, field, change, submit, settled } = page(glmHub);
		try {
			const url = `https://huggingface.co/${GLM}`;
			change('context', '8192');
			change('sequences', '4');
			field('paste').click();
			change('repo', url);
			submit();
			await settled();
			expect(field('name').textContent).toBe(GLM);
			expect(field('model-card').getAttribute('href')).toBe(url);
			expect(field('title').textContent).toBe('Memory estimate: 8 × MI300X');
			expect(field('precision-fixed').textContent).toContain('FP8');
			expect(field('value-weights').textContent).toBe('756.3 GB');
			// Each GPU holds 78 BF16 latent rows and 21 FP8 index rows per token.
			expect(field('value-cache').textContent).toBe('24.3 GB');
			expect(field('value-remaining').textContent).toBe('525.0 GB');
			expect(field('rate').textContent).toBe('$27.12/hr');
			expect(field('engine-options').hidden).toBe(true);
			expect(field('engine-fixed').textContent).toBe('SGLang');
			expect(field('launch').hidden).toBe(false);
			expect(field('cache-note').textContent).toContain('SGLang');
			const command = field('command').textContent ?? '';
			for (const flag of [
				'SGLANG_USE_AITER_FP8_PER_TOKEN=1',
				'python3 -m sglang.launch_server',
				`--model-path ${GLM}`,
				`--revision ${SHA}`,
				'--tp-size 8',
				'--quantization w8a8_fp8',
				'--attention-backend aiter',
				'--dsa-prefill-backend tilelang',
				'--dsa-decode-backend tilelang',
				'--host 127.0.0.1 --port 30000',
			]) {
				expect(command).toContain(flag);
			}
			expect(command).not.toContain('--trust-remote-code');
			expect(field('command-copy').dataset.copyCommandText).toBe(command);
			expect(field('launch-note').textContent).toContain('SPX');
			expectParameterHelp(field('command'));
			expect(field('launch-note').querySelector('code')?.textContent).toBe(
				'rocm-smi --showcomputepartition'
			);
			expect(field('cloud-init').hidden).toBe(true);
			change('context', '262144');
			expect(field('title').textContent).toBe('No single machine fits');
			expect(field('rate').textContent).toBe('');
			expect(field('launch').hidden).toBe(true);
			expect(field('command-copy').dataset.copyCommandText).toBe('');
			change('model', FIT_MODELS[0].id, 'change');
			expect(field('engine-options').hidden).toBe(false);
			expect(field('command').textContent).toContain('vllm serve');
			expect(field('cache-note').textContent).not.toContain('SGLang');
			expect(field('estimate-only').hidden).toBe(true);
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([
		{ engine: 'vllm', precision: 'fp8' },
		{ engine: 'sglang', precision: 'bf16' },
		{ engine: 'sglang', precision: 'fp8', context: 262_144 },
	] as const)('rejects incompatible GLM launch requests %#', async (settings) => {
		const response = await handleModelFit(
			request({ model: GLM, supportsCheckpoints: true, supportsMla: true }),
			lookupBindings(),
			glmHub
		);
		const { model } = (await response.json()) as { model: FitModel };
		expect(estimateFit(model, { ...DEFAULT_FIT_SETTINGS, ...settings }).command).toBe('');
	});

	test('switches launch and check commands together for a preset', async () => {
		const { site, field, change } = page();
		try {
			field('sglang').click();
			field('fp8').click();
			change('sequences', '6');
			const command = field('command').textContent ?? '';
			const check = field('check').textContent ?? '';
			expect(command).toContain(`--revision ${FIT_MODELS[0].revision}`);
			expect(command).toContain('--max-running-requests 6');
			expect(command).toContain('--quantization fp8');
			expect(check).toContain('localhost:30000/v1/models');
			expectParameterHelp(field('command'));
			expect(field('check-copy').dataset.copyCommandText).toBe(check);
			field('vllm').click();
			expect(field('command-copy').dataset.copyCommandText).toContain('fp8_per_tensor');
			expectParameterHelp(field('command'));
			expect(field('check-copy').dataset.copyCommandText).toContain('localhost:8000/');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('shows only weights for an unreviewed publisher of the same vision model', async () => {
		const id = 'other/Hy4.1-flash';
		const { site, field, change, submit, settled } = page(flashHub(id));
		try {
			field('paste').click();
			change('repo', `https://huggingface.co/${id}`);
			submit();
			await settled();
			expect(field('repo').getAttribute('aria-invalid')).toBe('false');
			expect(field('lookup-status').textContent).toBe('');
			expect(field('result').hidden).toBe(false);
			expect(field('name').textContent).toBe(id);
			expect(field('title').textContent).toBe('440.5 GB of model weights');
			expect(field('terms').textContent).toContain('MI300X compatibility: unverified');
			expect(field('rate').textContent).toBe('');
			expect(field('weights-only').hidden).toBe(false);
			expect(field('settings').hidden).toBe(true);
			expect(field('estimate').hidden).toBe(true);
			expect(field('recipe').hidden).toBe(true);
			expect(field('command-copy').dataset.copyCommandText).toBe('');
			expect(field('cloud-init').hidden).toBe(true);
			expect(field('cloud-view').hasAttribute('href')).toBe(false);
			expect(field('actions').hidden).toBe(true);

			change('model', 'Qwen/Qwen3-8B', 'change');
			expect(field('weights-only').hidden).toBe(true);
			expect(field('settings').hidden).toBe(false);
			expect(field('estimate').hidden).toBe(false);
			expect(field('command').textContent).toContain('vllm serve Qwen/Qwen3-8B');
			expect(field('cloud-init').hidden).toBe(false);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('sizes NemoChonk text inference without offering an unverified launch', async () => {
		const lookup = nativeHub(PARAMS, [
			...SHARDS,
			{ rfilename: 'consolidated.safetensors.index.json', size: 5_000_000 },
			{ rfilename: 'model.safetensors', size: 63_000_000_000 },
			{ rfilename: 'other/consolidated.safetensors', size: 63_000_000_000 },
		]);
		const { site, field, change, submit, settled } = page(lookup);
		try {
			field('fp8').click();
			change('context', '8192');
			change('sequences', '4');
			field('paste').click();
			change('repo', NEMO);
			submit();
			await settled();
			expect(field('name').textContent).toBe(NEMO);
			expect(field('context').value).toBe('8192');
			expect(field('sequences').value).toBe('4');
			expect(field('title').textContent).toBe('Memory estimate: 1 × MI300X');
			expect(field('total').textContent).toBe('90.8 GB of 192 GB');
			expect(field('value-remaining').textContent).toBe('101.2 GB');
			expect(field('value-weights').textContent).toBe('63.3 GB');
			expect(field('value-cache').textContent).toBe('0.3 GB');
			expect(field('hint-label-cache').textContent).toBe('Cache and state');
			expect(field('precision-fixed').textContent).toContain('MXFP4');
			expect(field('precision-options').hidden).toBe(true);
			expect(field('estimate-only').hidden).toBe(false);
			expect(field('rate').textContent).toBe('$2.99/hr');
			expect(field('launch').hidden).toBe(true);
			expect(field('command-copy').dataset.copyCommandText).toBe('');
			expect(field('contact').hidden).toBe(true);
			change('context', '1048576');
			// Four requests, each with 8 sparse layers (660 B/token) and 32 GDP states (887,808 B).
			expect(field('value-cache').textContent).toBe('22.3 GB');
			expect(field('detail-cache').textContent).toBe('22.3 GB · 11.6% of 192 GB');
			change('sequences', '128');
			expect(field('rate').textContent).toBe('');
			expect(field('contact').hidden).toBe(false);
			change('model', 'Qwen/Qwen3-8B', 'change');
			expect(field('precision-options').hidden).toBe(false);
			expect(field('hint-label-cache').textContent).toBe('KV cache');
			expect(field('estimate-only').hidden).toBe(true);
			expect(field('command').textContent).toContain('--quantization fp8_per_tensor');
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([
		{ parameters: undefined },
		{ parameters: null },
		{ weightBytes: -1 },
		{ headDim: undefined },
		{ revision: 'main; echo not-a-revision' },
		{ checkpoint: { precision: 'FP8' } },
		{ checkpoint: { precision: 'FP8', bytes: 756_277_445_507, mlaBytesPerTokenPerGpu: -1 } },
		{ checkpoint: { precision: 'FP8', bytes: 4_000_000_000, hybrid: { stateHeads: 8 } } },
	])('rejects incomplete sizing data without reporting a failed fit %#', async (fields) => {
		const { site, field, change, submit, settled } = page();
		try {
			const model = { ...FIT_MODELS[0], id: CUSTOM, revision: SHA, ...fields };
			Object.assign(site, { fetch: () => Promise.resolve(Response.json({ model })) });
			field('paste').click();
			change('repo', CUSTOM);
			submit();
			await settled();
			expect(field('lookup-status').textContent).toContain('Refresh');
			expect(field('repo').getAttribute('aria-invalid')).toBe('false');
			expect(field('result').hidden).toBe(true);
			change('sequences', '8');
			expect(field('result').hidden).toBe(true);
			change('model', 'Qwen/Qwen3-8B', 'change');
			expect(field('result').hidden).toBe(false);
			expect(field('value-weights').textContent).toBe('16.4 GB');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('opening model help does not submit a lookup or disable help while loading', async () => {
		const { site, field, calls, change, submit, settled } = page();
		try {
			field('paste').click();
			change('repo', CUSTOM);
			const form = field('lookup');
			const help = form.querySelector<HTMLButtonElement>('button[popovertarget]');
			const load = form.querySelector<HTMLButtonElement>('button[type="submit"]');
			help?.click();
			expect(calls).toHaveLength(0);
			submit();
			expect(load?.disabled).toBe(true);
			expect(help?.disabled).toBe(false);
			await settled();
			expect(load?.disabled).toBe(false);
			expect(field('name').textContent).toBe(CUSTOM);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('associates the specific lookup failure with the field until it changes', async () => {
		const { site, field, change, submit, settled } = page(nativeHub(PARAMS, []));
		try {
			field('paste').click();
			change('repo', NEMO);
			submit();
			await settled();
			expect(field('lookup-status').textContent).toContain('complete set of safetensors');
			expect(field('repo').getAttribute('aria-describedby')).toContain('fit-lookup-status');
			expect(field('repo').getAttribute('aria-invalid')).toBe('true');
			expect(field('result').hidden).toBe(true);
			change('repo', CUSTOM);
			expect(field('lookup-status').textContent).toBe('');
			expect(field('repo').getAttribute('aria-invalid')).toBe('false');
			expect(field('repo').getAttribute('aria-describedby')).toBeNull();
		} finally {
			await site.happyDOM.close();
		}
	});

	test('updates layout, command and price, and suppresses impossible setups', async () => {
		const { site, field, change } = page();
		try {
			expect(field('rate').textContent).toBe('$2.99/hr');
			expect(field('demo').getAttribute('href')).toBe('/private-inference/deepseek-r1');
			change('context', '32768');
			expect(field('title').querySelector('strong')?.textContent).toBe('2');
			expect(field('rate').textContent).toBe('$5.98/hr');
			expect(field('detail-reserve').textContent).toBe('54.4 GB · 14.2% of 384 GB');
			field('fp8').click();
			expect(field('rate').textContent).toBe('$2.99/hr');
			expect(field('command-copy').dataset.copyCommandText).toContain(
				'--quantization fp8_per_tensor'
			);
			change('sequences', '128');
			expect(field('title').textContent).toBe('No single machine fits');
			expect(field('launch').hidden).toBe(true);
			expect(field('command').textContent).toBe('');
			expect(field('bar-remaining').hidden).toBe(true);
			expect(field('detail-cache').textContent).toBe('1374.4 GB · 89.5% of 1536 GB');
			change('model', 'Qwen/Qwen3-8B', 'change');
			expect(field('title').textContent).toBe('Memory estimate: 4 × MI300X');
			expect(field('bar-remaining').hidden).toBe(false);
			expect(field('demo').getAttribute('href')).toBe('/private-inference/qwen3');
			expect(field('launch').hidden).toBe(false);
			expect(field('command').textContent).toContain('vllm serve Qwen/Qwen3-8B');
		} finally {
			await site.happyDOM.close();
		}
	});
	test('validates custom URLs and restores the preset without a second lookup', async () => {
		const { site, field, calls, submit, change, settled } = page();
		try {
			field('paste').click();
			expect(field('result').hidden).toBe(true);
			change('repo', 'https://example.com/other/model');
			submit();
			expect(field('repo').getAttribute('aria-invalid')).toBe('true');
			expect(calls).toHaveLength(0);
			change('repo', `https://huggingface.co/${CUSTOM}`);
			submit();
			await settled();
			expect(field('repo').getAttribute('aria-invalid')).toBe('false');
			expect(field('demo').getAttribute('href')).toBe('/private-inference');
			expect(field('name').textContent).toBe(CUSTOM);
			expect(field('command').textContent).toContain(`--revision ${SHA}`);
			expect(field('cloud-init').hidden).toBe(true);
			change('model', FIT_MODELS[0].id, 'change');
			expect(field('cloud-init').hidden).toBe(false);
			expect(field('command').textContent).toContain(`--revision ${FIT_MODELS[0].revision}`);
			expect(calls).toEqual([`${ORIGIN}${MODEL_LOOKUP_PATH}`]);
			field('paste').click();
			change('repo', 'another/model');
			expect(field('result').hidden).toBe(true);
		} finally {
			await site.happyDOM.close();
		}
	});
});
