/// <reference types="bun-types" />

import { describe, expect, setSystemTime, test } from 'bun:test';
import images from '@/data/recipes/images.json';
import { CLOUD_INIT_PATH } from '@/lib/fit-cloud-init.ts';
import type { FitModel } from '@/lib/fit-models.ts';
import { MODEL_LOOKUP_PATH } from '@/lib/fit-models.ts';
import { DEFAULT_FIT_SETTINGS, estimateFit, formatGB } from '@/lib/model-fit.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import {
	DEEPSEEK_MODEL,
	QWEN3_MODEL,
	recipePrompt,
	VLLM_ORIGIN,
	WORLDFLOW_MODEL,
} from '@/lib/serving-recipes.ts';
import { handleFitCloudInit } from '@/worker/fit-cloud-init.ts';
import type { HubFetch } from '@/worker/hugging-face.ts';
import type { ModelFitBindings } from '@/worker/model-fit.ts';
import { handleModelFit } from '@/worker/model-fit.ts';
import { ModelFitLimiter } from '@/worker/model-fit-limiter.ts';
import { buildRecipe } from '@/worker/vllm-recipes.ts';

const ORIGIN = 'https://hotaisle.xyz';
const CUSTOM = 'Qwen/Qwen3-4B';
const LIVE_MODEL = 'mindlab-research/Macaron-V1-Coding-Venti';
const LIVE_URL = `${VLLM_ORIGIN}/${LIVE_MODEL}?hardware=mi300x&variant=default`;
const MI300X_COUNT = /\d+ × MI300X/u;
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
const SERVED_MODEL_OPTION = /--served-model-name (?<name>\S+)/u;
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
	test('resolves only a complete, pinned OpenUncensored GGUF model', async () => {
		const repo = 'OpenUncensored/Qwen4-35B-A3B-Uncensored-GGUF';
		const revision = '81a0b3d826fcfb27cdc3a04ee91df94218a451d7';
		const url = `https://huggingface.co/${repo}/blob/${revision}/`;
		const lookup = (model: string) =>
			handleModelFit(request({ model, supportsWeightsOnly: true }), lookupBindings(), hub);
		const file = 'Qwen4-35B-A3B-Uncensored-Q4_K_M.gguf';
		expect(await (await lookup(url + file)).json()).toEqual({
			model: { id: `${repo}-Q4_K_M`, revision, weightBytes: 36_007_915_296 },
		});
		expect((await lookup(`${url}mtp-${file}`)).status).toBe(400);
		const ambiguous = await lookup(repo.toLowerCase());
		expect(ambiguous.status).toBe(422);
		expect(await ambiguous.text()).toContain('Q4_K_M, Q6_K or Q8_0');
		const unavailable = [repo, `${url}mtp-${file}`, `${url}mmproj-${file}`];
		const results = await Promise.all(
			unavailable.map((recipe) => handleModelFit(request({ recipe }), lookupBindings(), hub))
		);
		for (const response of results) {
			expect(response.status).toBe(422);
		}
	});

	test.each(['Q4_K_M', 'Q6_K', 'Q8_0'])(
		'serves only the selected OpenUncensored GGUF file for %s',
		async (precision) => {
			const repo = 'OpenUncensored/Qwen4-35B-A3B-Uncensored-GGUF';
			const revision = '81a0b3d826fcfb27cdc3a04ee91df94218a451d7';
			const file = `Qwen4-35B-A3B-Uncensored-${precision}.gguf`;
			const source = `https://huggingface.co/${repo}/blob/${revision}/${file}`;
			const response = await handleModelFit(
				request({ recipe: source }),
				lookupBindings(),
				hub
			);
			const { recipe }: { recipe: ServingRecipe } = await response.json();
			expect(recipe).toMatchObject({
				checkpoint: `${repo}-${precision}`,
				servedModelName: repo,
				engine: 'llama.cpp',
				manualOnly: true,
				precision,
				source,
				gpus: 1,
				trustRemoteCode: false,
			});
			expect(recipe.example).toBeUndefined();
			expect(recipe.commands[0]).toContain(source.replace('/blob/', '/resolve/'));
			expect(recipe.commands[0]).toContain(`--model /models/${file}`);
			expect(recipe.commands[0]).toContain(`--alias ${repo}`);
			expect(recipe.checkCommand).toContain(repo);
		}
	);

	test('keeps an OpenUncensored launch separate from base weights, adapters and live links', async () => {
		const checkpoint = 'OpenUncensored/Inkling-2-Mini-Uncensored';
		const source = `https://huggingface.co/${checkpoint}`;
		const lookup = (url: string) =>
			handleModelFit(request({ recipe: url }), lookupBindings(), hub);
		const response = await lookup(checkpoint.toLowerCase());
		const { recipe }: { recipe: ServingRecipe } = await response.json();
		expect(recipe).toMatchObject({
			checkpoint,
			engine: 'vLLM',
			gpus: 1,
			precision: 'NVFP4 / MXFP8',
			source,
			trustRemoteCode: false,
		});
		expect(recipe.commands[0]).toContain(`serve ${checkpoint}`);
		expect(recipe.commands[0]).toContain('--revision 8ffa938590c1e3f9c9a395d111a0f24742624293');
		expect(recipe.commands[0]).toContain('-e OMP_NUM_THREADS=4');
		expect(recipe.commands[0]).not.toContain('--trust-remote-code');
		expect((await lookup(`${source}-LoRA`)).status).toBe(422);
		expect((await lookup(`${VLLM_ORIGIN}/${checkpoint}?hardware=mi300x`)).status).toBe(422);
	});

	test('rejects a standalone lookup for the adapter even when its base is known', async () => {
		const model = 'openuncensored/qwen4-35b-a3b-uncensored-lora';
		const result = await handleModelFit(
			request({ model, supportsWeightsOnly: true }),
			lookupBindings(),
			hub
		);
		expect(result.status).toBe(422);
		expect(await result.text()).toContain('LoRA adapter requires Qwen/Qwen4-35B-A3B');
	});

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

	test.each([
		['int4', 'Q4_K_S', '00012', '0'],
		['int8', 'Q8_0', '00022', '0,1'],
	])(
		'serves the pinned Step %s GGUF without offering a stock vLLM launch',
		async (variant, quant, count, devices) => {
			const id = 'stepfun-ai/Step-3.5-Flash';
			const repository = `${id}-GGUF-${quant}`;
			const alias = `${id}-${variant.toUpperCase()}`;
			const source = `https://huggingface.co/${repository}`;
			const supported = [
				source,
				repository,
				`${source}/`,
				alias,
				`https://huggingface.co/${alias}`,
			];
			await Promise.all(
				supported.map(async (recipe) => {
					const response = await handleModelFit(
						request({ recipe }),
						lookupBindings(),
						hub
					);
					expect(response.status).toBe(200);
					const result: { recipe: ServingRecipe } = await response.json();
					const launch = result.recipe;
					expect(launch).toMatchObject({
						engine: 'llama.cpp',
						checkpoint: alias,
						servedModelName: repository,
						precision: quant,
						source,
						manualOnly: true,
						testedVersion: launch.launchVersion,
					});
					expect(launch.benchmark?.bareMetal).toBe(true);
					expect(launch.example).toBeUndefined();
					expect(launch.commands).toHaveLength(1);
					const [command] = launch.commands;
					expect(command).toContain(`${source}/resolve/${launch.memory?.revision}/`);
					expect(command).toContain(`ROCR_VISIBLE_DEVICES=${devices} `);
					expect(command).toContain(
						`--model /models/step3p5_flash_${quant}-00001-of-${count}.gguf`
					);
					expect(command).toContain(`--alias ${repository}`);
					expect(command).toContain('--gpu-layers all --fit off --split-mode layer');
					expect(command).toContain('-p 127.0.0.1:8080:8080');
					expect(command).toMatch(PINNED_CONTAINER);
					expect(launch.checkCommand).toContain('/v1/chat/completions');
					expect(launch.checkCommand).toContain(`"model":"${repository}"`);
				})
			);
			const blocked = [
				`${VLLM_ORIGIN}/${id}?variant=${variant}`,
				`${VLLM_ORIGIN}/${alias}`,
				`${VLLM_ORIGIN}/${repository}`,
			];
			await Promise.all(
				blocked.map(async (recipe) => {
					const response = await handleModelFit(
						request({ recipe }),
						lookupBindings(),
						hub
					);
					expect(response.status).toBe(422);
					expect(await response.json()).toEqual({
						error: expect.stringContaining('GGUF'),
					});
				})
			);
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

describe('MI300X cloud-init', () => {
	test.each([
		'recipe=__proto__&node=0',
		'recipe=GLM/GLM-5.2&node=1',
		'recipe=GLM/GLM-5.2&node=0&HF_TOKEN=secret',
		'recipe=Meta/Llama3.3-70B&node=0&omp=1&omp=1',
		'recipe=Meta/Llama3.3-70B&node=0&omp=https://example.org',
		'recipe=Qwen/Qwen3.8&node=0&omp=1',
		`recipe=${WORLDFLOW_MODEL}&node=0&omp=1`,
		'model=Qwen/Qwen3-8B&engine=vllm&precision=bf16&context=8192&sequences=1&omp=1&port=9000',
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

async function loadCookbookRecipe(recipe: string) {
	const response = await handleModelFit(request({ recipe }), lookupBindings(), hub);
	expect(response.status).toBe(200);
	const result = (await response.json()) as { recipe: ServingRecipe };
	return result.recipe;
}

const GLM53 = `${COOKBOOK}GLM/GLM-5.3`;
const GLM53_BALANCED = `${GLM53}#hw=mi300x&variant=default&quant=fp8&strategy=balanced&nodes=single&pdMode=unified&parsers=auto`;

describe('MI300X launch safety', () => {
	test.each(
		[
			GLM53,
			GLM53_BALANCED,
			GLM53_BALANCED.replace('parsers=auto', 'parsers=off'),
			`${GLM53}#hw=mi300x&strategy=low-latency`,
			`${COOKBOOK}GLM/GLM-5.1`,
			`${COOKBOOK}GLM/GLM-5.1#fp8-recommended`,
			'https://recipes.vllm.ai/zai-org/GLM-5?hardware=mi300x&variant=fp8',
			'https://recipes.vllm.ai/zai-org/GLM-5.1?hardware=mi300x&variant=fp8',
			'https://recipes.vllm.ai/zai-org/GLM-5.3?hardware=mi300x&variant=default',
		].flatMap((recipe) =>
			(recipe.includes('#') ? [false] : [false, true]).map((example) => ({ recipe, example }))
		)
	)('refuses stock commands for $recipe, example: $example', async ({ recipe, example }) => {
		const response = await handleModelFit(request({ recipe, example }), lookupBindings(), hub);
		expect(response.status).toBe(422);
		expect(await response.json()).toEqual({
			error: expect.stringContaining('GPU memory fault'),
		});
	});

	test.each(['zai-org/GLM-5-FP8', 'ZAI-ORG/glm-5.1-fp8', 'zai-org/GLM-5.3'])(
		'rejects a different live URL that resolves to %s',
		async (checkpoint) => {
			const data = { ...RECIPE, argv: ['vllm', 'serve', checkpoint] };
			const response = await handleModelFit(
				request({ recipe: RECIPE_URL }),
				lookupBindings(),
				() => Promise.resolve(Response.json(data))
			);
			expect(response.status).toBe(422);
			expect(await response.json()).toEqual({
				error: expect.stringContaining('GPU memory fault'),
			});
		}
	);

	test.each([
		['GLM-5.3', 'bf16', 'GLM-5.3-BF16'],
		['GLM-5.3-Flash', 'default', 'GLM-5.3-Flash'],
		['GLM-5.1', 'bf16', 'GLM-5.1'],
	])('retains unrelated %s %s selections', async (name, variant, model) => {
		const checkpoint = `zai-org/${model}`;
		const id = `zai-org/${name}`;
		const recipe = `https://recipes.vllm.ai/${id}?hardware=mi300x&variant=${variant}`;
		const data = {
			...RECIPE,
			hf_id: id,
			selection: { ...RECIPE.selection, variant },
			argv: ['vllm', 'serve', checkpoint],
		};
		const response = await handleModelFit(request({ recipe }), lookupBindings(), () =>
			Promise.resolve(Response.json(data))
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ recipe: { checkpoint } });
	});
});

describe('MI300X SGLang recipes', () => {
	test.each(['1.7b', 'vl'])(
		'requires consent for LFM3 %s with unified attention',
		async (variant) => {
			const recipe = await loadCookbookRecipe(`${COOKBOOK}LiquidAI/LFM3#variant=${variant}`);
			const [command] = recipe.commands;
			expect(recipe.trustRemoteCode).toBe(true);
			expect(command).toContain('--trust-remote-code');
			expect(command).toContain(`--entrypoint python3 ${images.sglang}`);
			expect(command).toContain('-e SGLANG_USE_AITER=1');
			expect(command).toContain('-e SGLANG_USE_AITER_UNIFIED_ATTN=1');
			expect(command).toContain('--attention-backend aiter');
			expect(command).toContain('--host 0.0.0.0 --port 30000');
		}
	);

	for (const [link, checkpoint, gpus, flag] of [
		['GLM/GLM-5.3-Flash', 'zai-org/GLM-5.3-Flash', 2, '--ep-size 2'],
		['GLM/GLM-5.2', 'zai-org/GLM-5.2-FP8', 8, '--cuda-graph-max-bs 128'],
		[
			'GLM/GLM-5.2#strategy=high-throughput&hw=mi300x',
			'zai-org/GLM-5.2-FP8',
			8,
			'--max-running-requests 256',
		],
		['DeepSeek/DeepSeek-R1#hw=mi300x', DEEPSEEK_MODEL, 4, '--tp 4'],
		['DeepSeek/DeepSeek-V4', 'sgl-project/DeepSeek-V4-Flash-FP8', 2, '--attn-dp-size 2'],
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
		['Qwen/Qwen3-Coder-Next', 'Qwen/Qwen3-Coder-Next', 1, '--tp 1'],
		[
			'Qwen/Qwen3-Coder-Next#hw=mi300x&quantization=fp8',
			'Qwen/Qwen3-Coder-Next-FP8',
			1,
			'--attention-backend triton',
		],
		['Qwen/Qwen2.5-VL', 'Qwen/Qwen2.5-VL-72B-Instruct', 1, '--mem-fraction-static 0.90'],
		['Qwen/Qwen2.5-VL#modelsize=32b', 'Qwen/Qwen2.5-VL-32B-Instruct', 1, '--tp 1'],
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
		`${COOKBOOK}Qwen/Qwen3-Coder-Next#mambaCache=v3`,
		`${COOKBOOK}DeepSeek/DeepSeek-R1#strategy=tp,mtp,mtp`,
		`${COOKBOOK}DeepSeek/DeepSeek-R1#strategy=ep`,
		`${COOKBOOK}DeepSeek/DeepSeek-R1#strategy=tp,unsafe`,
		`${COOKBOOK}DeepSeek/DeepSeek-R1#scenario=high-throughput&gpuCount=4`,
		`${COOKBOOK}DeepSeek/DeepSeek-R1#scenario=low-latency&thinking=enabled`,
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

describe('Measured MI300X recipes', () => {
	test.each([
		['Qwen3-Coder-Next#quantization=bf16', 1, 1025.09],
		['Qwen3-Coder#modelSize=30b&quantization=fp8', 1, 1055.62],
		['Qwen3-Coder#modelSize=480b&quantization=bf16', 8, 523.95],
		['Qwen3-Coder#modelSize=480b&quantization=fp8', 4, 361.71],
		['Qwen2.5-VL#modelsize=32b&quantization=bf16', 1, 520.31],
		['Qwen2.5-VL#modelsize=72b&quantization=bf16', 1, 244.96],
	] as const)('loads the measured SGLang profile for %s', async (variant, gpus, rate) => {
		const recipe = await loadCookbookRecipe(`${COOKBOOK}Qwen/${variant}`);
		expect(recipe.gpus).toBe(gpus);
		expect(recipe.testedVersion).toBe('1.0.1');
		expect(recipe.benchmark).toMatchObject({
			bareMetal: true,
			outputTokensPerSecond: { 16: rate },
		});
	});

	test.each([
		'Qwen3-Coder-Next#quantization=fp8&toolcall=disabled',
		'Qwen3-Coder-Next#quantization=fp8&mambaCache=v2',
		'Qwen3-Coder-Next#quantization=bf16&toolcall=disabled',
		'Qwen3-Coder#modelSize=30b&quantization=bf16&toolcall=enabled',
		'Qwen3-Coder#modelSize=30b&quantization=fp8&toolcall=enabled',
		'Qwen3-Coder#modelSize=480b&quantization=bf16&toolcall=enabled',
		'Qwen3-Coder#modelSize=480b&quantization=fp8&toolcall=enabled',
	])('does not transfer measurements to %s', async (variant) => {
		const recipe = await loadCookbookRecipe(`${COOKBOOK}Qwen/${variant}`);
		expect(recipe.testedAt).toBeUndefined();
		expect(recipe.testedVersion).toBeUndefined();
		expect(recipe.benchmark).toBeUndefined();
	});
});

describe('Nemotron Ultra API identity', () => {
	const checkpoint = 'nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16';
	const served = 'nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B';
	const source = `${VLLM_ORIGIN}/${checkpoint}?hardware=mi300x&variant=default`;
	const name = '--served-model-name';
	const stock = ['--trust-remote-code', '--tensor-parallel-size', '8'];
	function launch(options: string[], url = source, model = checkpoint) {
		return buildRecipe(
			{
				deploy_type: 'single_node',
				node_count: 1,
				docker_image: 'vllm/vllm-openai-rocm:latest',
				env: {},
				argv: ['vllm', 'serve', model, ...options, ...stock],
			},
			url
		);
	}

	test('keeps the BF16 checkpoint in live and pinned launches but shows the API ID', () => {
		for (const pin of [[], ['--revision', '77df655d5e9f8362164ed14dd8b48f8bce657498']]) {
			const recipe = launch([...pin, name, served]);
			expect(recipe.checkpoint).toBe(checkpoint);
			expect(recipe.servedModelName).toBe(served);
			expect(recipe.commands[0]).toContain(`serve ${checkpoint}`);
			expect(recipe.commands[0].match(SERVED_MODEL_OPTION)?.groups?.name).toBe(served);
			expect(recipe.note).toContain(`${served} as the model ID`);
		}
	});

	test.each([
		[checkpoint, served],
		['inclusionAI/Ring-1T-FP8', 'Ring-1T-FP8'],
	])('accepts either query order for the reviewed %s alias only', (model, alias) => {
		const url = `${VLLM_ORIGIN}/${model}?variant=default&hardware=mi300x`;
		expect(launch([name, alias], url, model).servedModelName).toBe(alias);
		expect(() => launch([name, alias], `${url}&strategy=latency`, model)).toThrow(
			'original vLLM guide'
		);
	});

	test('rejects missing, ambiguous and unreviewed server names', () => {
		for (const options of [
			[],
			[name, checkpoint],
			[name, served, checkpoint],
			[name, served, name, served],
			[name, served, '--trust-remote-code', '--served_model_name=other'],
			[name, served, '--trust-remote-code', '--served-model', 'other'],
		]) {
			expect(() => launch(options)).toThrow('original vLLM guide');
		}
		expect(() => launch([name, served], LIVE_URL)).toThrow('original vLLM guide');
		expect(() => launch([name, served], source, INKLING)).toThrow('original vLLM guide');
		expect(() => launch([name, 'MiniMax-H3'], RECIPE_URL, 'MiniMaxAI/MiniMax-H3')).toThrow();
	});
});

describe('MI300X vLLM recipes', () => {
	test.each([HY_FLASH, QWEN3_MODEL, DEEPSEEK_MODEL, 'openai/gpt-oss-20b'])(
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
							testedAt: '2026-12-27T05:13:25Z',
							testedVersion: '0.35.0',
							launchVersion: '0.35.0',
							benchmark: {
								bareMetal: false,
								outputTokensPerSecond: { 1: 100, 16: 500, 64: 1000 },
							},
						})
					)
			);
			expect(response.status).toBe(200);
			const { recipe } = (await response.json()) as { recipe: ServingRecipe };
			expect(recipe.example).toBeUndefined();
			expect(recipe.testedAt).toBeUndefined();
			expect(recipe.testedVersion).toBeUndefined();
			expect(recipe.benchmark).toBeUndefined();
			expect(recipe.commands[0]).toContain('--entrypoint vllm ');
			expect(recipe.commands[0]).not.toContain('untrusted script');
			expect(recipe.launchVersion).toBeUndefined();
			expect(recipe.commands[0]).not.toContain('--ipc host');
		}
	);

	test('rejects a worker serving a different checkpoint from the inspected head', async () => {
		const args = [
			'--tensor-parallel-size',
			'16',
			'--nnodes',
			'2',
			'--master-addr',
			'$HEAD_IP',
			'--node-rank',
		];
		const data = {
			...RECIPE,
			argv: undefined,
			deploy_type: 'multi_node',
			node_count: 2,
			head_argv: ['vllm', 'serve', INKLING, ...args, '0'],
			worker_argvs: [['vllm', 'serve', 'zai-org/GLM-5.3', ...args, '1', '--headless']],
		};
		const response = await handleModelFit(
			request({ recipe: `${RECIPE_URL}&strategy=multi_node_tp&nodes=2` }),
			lookupBindings(),
			() => Promise.resolve(Response.json(data))
		);
		expect(response.status).toBe(422);
		expect(await response.json()).not.toHaveProperty('recipe');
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
		{ argv: ['vllm', 'serve', INKLING, '--model', 'zai-org/GLM-5.3'] },
		{ argv: ['vllm', 'serve', INKLING, '--model_tag=zai-org/GLM-5.3'] },
		{ argv: ['vllm', 'serve', INKLING, '--model-t', 'zai-org/GLM-5.3'] },
		{ docker_image: 'example.com/other/image' },
		{ companions: [{ command: 'start-another-service' }] },
		{ env: { LD_PRELOAD: 'unexpected' } },
		{ env: { OMP_NUM_THREADS: '4' } },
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
		{ model: 'GensPI/Vidu-S3' },
		{ model: 'https://huggingface.co/genspi/vidu-s3/' },
		{ recipe: 'https://recipes.vllm.ai/GensPI/Vidu-S3' },
		{ recipe: 'https://recipes.vllm.ai/GensPI/Vidu-S3?hardware=mi300x&variant=pro' },
	])('declines a restricted model before fetching it: %j', async (input) => {
		const urls: string[] = [];
		const response = await handleModelFit(request(input), lookupBindings(), (url) => {
			urls.push(url);
			return Promise.resolve(Response.json(RECIPE));
		});
		expect(urls).toEqual([]);
		expect(response.status).toBe(422);
		expect(await response.json()).toEqual({ error: expect.stringContaining('US use') });
	});

	test.each([
		{ model: 'Qwen/Qwen-Image', task: 't2i' },
		{ model: 'Wan-AI/Wan2.2-T2V-A14B-Diffusers', task: null },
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
		const result = (await response.json()) as { recipe: ServingRecipe };
		const prompt = recipePrompt(result.recipe);
		expect(prompt).toContain('Confirm the MI300X count');
		expect(prompt).not.toMatch(MI300X_COUNT);
		expect(result).toMatchObject({
			recipe: {
				gpus: null,
				runtime: 'vLLM-Omni',
				commands: [expect.stringContaining('--host 127.0.0.1')],
			},
		});
	});
});

describe('Model fit checkpoint estimates', () => {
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

	test('preserves the window on a pasted model and refuses an older calculator', async () => {
		const id = 'other/Mixed';
		const config = {
			...CONFIG,
			architectures: ['LagunaForCausalLM'],
			model_type: 'laguna',
			num_hidden_layers: 4,
			layer_types: [
				'sliding_attention',
				'sliding_attention',
				'sliding_attention',
				'full_attention',
			],
			sliding_window: 512,
		};
		const lookup: HubFetch = (url) =>
			Promise.resolve(
				Response.json(
					url.includes('/raw/')
						? config
						: { id, sha: SHA, safetensors: { totalFileSize: 8_000_000_000 } }
				)
			);
		const old = await handleModelFit(
			request({ model: id, supportsCheckpoints: true }),
			lookupBindings(),
			lookup
		);
		expect(old.status).toBe(422);
		const response = await handleModelFit(
			request({ model: id, supportsCheckpoints: true, supportsWindow: true }),
			lookupBindings(),
			lookup
		);
		const { model } = (await response.json()) as { model: FitModel };
		expect(model.checkpoint?.window?.tokens).toBe(512);
		const settings = { ...DEFAULT_FIT_SETTINGS, sequences: 16 };
		expect(formatGB(estimateFit(model, { ...settings, context: 8192 }).cache)).toBe('0.6 GB');
		expect(formatGB(estimateFit(model, { ...settings, context: 32_768 }).cache)).toBe('2.2 GB');
		expect(estimateFit(model, settings).command).toBe('');
	});

	test('estimates a pasted mixed-attention model without inventing launch commands', async () => {
		const id = 'other/Linear';
		const text = {
			...CONFIG,
			model_type: 'qwen3_5_text',
			full_attention_interval: 4,
			linear_num_key_heads: 16,
			linear_num_value_heads: 32,
			linear_key_head_dim: 128,
			linear_value_head_dim: 128,
			linear_conv_kernel_dim: 4,
		};
		const lookup: HubFetch = (url) =>
			Promise.resolve(
				Response.json(
					url.includes('/raw/')
						? { architectures: ['Qwen3_5ForConditionalGeneration'], text_config: text }
						: { id, sha: SHA, safetensors: { totalFileSize: 8_000_000_000 } }
				)
			);
		const old = await handleModelFit(
			request({ model: id, supportsCheckpoints: true, supportsMla: true }),
			lookupBindings(),
			lookup
		);
		expect(old.status).toBe(422);
		const response = await handleModelFit(
			request({ model: id, supportsCheckpoints: true, supportsLinear: true }),
			lookupBindings(),
			lookup
		);
		const { model } = (await response.json()) as { model: FitModel };
		expect(model.id).toBe(id);
		expect(model.checkpoint?.linear).toBeDefined();
		const estimate = estimateFit(model, DEFAULT_FIT_SETTINGS);
		expect(estimate.command).toBe('');
		expect(
			estimateFit(model, { ...DEFAULT_FIT_SETTINGS, sequences: 16 }).cache
		).toBeGreaterThan(estimate.cache);
	});
});
