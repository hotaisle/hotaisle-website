/// <reference types="bun-types" />

import { describe, expect, setSystemTime, test } from 'bun:test';
import { sleep, spawnSync, YAML } from 'bun';
import { DOMRect, Window } from 'happy-dom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ModelDirectory } from '@/components/ModelDirectory.tsx';
import { ModelFit } from '@/components/ModelFit.tsx';
import images from '@/data/recipes/images.json';
import sglang from '@/data/recipes/sglang.json';
import vllm from '@/data/recipes/vllm.json';
import type { ModelPage } from '@/lib/fit-catalog.ts';
import { MODEL_PAGES } from '@/lib/fit-catalog.ts';
import { CLOUD_INIT_PATH } from '@/lib/fit-cloud-init.ts';
import type { ModelChoice } from '@/lib/fit-directory.ts';
import { groupDirectory, MODEL_CHOICES, MODEL_DIRECTORY } from '@/lib/fit-directory.ts';
import type { ThroughputUpdate } from '@/lib/fit-history.ts';
import type { FitModel } from '@/lib/fit-models.ts';
import { FIT_MODELS, MODEL_LOOKUP_PATH } from '@/lib/fit-models.ts';
import { DEFAULT_FIT_SETTINGS, estimateFit, mi300xRental } from '@/lib/model-fit.ts';
import { PENANCE_ALIAS, PENANCE_BASE, PENANCE_MODEL, PENANCE_SHA256 } from '@/lib/penance.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import {
	DEEPSEEK_MODEL,
	DEEPSEEK_TEMPLATE,
	QWEN3_MODEL,
	QWEN3_TEMPLATE,
	recipePrompt,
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
import { buildRecipe } from '@/worker/vllm-recipes.ts';
import {
	experimentalRecipes,
	historicalRecipes,
	histories,
} from '../../scripts/recipe_history_site.ts';

const ORIGIN = 'https://hotaisle.xyz';
const RENDER_TIME = /^\d+\.\d{2} s$/u;
const SAMPLED_MEMORY = /^\d+\.\d{2} GiB$/u;
const CUSTOM = 'Qwen/Qwen3-4B';
const LIVE_MODEL = 'mindlab-research/Macaron-V1-Coding-Venti';
const LIVE_URL = `${VLLM_ORIGIN}/${LIVE_MODEL}?hardware=mi300x&variant=default`;
const R1 = {
	standard: {
		id: 'sglang-deepseek-r1-0528',
		engine: 'SGLang',
		selection: `${SGLANG_ROOT}DeepSeek/DeepSeek-R1`,
		version: '1.0.1',
		gpus: 4,
		port: 30_000,
		boot: 'DeepSeek/DeepSeek-R1',
	},
	aiter: {
		id: 'sglang-deepseek-r1-0528-aiter',
		engine: 'SGLang',
		selection: DEEPSEEK_TEMPLATE,
		version: '17c0bb6bf (patched)',
		gpus: 8,
		port: 8000,
		boot: null,
	},
	vllm: {
		id: 'vllm-deepseek-ai-deepseek-r1-r1_0528',
		engine: 'vLLM',
		selection: `${VLLM_ORIGIN}/deepseek-ai/DeepSeek-R1?hardware=mi300x&variant=r1_0528`,
		version: '0.36.0+rocm101',
		gpus: 4,
		port: 8000,
		boot: 'deepseek-ai/DeepSeek-R1-0528-r1_0528',
	},
};
const APPROVAL_BEFORE_RENTAL = /approval.*team.*hourly rate.*minimum charge.*rent/u;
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
const LAUNCH_OPTION = /(?<!\S)(?:--?[A-Za-z][\w.-]*|[A-Z][A-Z0-9_]*(?==))/gu;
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

function modelChoice(value: string) {
	const choice = MODEL_CHOICES.find((entry) => entry.value === value);
	if (!choice) {
		throw new Error(`Missing model choice for ${value}`);
	}
	return choice;
}

// A newer compatible measurement supersedes the published number, but a
// different launch belongs in history, never in the selected server's table.
function measurement(id: string, concurrency: number) {
	const historical = historicalRecipes.get(id)?.run;
	const current = histories
		.find(({ selection }) => selection === id)
		?.events.find((event) =>
			historical ? event.at === historical.testedAt : event.status === 'current'
		);
	const rate = current?.throughput?.find(([count]) => count === concurrency)?.[1];
	const date = current?.measuredAt ?? historical?.testedAt;
	if (!(date && rate)) {
		throw new Error(`No current ${concurrency}-request measurement for ${id}`);
	}
	return { date, rate, host: current?.bareMetal ? 'bare metal' : 'a virtual machine' };
}

function configuration(doc: Document, value: string) {
	for (const input of doc.querySelectorAll<HTMLInputElement>('input[name="configuration"]')) {
		if (input.value === value) {
			return input;
		}
	}
	throw new Error(`Missing configuration for ${value}`);
}

function page(
	hubFetch: HubFetch = hub,
	standalone = true,
	suffix = '',
	guide?: ModelPage,
	directory = '',
	retest?: { value: string; result: ThroughputUpdate }
) {
	const path = guide?.url ?? '/will-it-fit';
	const site = new Window({ url: standalone ? `${ORIGIN}${path}${suffix}` : `${ORIGIN}/` });
	const actions: Record<string, string>[] = [];
	const metrics: string[] = [];
	const counts: RequestInit[] = [];
	const demand: Record<string, string>[] = [];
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
				if (params.has('recipe')) {
					demand.push(Object.fromEntries(params));
				}
				counts.push(init);
				metrics.push(...params.getAll('metric'));
				return Promise.resolve(new Response(null, { status: 204 }));
			}
			if (url === '/api/attribution') {
				actions.push(Object.fromEntries(new URLSearchParams(String(init.body))));
				return Promise.resolve(new Response(null, { status: 204 }));
			}
			calls.push(url);
			if (url.startsWith('/recipe-launch/') && url.endsWith('.json')) {
				const launch = experimentalRecipes.get(
					url.slice('/recipe-launch/'.length, -'.json'.length)
				);
				return Promise.resolve(
					launch ? Response.json(launch.recipe) : new Response(null, { status: 404 })
				);
			}
			const lookup = new Request(url, init);
			lookup.headers.set('Origin', ORIGIN);
			return handleModelFit(lookup, env, hubFetch);
		},
	});
	doc.body.innerHTML =
		renderToStaticMarkup(createElement(ModelFit, { standalone, guide })) + directory;
	if (retest) {
		const search = doc.querySelector<HTMLInputElement>('#fit-model');
		if (!search?.dataset.choices) {
			throw new Error('Missing model picker');
		}
		const choices: ModelChoice[] = JSON.parse(search.dataset.choices);
		const selected = choices.find(({ value }) => value === retest.value);
		if (!selected?.testedAt) {
			throw new Error('Missing tested model');
		}
		selected.benchmarks = { retest: retest.result };
		search.dataset.choices = JSON.stringify(choices);
	}
	initializeModelFit(doc);
	initializeModelFit(doc);
	const field = (id: string) => {
		const node = doc.querySelector<HTMLInputElement>(`[id="fit-${id}"]`);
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
		const node = site.document.querySelector('#fit-output');
		if (!node) {
			throw new Error('Missing model fit output');
		}
		if (node.getAttribute('aria-busy') !== 'true') {
			return Promise.resolve();
		}
		const { promise, resolve } = Promise.withResolvers<void>();
		const observer = new site.MutationObserver(() => {
			if (node.getAttribute('aria-busy') !== 'true') {
				observer.disconnect();
				resolve();
			}
		});
		observer.observe(node, { attributes: true, attributeFilter: ['aria-busy'] });
		return promise;
	};
	return {
		field,
		calls,
		site,
		change,
		submit,
		settled,
		events,
		actions,
		doc,
		metrics,
		counts,
		demand,
	};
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

describe('InferenceX benchmarks', () => {
	test.each([
		['16', '16'],
		['17', '4'],
		['16&replay=32', '4'],
	])('restores only a published concurrency from replay=%s', async (input, expected) => {
		const { site, field, settled } = page(
			undefined,
			true,
			`?model=inferencex-dsr1-tp8&replay=${input}`
		);
		try {
			await settled();
			expect(field('client-copy').dataset.copyCommandText).toContain(`CONC=${expected}\n`);
			expect(new URLSearchParams(site.location.search).get('replay')).toBe(
				expected === '4' ? null : expected
			);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('changes the reference and copy command together without changing the serving command', async () => {
		const { site, field, change, settled } = page(
			undefined,
			true,
			'?model=inferencex-dsr1-tp8'
		);
		try {
			await settled();
			expect(field('replay').hidden).toBe(false);
			const server = field('serve').textContent;
			const source = field('replay-source').getAttribute('href');
			expect(field('client-copy').dataset.copyCommandText).toContain('CONC=4\n');
			change('replay-point', '16', 'change');
			expect(field('client-copy').dataset.copyCommandText).toContain('CONC=16\n');
			expect(new URLSearchParams(site.location.search).get('replay')).toBe('16');
			expect(field('replay-source').getAttribute('href')).not.toBe(source);
			expect(field('serve').textContent).toBe(server);
			expect(field('replay-rate').textContent).toContain('output tokens/s per GPU');
			change('model', 'Qwen/Qwen3-8B', 'change');
			expect(new URLSearchParams(site.location.search).has('replay')).toBe(false);
			expect(field('recipe').hidden).toBe(true);
		} finally {
			await site.happyDOM.close();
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
			command:
				`curl -q --silent --show-error --connect-timeout 5 -H 'Content-Type: application/json' ` +
				`--data-binary "@$work/body" http://127.0.0.1:8000/v1/audio/speech`,
			links: {
				'-q': 'https://curl.se/docs/manpage.html#--disable',
				'--silent': 'https://curl.se/docs/manpage.html#--silent',
				'--show-error': 'https://curl.se/docs/manpage.html#--show-error',
				'--connect-timeout': 'https://curl.se/docs/manpage.html#--connect-timeout',
				'-H': 'https://curl.se/docs/manpage.html#--header',
				'--data-binary': 'https://curl.se/docs/manpage.html#--data-binary',
			},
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

	test('links each -d in a sample pipeline to the utility that runs it', async () => {
		const { site, field, doc } = page();
		try {
			const code = field('command');
			const hints = doc.createElement('div');
			hints.id = 'sample-references';
			doc.body.append(hints);
			const command = `work=$(mktemp -d)\nbase64 < input.wav | tr -d '\\r\\n' | base64 -d > "$work/sample"`;
			renderParameters(code, hints, command, 'curl');
			expect(code.textContent).toBe(command);
			expect(
				Array.from(
					code.querySelectorAll('button'),
					(button) => helpTarget(button)?.querySelector('a')?.pathname
				)
			).toEqual([
				'/software/coreutils/manual/html_node/mktemp-invocation.html',
				'/software/coreutils/manual/html_node/tr-invocation.html',
				'/software/coreutils/manual/html_node/base64-invocation.html',
			]);
		} finally {
			await site.happyDOM.close();
		}
	});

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

describe('Will it fit? in-page guide selection', () => {
	const entries = MODEL_DIRECTORY.entries.filter(({ checkpoint }) =>
		[DEEPSEEK_MODEL, 'stepfun-ai/Step-3.5-Flash-INT4'].includes(checkpoint)
	);
	const directory = renderToStaticMarkup(createElement(ModelDirectory, groupDirectory(entries)));

	test('selects filtered and blocked configurations without leaving the calculator', async () => {
		const { doc, field, site, settled } = page(
			undefined,
			true,
			'?utm_source=guide#models',
			undefined,
			directory
		);
		try {
			const search = doc.querySelector<HTMLInputElement>('#model-directory-search');
			if (!search) {
				throw new Error('Missing model directory search');
			}
			search.value = 'DeepSeek AITER';
			search.dispatchEvent(new site.Event('input') as unknown as Event);
			const card = doc.querySelector<HTMLElement>(
				`[data-model-families] [data-checkpoint="${DEEPSEEK_MODEL}"] h4`
			);
			expect(card?.closest('a')?.search).toBe(`?model=${R1.aiter.id}`);
			card?.closest('a')?.click();
			await settled();
			expect(site.location.pathname).toBe('/will-it-fit');
			expect(site.location.hash).toBe('');
			expect(site.location.search).toBe(`?utm_source=guide&model=${R1.aiter.id}`);
			expect(doc.activeElement).toBe(field('workspace'));
			expect(search.value).toBe('DeepSeek AITER');
			expect(field('tested').textContent).toContain(R1.aiter.version);
			const blocked = 'vllm-stepfun-ai-step-3.5-flash-int4';
			search.value = 'Step 3.5 Flash INT4 vLLM';
			search.dispatchEvent(new site.Event('input') as unknown as Event);
			doc.querySelector(`[data-model-choice="${blocked}"]`)?.closest('a')?.click();
			expect(site.location.search).toContain(`model=${blocked}`);
			expect(field('tabs').hidden).toBe(false);
			expect(field('history').hidden).toBe(true);
			expect(field('recipe').hidden).toBe(true);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('keeps native modified links and defaults to the first configuration on a card', async () => {
		const { doc, field, site, settled } = page(
			undefined,
			true,
			'#models',
			undefined,
			directory
		);
		try {
			const link = doc.querySelector<HTMLAnchorElement>(
				`[data-checkpoint="${DEEPSEEK_MODEL}"] a`
			);
			const first =
				link?.parentElement?.querySelector<HTMLElement>('[data-model-choice]')?.dataset
					.modelChoice;
			if (!(link && first)) {
				throw new Error('Missing DeepSeek guide');
			}
			const { href } = link;
			const intercepted: boolean[] = [];
			doc.addEventListener('click', (event) => {
				intercepted.push(event.defaultPrevented);
				event.preventDefault();
			});
			for (const init of [
				{ metaKey: true },
				{ ctrlKey: true },
				{ shiftKey: true },
				{ altKey: true },
				{ button: 1 },
			]) {
				link.dispatchEvent(
					new site.MouseEvent('click', {
						...init,
						cancelable: true,
						bubbles: true,
					}) as unknown as Event
				);
			}
			expect(intercepted).toEqual([false, false, false, false, false]);
			expect(link.href).toBe(href);
			expect(site.location.hash).toBe('#models');
			link.click();
			if (field('output').getAttribute('aria-busy') === 'true') {
				await settled();
			}
			expect(intercepted).toContain(true);
			expect(new URL(site.location.href).searchParams.get('model')).toBe(first);
		} finally {
			await site.happyDOM.close();
		}
	});
});

describe('Will it fit? checkpoint configurations', () => {
	test('offers an approval-first compute prompt on the server-rendered R1 guide', async () => {
		const guide = MODEL_PAGES.find(({ checkpoint }) => checkpoint === DEEPSEEK_MODEL);
		const site = new Window({ url: ORIGIN });
		try {
			const doc = site.document as unknown as Document;
			doc.body.innerHTML = renderToStaticMarkup(
				createElement(ModelFit, { guide, standalone: true })
			);
			const prompt = doc.querySelector('#fit-prompt')?.textContent;
			expect(doc.querySelector<HTMLElement>('#fit-ai-prompt')?.hidden).toBe(false);
			expect(prompt).toContain('Hot Aisle CLI');
			expect(prompt).toMatch(APPROVAL_BEFORE_RENTAL);
			expect(prompt).toContain('one VM with 4 × MI300X');
			expect(prompt).toContain(`${DEEPSEEK_MODEL} (SGLang`);
			expect(prompt).toContain('Verify SSH');
			expect(
				doc.querySelector<HTMLButtonElement>('#fit-prompt-copy')?.dataset.copyCommandText
			).toBe(prompt);
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([true, false])(
		'switches between two SGLang variants and vLLM without losing focus (standalone: %s)',
		async (standalone) => {
			const { doc, site, field, change, settled } = page(undefined, standalone);
			try {
				change('model', R1.standard.selection, 'change');
				await settled();
				expect(configuration(doc, R1.standard.selection).checked).toBe(true);
				const aiter = configuration(doc, R1.aiter.selection);
				const label = aiter.closest('label');
				expect(label?.textContent).toContain('SGLang AITER');
				expect(label?.querySelector('.fit-tested')?.getAttribute('data-tested-at')).toBe(
					modelChoice(R1.aiter.selection).testedAt
				);
				aiter.focus();
				aiter.click();
				await settled();
				expect(doc.activeElement).toBe(aiter);
				expect(field('tested').textContent).toContain(R1.aiter.version);
				expect(field('cloud-copy').dataset.copyCommandText).toBeUndefined();
				expect(site.location.search).toBe(`?model=${R1.aiter.id}`);

				configuration(doc, R1.vllm.selection).click();
				await settled();
				expect(field('name').textContent).toBe(DEEPSEEK_MODEL);
				expect(field('tested').textContent).toContain(`vLLM ${R1.vllm.version}`);
				expect(field('repo').value).toBe(R1.vllm.selection);
				expect(cloudInitURL(field).searchParams.get('recipe')).toBe(R1.vllm.boot);
				expect(site.location.search).toBe(`?model=${R1.vllm.id}`);
				change('repo', 'private/replacement');
				expect(field('configuration').hidden).toBe(true);
			} finally {
				await site.happyDOM.close();
			}
		}
	);

	test('does not show the tested default on a shared SGLang override', async () => {
		const model = 'Qwen/Qwen3-Coder-30B-A3B-Instruct';
		const guide = MODEL_PAGES.find(({ checkpoint }) => checkpoint === model);
		const source = `${SGLANG_ROOT}Qwen/Qwen3-Coder#modelSize=30b&quantization=bf16`;
		const query = `?source=guide&model=${modelChoice(source).id}&tool-call=on#models`;
		const { doc, site, field } = page(undefined, true, query, guide);
		try {
			const sglangOption = configuration(doc, source);
			const label = sglangOption.closest('label');
			expect(sglangOption.checked).toBe(true);
			expect(label?.textContent).toContain('Untested');
			expect(label?.querySelector('.fit-tested')).toBeNull();
			expect(field('serve').textContent).toContain('--tool-call-parser qwen3_coder');
			expect(field('cloud-init').hidden).toBe(true);
			expect(field('configuration').querySelector('[value*="quantization=fp8"]')).toBeNull();

			configuration(doc, model).click();
			expect(field('command').textContent).toContain(model);
			expect(site.location.search).not.toContain('tool-call');
			expect(label?.querySelector('.fit-tested')).not.toBeNull();
			sglangOption.click();
			expect(field('serve').textContent).not.toContain('--tool-call-parser');
			expect(field('tested').hidden).toBe(false);
			expect(label?.textContent).not.toContain('Untested');
			expect(guide?.url).toBe(site.location.pathname);
			expect(site.location.hash).toBe('#models');
			expect(site.location.search).toContain('source=guide');
			field('tool-call').click();
			expect(label?.querySelector('.fit-tested')).toBeNull();
			expect(field('tested').hidden).toBe(true);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('keeps the pinned alternative available during and after a failed pasted live lookup', async () => {
		const guide = MODEL_PAGES.find(({ checkpoint }) => checkpoint === LIVE_MODEL);
		const pinned = `${VLLM_ORIGIN}/${LIVE_MODEL}?hardware=mi300x&variant=fp8`;
		const { doc, field, site, change, submit, settled } = page(
			() => Promise.resolve(new Response(null, { status: 503 })),
			true,
			'',
			guide
		);
		try {
			change('repo', `${VLLM_ORIGIN}/${LIVE_MODEL}?variant=default`);
			submit();
			const live = configuration(doc, LIVE_URL);
			const reviewed = configuration(doc, pinned);
			expect(live.checked).toBe(true);
			expect(live.closest('label')?.textContent).toContain('Live');
			expect(live.closest('label')?.querySelector('.fit-tested')).toBeNull();
			expect(reviewed.closest('[inert], [hidden]')).toBeNull();
			await settled();
			expect(field('result').hidden).toBe(true);
			expect(field('configuration').hidden).toBe(false);
			expect(field('name').textContent).toBe(LIVE_MODEL);
			reviewed.click();
			expect(field('lookup-status').textContent).toBe('');
			expect(field('serve').textContent).toContain('--quantization fp8_per_channel');
			expect(field('tested').hidden).toBe(false);
			expect(site.location.search).toBe(`?model=${modelChoice(pinned).id}`);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('keeps an unavailable vLLM link separate from its manual llama.cpp alternative', async () => {
		const checkpoint = 'stepfun-ai/Step-3.5-Flash-INT4';
		const guide = MODEL_PAGES.find((entry) => entry.checkpoint === checkpoint);
		const live = `${VLLM_ORIGIN}/stepfun-ai/Step-3.5-Flash?hardware=mi300x&variant=int4`;
		const manual = MODEL_CHOICES.find(({ id }) => id === 'llama-cpp-step-3-5-flash-int4');
		if (!(guide && manual)) {
			throw new Error(`Missing manual launch for ${checkpoint}`);
		}
		const query = `?model=${modelChoice(live).id}&omp=1`;
		const { doc, site, field } = page(undefined, true, query, guide);
		try {
			const blocked = configuration(doc, live);
			const alternative = configuration(doc, manual.value);
			expect(blocked.checked).toBe(true);
			expect(blocked.closest('label')?.textContent).toContain('Launch unavailable');
			expect(field('lookup-status').textContent).toContain('GGUF');
			expect(field('lookup-status').textContent).not.toContain('GPU memory fault');
			expect(field('result').hidden).toBe(true);
			expect(alternative.closest('label')?.textContent).toContain('Manual launch');
			expect(field('configuration').querySelector('[value*="variant=int8"]')).toBeNull();
			alternative.click();
			expect(field('lookup-status').textContent).toBe('');
			expect(field('name').textContent).toBe(checkpoint);
			expect(field('title').textContent).toContain('llama.cpp');
			expect(field('cloud-init').hidden).toBe(true);
			expect(field('cloud-copy').dataset.copyCommandText).toBeUndefined();
			expect(site.location.search).toBe(`?model=${manual.id}`);
			blocked.click();
			expect(field('serve-copy').dataset.copyCommandText).toBeFalsy();
			expect(field('tested').hidden).toBe(true);
			expect(field('lookup-status').textContent).not.toBe('');
		} finally {
			await site.happyDOM.close();
		}
	});
});

describe('Will it fit? model search', () => {
	test.each([
		['Q4_K_S', 'int4'],
		['Q8_0', 'int8'],
	])('finds only the measured %s recipe by its Hugging Face ID', async (quant, variant) => {
		const { field, change, site } = page();
		try {
			field('model').focus();
			change('model', `stepfun-ai/Step-3.5-Flash-GGUF-${quant}`);
			const matches = field('model-options').querySelectorAll(
				'[role="option"]:not([hidden])'
			);
			expect(Array.from(matches, (item) => item.id)).toEqual([
				`fit-option-llama-cpp-step-3-5-flash-${variant}`,
			]);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('keeps the selected label ready to replace without filtering the list by it', async () => {
		const { field, site } = page();
		try {
			const input = field('model');
			const selected = input.value;
			input.focus();
			expect(input.value).toBe(selected);
			expect(input.selectionStart).toBe(0);
			expect(input.selectionEnd).toBe(selected.length);
			field('model-clear').click();
			expect(input.value).toBe('');
			field('option-qwen3-8b').click();
			input.click();
			expect(input.value).toBe(modelChoice('Qwen/Qwen3-8B').label);
			expect(input.selectionStart).toBe(0);
			expect(input.selectionEnd).toBe(input.value.length);
			const list = field('model-options');
			const chosen = field('option-qwen3-8b');
			expect(list.querySelector('[hidden]')).toBeNull();
			expect(list.querySelectorAll('[aria-selected="true"]')).toHaveLength(1);
			expect(chosen.getAttribute('aria-selected')).toBe('true');
			expect(input.getAttribute('aria-activedescendant')).toBe(chosen.id);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('reopens a saved search on the chosen match instead of the first result', async () => {
		const { field, change, site } = page();
		try {
			const input = field('model');
			input.focus();
			change('model', 'qwen estimate');
			const list = field('model-options');
			const [first, second] = list.querySelectorAll<HTMLElement>(
				'[role="option"]:not([hidden])'
			);
			second.click();
			input.click();
			expect(input.value).toBe('qwen estimate');
			expect(input.getAttribute('aria-activedescendant')).toBe(second.id);
			const press = (key: string) =>
				input.dispatchEvent(new site.KeyboardEvent('keydown', { key }) as unknown as Event);
			press('ArrowUp');
			expect(input.getAttribute('aria-activedescendant')).toBe(first.id);
			expect(list.querySelector('[aria-selected="true"]')).toBe(second);
			press('Enter');
			input.click();
			expect(list.querySelectorAll('[aria-selected="true"]')).toHaveLength(1);
			expect(list.querySelector('[aria-selected="true"]')).toBe(first);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('clears a closed picker without opening it until the next search', async () => {
		const { field, change, site } = page();
		try {
			const input = field('model');
			const clear = field('model-clear');
			clear.focus();
			clear.click();
			expect(input.ownerDocument.activeElement).toBe(input);
			expect(input.value).toBe('');
			expect(input.getAttribute('aria-expanded')).toBe('false');
			expect(field('model-popup').hidden).toBe(true);
			change('model', 'qwen');
			expect(input.getAttribute('aria-expanded')).toBe('true');
			const chosen = field('option-qwen3-8b');
			chosen.click();
			expect(site.location.search).toBe('?model=qwen3-8b');
			clear.click();
			expect(input.value).toBe('');
			expect(field('model-popup').hidden).toBe(true);
			expect(site.location.search).toBe('');
			input.blur();
			expect(input.value).toBe('');
			expect(field('result').hidden).toBe(true);
			expect(field('wait').hidden).toBe(false);
			input.focus();
			expect(input.value).toBe('');
			expect(field('model-popup').hidden).toBe(false);
			expect(chosen.hasAttribute('aria-selected')).toBe(false);
			expect(input.hasAttribute('aria-activedescendant')).toBe(false);
			chosen.click();
			expect(site.location.search).toBe('?model=qwen3-8b');
			expect(field('result').hidden).toBe(false);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('clears the open picker and model settings but keeps the sort and page link', async () => {
		const { field, change, calls, site } = page(
			undefined,
			true,
			'?model=qwen3-8b&tested=1&source=guide&engine=sglang&precision=fp8&omp=1#models'
		);
		try {
			const input = field('model');
			const clear = field('model-clear');
			const historyLength = site.history.length;
			input.focus();
			change('model', DEEPSEEK_MODEL);
			clear.focus();
			expect(input.value).toBe(DEEPSEEK_MODEL);
			clear.click();
			expect(input.ownerDocument.activeElement).toBe(input);
			expect(input.value).toBe('');
			expect(input.getAttribute('aria-expanded')).toBe('true');
			expect(input.hasAttribute('aria-activedescendant')).toBe(false);
			expect(field('model-options').querySelector('[hidden]')).toBeNull();
			expect(field('model-options').querySelector('[aria-selected="true"]')).toBeNull();
			input.blur();
			expect(input.value).toBe('');
			expect(field('model-popup').hidden).toBe(true);
			expect(site.location.href).toBe(`${ORIGIN}/will-it-fit?tested=1&source=guide#models`);
			expect(site.history.length).toBe(historyLength);
			expect(calls).toHaveLength(0);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('clears the recipe and its launch instructions before accepting a manual model', async () => {
		const { field, change, site, settled } = page(
			undefined,
			true,
			'?model=sglang-deepseek-r1-0528'
		);
		try {
			await settled();
			expect(field('recipe').hidden).toBe(false);
			expect(field('repo').value).not.toBe('');
			field('model-clear').click();
			field('repo').focus();
			expect(field('model').value).toBe('');
			expect(field('repo').value).toBe('');
			expect(field('recipe').hidden).toBe(true);
			expect(field('result').hidden).toBe(true);
			expect(site.location.search).toBe('');
			change('repo', CUSTOM);
			expect(site.location.search).toBe('?model=custom');
			expect(field('repo').value).toBe(CUSTOM);
		} finally {
			await site.happyDOM.close();
		}
	});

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
			input.click();
			expect(input.value).toBe('QWEN/Qwen3-8b estimate');
			expect(input.getAttribute('aria-activedescendant')).toBe('fit-option-qwen3-8b');
			expect(site.location.search).toBe('?model=qwen3-8b');
			expect(calls).toHaveLength(0);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('resumes the last search after clicking away until the query is cleared', async () => {
		const { field, change, site } = page();
		try {
			const input = field('model');
			const selected = input.value;
			input.focus();
			change('model', DEEPSEEK_MODEL);
			input.blur();
			expect(input.value).toBe(selected);
			input.focus();
			expect(input.value).toBe(DEEPSEEK_MODEL);
			const list = field('model-options');
			const firstVisible = list.querySelector('[role="option"]:not([hidden])');
			expect(firstVisible?.id).toBeTruthy();
			expect(input.getAttribute('aria-activedescendant')).toBe(firstVisible?.id ?? null);
			change('model', '');
			input.blur();
			input.focus();
			expect(input.value).toBe('');
			expect(field('model-options').querySelector('[hidden]')).toBeNull();
			expect(site.location.search).toBe('');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('browses families alphabetically and navigates matching sizes numerically', async () => {
		const { field, change, site } = page();
		try {
			const input = field('model');
			input.focus();
			const list = field('model-options');
			const options = [...list.children];
			const qwen = field('option-qwen3-8b');
			const wan = field('option-vllm-wan-ai-wan2.2-t2v-a14b-diffusers-default');
			expect(options.indexOf(qwen)).toBeLessThan(options.indexOf(wan));
			expect(wan.hasAttribute('data-family-start')).toBe(true);

			change('model', 'wan2');
			expect(wan.hasAttribute('data-family-start')).toBe(false);

			change('model', 'qwen3 estimate');
			const matches = list.querySelectorAll('[role="option"]:not([hidden])');
			const ids = Array.from(matches, (option) => option.id);
			const sizes = [qwen.id, 'fit-option-qwen3-14b', 'fit-option-qwen3-32b'];
			expect(ids.filter((id) => sizes.includes(id))).toEqual(sizes);
			expect(list.querySelector('[data-family-start]:not([hidden])')).toBeNull();
			for (const id of ids) {
				expect(input.getAttribute('aria-activedescendant')).toBe(id);
				input.dispatchEvent(
					new site.KeyboardEvent('keydown', { key: 'ArrowDown' }) as unknown as Event
				);
			}
		} finally {
			await site.happyDOM.close();
		}
	});

	test('puts tested recipes first in both keyboard and visual order without changing the selection', async () => {
		const { field, change, calls, site } = page();
		try {
			const input = field('model');
			const list = field('model-options');
			const sort = field('tested-first');
			input.focus();
			const original = [...list.children];
			const selected = list.querySelector('[aria-selected="true"]');
			expect(selected).not.toBeNull();
			const firstTested = original.find((option) => option.querySelector('.fit-tested'));
			if (!firstTested) {
				throw new Error('Expected a tested recipe in the model picker');
			}
			sort.click();
			expect(input.getAttribute('aria-expanded')).toBe('true');
			expect(list.firstElementChild).toBe(firstTested);
			expect(firstTested.hasAttribute('data-family-start')).toBe(false);
			input.dispatchEvent(
				new site.KeyboardEvent('keydown', { key: 'ArrowDown' }) as unknown as Event
			);
			expect(input.getAttribute('aria-activedescendant')).toBe(firstTested.id);
			expect(list.querySelector('[aria-selected="true"]')).toBe(selected);
			change('model', DEEPSEEK_MODEL);
			const configurations = Object.values(R1);
			for (const { id, selection, version } of configurations) {
				const { testedAt } = modelChoice(selection);
				if (!testedAt) {
					throw new Error(`Missing published test date for ${id}`);
				}
				const option = field(`option-${id}`);
				expect(option.hidden).toBe(false);
				expect(option.hasAttribute('data-family-start')).toBe(false);
				const badge = option.querySelector('.fit-tested');
				const local = new Date(testedAt).toLocaleDateString(undefined, {
					dateStyle: 'long',
				});
				const details = `Tested on ${local} · ${version}`;
				expect(badge?.textContent).toBe('Tested');
				expect(option.textContent).not.toContain(version);
				expect(badge?.getAttribute('title')).toBe(details);
				expect(option.getAttribute('aria-description')).toContain(details);
			}
			sort.focus();
			sort.click();
			expect(field('model-popup').hidden).toBe(false);
			expect(input.ownerDocument.activeElement).toBe(input);
			expect(input.value).toBe(DEEPSEEK_MODEL);
			expect(list.firstElementChild).toBe(original[0]);
			const firstVisible = list.querySelector('[role="option"]:not([hidden])');
			expect(firstVisible?.id).toBeTruthy();
			expect(input.getAttribute('aria-activedescendant')).toBe(firstVisible?.id ?? null);
			expect(site.location.search).toBe('');
			input.blur();
			sort.click();
			expect(field('model-popup').hidden).toBe(true);
			input.focus();
			expect(list.firstElementChild).toBe(firstTested);
			for (const { id, engine, version } of configurations) {
				change('model', `${DEEPSEEK_MODEL} ${engine} ${version}`);
				for (const recipe of configurations) {
					expect(field(`option-${recipe.id}`).hidden).toBe(recipe.id !== id);
				}
			}
			change('model', LIVE_MODEL);
			const untested = field(`option-${modelChoice(LIVE_URL).id}`);
			expect(untested.hidden).toBe(false);
			expect(untested.querySelector('.fit-tested')).toBeNull();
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
			input.click();
			expect(input.value).toBe('nonexistent checkpoint');
			expect(field('model-options').hidden).toBe(true);
			expect(site.location.search).toBe('');
			expect(calls).toHaveLength(0);
		} finally {
			await site.happyDOM.close();
		}
	});
});

describe('Will it fit? model links', () => {
	test.each([
		['MiniMax-H3', 'default', 'h3-license'],
		['MiniMax-H3-Image', 'default', 'console/license'],
		['MiniMax-H3-Image', 'dlo', 'console/license'],
	])('shows the correct license application only for %s (%s)', async (name, variant, path) => {
		const model = `MiniMaxAI/${name}`;
		const { change, doc, settled, site } = page(() =>
			Promise.resolve(
				Response.json({
					hf_id: model,
					hardware: 'mi300x',
					selection: { hardware: 'mi300x', variant },
					task: 't2i',
					env: {},
					command: `vllm serve ${model} --num-gpus 4 --omni`,
				})
			)
		);
		try {
			change('model', `${VLLM_ORIGIN}/${model}?hardware=mi300x&variant=${variant}`, 'change');
			await settled();
			const visible = '[data-fit-license]:not([hidden])';
			const notice = doc.querySelector(visible);
			expect(doc.querySelectorAll(visible)).toHaveLength(1);
			expect(notice?.querySelector('a')?.href).toBe(`https://platform.minimax.io/${path}`);
			expect(notice?.textContent).toContain('wait for approval before renting');
			change('model', 'Qwen/Qwen3-8B', 'change');
			expect(doc.querySelector(visible)).toBeNull();
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each(['complete', 'replace', 'clear'] as const)(
		'keeps the guide in place during a remote selection: %s',
		async (action) => {
			const guide = MODEL_PAGES.find(({ checkpoint }) => checkpoint === HY_FLASH);
			const { field, change, site, settled } = page(undefined, true, '', guide);
			try {
				const output = field('output');
				const original = field('serve').textContent;
				change('model', QWEN3_TEMPLATE, 'change');
				expect(field('heading').textContent).toBe('Hy4.1-flash');
				expect(field('result').hidden).toBe(false);
				expect(field('wait').hidden).toBe(true);
				expect(field('loading-name').textContent).toBe(QWEN3_MODEL);
				expect(field('serve').textContent).toBe(original);
				expect(output.getAttribute('aria-busy')).toBe('true');
				expect(field('rent').hidden).toBe(true);
				expect(field('rent-link').hasAttribute('href')).toBe(false);
				expect(field('serve-copy').closest('[inert]')).toBe(output);
				expect(field('context').closest('[inert]')).not.toBeNull();
				expect(field('model').closest('[inert]')).toBeNull();
				expect(field('lookup-status').textContent).toBe('');
				if (action === 'complete') {
					await settled();
					expect(field('name').textContent).toBe(QWEN3_MODEL);
					expect(field('serve').textContent).toContain(QWEN3_MODEL);
				} else {
					if (action === 'replace') {
						change('model', 'Qwen/Qwen3-8B', 'change');
					} else {
						field('model-clear').click();
					}
					await site.happyDOM.waitUntilComplete();
					expect(field('result').hidden).toBe(action === 'clear');
					expect(field('recipe').hidden).toBe(true);
					expect(site.location.search).toBe(action === 'clear' ? '' : '?model=qwen3-8b');
					if (action === 'replace') {
						expect(field('name').textContent).toBe('Qwen/Qwen3-8B');
					}
				}
				expect(output.getAttribute('aria-busy')).toBe('false');
				expect(output.hasAttribute('inert')).toBe(false);
				expect(field('options').hasAttribute('inert')).toBe(false);
				expect(field('lookup-status').textContent).toBe('');
			} finally {
				await site.happyDOM.close();
			}
		}
	);

	test('a second remote selection can finish without waiting for the first request', async () => {
		const { promise, resolve } = Promise.withResolvers<Response>();
		const { field, change, site, settled, calls } = page(() => promise);
		try {
			change('model', LIVE_URL, 'change');
			change('model', QWEN3_TEMPLATE, 'change');
			await settled();
			expect(calls).toHaveLength(2);
			expect(field('name').textContent).toBe(QWEN3_MODEL);
			resolve(new Response(null, { status: 503 }));
			await site.happyDOM.waitUntilComplete();
			expect(field('lookup-status').textContent).toBe('');
			expect(field('result').hidden).toBe(false);
			expect(field('serve').textContent).toContain(QWEN3_MODEL);
			expect(
				field('lookup').querySelector('button[type="submit"]')?.hasAttribute('disabled')
			).toBe(false);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('sizes a recipe independently of its tested hardware, launch and cloud-init', async () => {
		const { site, field, change, settled } = page();
		let link: string;
		let total: string | null;
		try {
			expect(field('import').hasAttribute('open')).toBe(false);
			expect(field('sizing').hasAttribute('open')).toBe(true);
			expect(field('sizing-toggle').hidden).toBe(true);
			expect(field('rental').hidden).toBe(true);
			change('model', QWEN3_TEMPLATE, 'change');
			await settled();
			expect(field('recipe').hasAttribute('open')).toBe(false);
			expect(field('rental').hidden).toBe(false);
			expect(field('sizing').contains(field('workload'))).toBe(true);
			expect(field('sizing').hasAttribute('open')).toBe(false);
			expect(field('sizing').firstElementChild).toBe(field('sizing-toggle'));
			expect(field('sizing-toggle').hidden).toBe(false);
			field('sizing-toggle').click();
			expect(field('sizing').hasAttribute('open')).toBe(true);
			expect(field('workload').hidden).toBe(false);
			expect(field('memory').hidden).toBe(false);
			expect(field('memory-summary').textContent).toContain('1 × MI300X');
			expect(field('weight-files').getAttribute('href')).toContain(`${QWEN3_MODEL}/tree/`);
			const initial = field('total').textContent;
			const measured = field('throughput-16').textContent;
			const launch = field('serve').textContent;
			const boot = cloudInitURL(field).href;
			change('context', '32768');
			change('sequences', '128');
			total = field('total').textContent;
			expect(total).not.toBe(initial);
			expect(field('memory-summary').textContent).toContain('4 × MI300X');
			expect(field('title').textContent).toContain('1 × MI300X');
			expect(field('benchmark').hidden).toBe(false);
			expect(field('serve').textContent).toBe(launch);
			expect(cloudInitURL(field).href).toBe(boot);
			expect(field('throughput-16').textContent).toBe(measured);
			await site.happyDOM.waitUntilComplete();
			link = site.location.search;
			expect(link).toContain('open=sizing');
			field('sizing-toggle').click();
			await site.happyDOM.waitUntilComplete();
			expect(field('sizing').hasAttribute('open')).toBe(false);
			expect(site.location.search).toContain('closed=sizing');
			expect(site.location.search).not.toContain('open=sizing');
			expect(field('sequences').value).toBe('128');
		} finally {
			await site.happyDOM.close();
		}

		const restored = page(undefined, true, link);
		try {
			await restored.settled();
			expect(restored.field('sizing').hasAttribute('open')).toBe(true);
			expect(restored.field('total').textContent).toBe(total);
			expect(restored.field('count').textContent).toBe('128');
			restored.change('model', 'Qwen/Qwen3-8B', 'change');
			expect(restored.field('recipe-memory').hidden).toBe(true);
			expect(restored.field('options').contains(restored.field('workload'))).toBe(true);
			expect(restored.field('sizing-toggle').hidden).toBe(true);
			expect(restored.field('sizing').hasAttribute('open')).toBe(true);
			expect(restored.field('rental').hidden).toBe(true);
			expect(restored.field('model-notes').hidden).toBe(false);
		} finally {
			await restored.site.happyDOM.close();
		}
	});

	test.each(
		MODEL_PAGES.flatMap((guide) =>
			(guide.recipes.length ? guide.recipes : [undefined]).map((target) => ({
				guide,
				target,
				slug: guide.slug,
				selection: target?.selection ?? guide.checkpoint,
			}))
		)
	)('opens $slug on $selection without a lookup', async ({ guide, target }) => {
		const { field, doc, calls, site, change } = page(undefined, true, '', guide);
		try {
			const { checkpoint, estimate, recipes } = guide;
			const repository =
				target?.recipe.engine === 'llama.cpp' ? target.recipe.servedModelName : checkpoint;
			const label =
				target?.recipe.engine === 'llama.cpp' && target.recipe.source.includes('/blob/')
					? `${repository} · ${target.recipe.precision}`
					: checkpoint;
			expect(field('name').textContent).toBe(label);
			expect(field('name').getAttribute('href')).toBe(`https://huggingface.co/${repository}`);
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
			if (target) {
				const { selection } = target;
				const approved = experimentalRecipes.get(modelChoice(selection).id);
				const recipe = approved?.recipe ?? target.recipe;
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
				if (approved) {
					expect(field('launcher').getAttribute('href')).toBe(
						`/recipe-launch/${modelChoice(selection).id}.sh`
					);
					expect(field('serve').textContent).toContain('sha256sum --check');
					expect(field('model').dataset.recipes).not.toContain(target.recipe.commands[0]);
				}
				await waitForReference(site);
				expectParameterHelp(field('serve'));
				expectParameterHelp(field('verify'));
				if (recipe.manualOnly) {
					expect(recipe.example).toBeUndefined();
					expect(field('tools').hidden).toBe(true);
				}
				if (recipe.manualOnly || new URL(selection).hash) {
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
			expect(field('ai-prompt').hidden).toBe(false);
			change('model', 'Qwen/Qwen3-8B', 'change');
			expect(field('heading').textContent).toBe('Qwen3-8B');
			expect(field('ai-prompt').hidden).toBe(true);
			expect(field('prompt').textContent).toBe('');
			expect(field('prompt-copy').dataset.copyCommandText).toBeUndefined();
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
		const { site, change, field } = page(undefined, true, '?model=custom&source=guide#models');
		try {
			expect(field('import').hasAttribute('open')).toBe(true);
			change('model', 'Qwen/Qwen3-8B', 'change');
			expect(field('import').hasAttribute('open')).toBe(false);
			expect(site.location.search).toBe('?model=qwen3-8b&source=guide');
			expect(site.location.hash).toBe('#models');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('restores sizing, engine, cloud-init and picker order from a shared estimate', async () => {
		const original = page(undefined, true, '?source=guide#models');
		let link: URL;
		let command: string;
		let boot: string;
		try {
			const { field, change, site } = original;
			const entries = site.history.length;
			change('model', 'Qwen/Qwen3-8B', 'change');
			field('sglang').click();
			field('fp8').click();
			change('context', '16384');
			change('sequences', '7');
			field('cloud-omp').click();
			field('tested-first').click();
			link = new URL(site.location.href);
			expect(site.history.length).toBe(entries);
			expect(link.hash).toBe('#models');
			expect(Object.fromEntries(link.searchParams)).toEqual({
				source: 'guide',
				model: 'qwen3-8b',
				engine: 'sglang',
				precision: 'fp8',
				context: '16384',
				sequences: '7',
				omp: '1',
				tested: '1',
			});
			command = field('command').textContent;
			boot = cloudInitURL(field).href;
		} finally {
			await original.site.happyDOM.close();
		}
		const { site, field, calls, change } = page(undefined, true, link.search + link.hash);
		try {
			expect(field('command').textContent).toBe(command);
			expect(field('command').textContent).toContain('--max-running-requests 7');
			expect(field('check').textContent).toContain('localhost:30000');
			expect(field('count').textContent).toBe('7');
			expect(field('context').value).toBe('16384');
			expect(field('cloud-omp').checked).toBe(true);
			expect(cloudInitURL(field).href).toBe(boot);
			field('model').focus();
			expect(
				field('model-options').firstElementChild?.querySelector('.fit-tested')
			).not.toBeNull();
			field('model').blur();
			field('tested-first').click();
			field('cloud-omp').click();
			field('vllm').click();
			field('bf16').click();
			change('context', String(DEFAULT_FIT_SETTINGS.context));
			change('sequences', String(DEFAULT_FIT_SETTINGS.sequences));
			expect(site.location.search).toBe('?source=guide&model=qwen3-8b');
			expect(site.location.hash).toBe('#models');
			expect(calls).toHaveLength(0);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('drops invalid, ambiguous and out-of-range controls instead of passing them to the command', async () => {
		const { site, field, calls } = page(
			undefined,
			true,
			'?model=qwen3-8b&engine=sglang&engine=vllm&precision=fp8%3Becho&context=1000&sequences=129&omp=1&omp=1'
		);
		try {
			expect(field('vllm').checked).toBe(true);
			expect(field('bf16').checked).toBe(true);
			expect(field('command').textContent).toContain('--max-num-seqs 4');
			expect(field('command').textContent).toContain('--max-model-len 8192');
			expect(field('command').textContent).not.toContain('echo');
			expect(cloudInitURL(field).searchParams.has('omp')).toBe(false);
			expect(calls).toHaveLength(0);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('shares the workload but keeps precision and worker selection specific to each launch', async () => {
		const original = page();
		let query: string;
		try {
			const { change, settled, site, field } = original;
			field('fp8').click();
			change('sequences', '8');
			change('model', `${SGLANG_ROOT}Qwen/Qwen3.8`, 'change');
			await settled();
			change('node', '1', 'change');
			query = site.location.search;
			const settings = new URLSearchParams(query);
			expect(settings.has('precision')).toBe(false);
			expect(settings.get('sequences')).toBe('8');
		} finally {
			await original.site.happyDOM.close();
		}
		const { site, field, change, settled } = page(undefined, true, query);
		try {
			await settled();
			expect(field('node-picker').hidden).toBe(false);
			for (const action of ['recipe', 'cloud-init']) {
				expect(field('node-picker').compareDocumentPosition(field(action))).toBe(
					site.Node.DOCUMENT_POSITION_FOLLOWING
				);
			}
			expect(field('node').value).toBe('1');
			expect(field('serve-copy').dataset.copyCommandText).toContain('--node-rank 1');
			expect(field('serve-label').textContent).toContain('Worker 1');
			expect(field('sequences').value).toBe('8');
			change('model', 'Qwen/Qwen3-8B', 'change');
			expect(field('node-picker').hidden).toBe(true);
			const settings = new URLSearchParams(site.location.search);
			expect(settings.get('model')).toBe('qwen3-8b');
			expect(settings.has('node')).toBe(false);
			expect(settings.get('sequences')).toBe('8');
			expect(field('command').textContent).toContain('--max-num-seqs 8');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('never saves unvalidated cookbook parameters, even while the request is pending', async () => {
		const { change, submit, site, field, settled } = page();
		try {
			change('repo', `${SGLANG_ROOT}Meta/Llama3.3-70B?token=private`);
			submit();
			expect(site.location.href).not.toContain('private');
			await settled();
			expect(field('result').hidden).toBeTrue();
			expect(site.location.href).not.toContain('private');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('keeps a pasted MiniMax cookbook distinct from the experimental guide on reload', async () => {
		const recipe = `${SGLANG_ROOT}MiniMax/MiniMax-M3`;
		const guide = MODEL_PAGES.find(({ recipes }) =>
			recipes.some(({ selection }) => selection === recipe)
		);
		if (!guide) {
			throw new Error('Missing MiniMax guide');
		}
		const query = new URLSearchParams({ model: 'custom', recipe });
		const { site, field, settled } = page(undefined, true, `?${query}`, guide);
		try {
			await settled();
			expect(field('serve').textContent).toContain('--quantization mxfp8');
			expect(field('title').textContent).toContain('8 × MI300X');
			expect(field('launcher').hidden).toBeTrue();
		} finally {
			await site.happyDOM.close();
		}
	});

	test('reopens a pasted cookbook variant without activating its default installer', async () => {
		const original = page(undefined, true, '?source=guide#models');
		const recipe = `${SGLANG_ROOT}Meta/Llama3.3-70B`;
		let query: string;
		try {
			const { change, submit, settled, site } = original;
			change('repo', `${recipe}?utm_source=private#toolcall=disabled`);
			submit();
			await settled();
			query = site.location.search;
			expect(query).not.toContain('private');
			expect(new URLSearchParams(query).get('recipe')).toBe(`${recipe}#toolcall=disabled`);
		} finally {
			await original.site.happyDOM.close();
		}
		const { site, change, settled, field } = page(undefined, true, `${query}#models`);
		try {
			await settled();
			expect(field('serve').textContent).toContain('--model-path meta-llama/');
			expect(field('serve').textContent).not.toContain('--tool-call-parser');
			expect(field('cloud-init').hidden).toBe(true);
			change('repo', 'private/replacement');
			expect(site.location.href).toBe(
				`${ORIGIN}/will-it-fit?source=guide&model=custom#models`
			);
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([
		['https://huggingface.co/qwen/Qwen3-8B', 'qwen3-8b'],
		[DEEPSEEK_MODEL, 'sglang-deepseek-r1-0528-aiter'],
		[`${SGLANG_ROOT}Qwen/Qwen3-Coder-Next#quantization=fp8`, 'sglang-qwen3-coder-next-fp8'],
	])('normalizes a pasted menu match %s to its existing link', async (input, id) => {
		const { site, change, submit, settled } = page();
		try {
			change('repo', input);
			submit();
			await settled();
			expect(site.location.search).toBe(`?model=${id}`);
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([
		`https://huggingface.co/${CUSTOM}`,
		`${SGLANG_ROOT}unknown/model`,
		'https://docs.sglang.io.example.org/cookbook/autoregressive/GLM/GLM-5.3',
		RECIPE_URL,
	])('never replays a non-cookbook or unlisted recipe: %s', async (recipe) => {
		const query = new URLSearchParams({ model: 'custom', recipe });
		const { site, calls, field } = page(undefined, true, `?${query}`);
		try {
			expect(calls).toHaveLength(0);
			expect(field('repo').value).toBe('');
			expect(field('result').hidden).toBe(true);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('restores sizing for a private model only after the user supplies its ID again', async () => {
		const original = page(glmHub);
		let query: string;
		try {
			const { change, submit, settled, site } = original;
			change('repo', GLM);
			submit();
			await settled();
			change('context', '1048576');
			change('sequences', '2');
			query = site.location.search;
			expect(Object.fromEntries(new URLSearchParams(query))).toEqual({
				model: 'custom',
				context: '1048576',
				sequences: '2',
			});
		} finally {
			await original.site.happyDOM.close();
		}
		const { site, field, calls, change, submit, settled } = page(glmHub, true, query);
		try {
			expect(calls).toHaveLength(0);
			expect(field('repo').value).toBe('');
			change('repo', GLM);
			submit();
			await settled();
			expect(field('context').value).toBe('1048576');
			expect(field('sequences').value).toBe('2');
			expect(field('name').textContent).toBe(GLM);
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
	test('attributes a tested launcher copy to its recipe', async () => {
		const recipe = 'vllm-gpt-oss-20b';
		const { site, field, settled, demand } = page(undefined, true, `?model=${recipe}`);
		try {
			await settled();
			field('tested-serve-copy').dispatchEvent(
				new site.Event('hotaisle:command-copied') as unknown as Event
			);
			expect(demand).toContainEqual({
				placement: 'standalone',
				recipe,
				action: 'launch_copy',
			});
		} finally {
			await site.happyDOM.close();
		}
	});

	test('refuses blocked recipes without starting a remote lookup', async () => {
		const { site, change, submit, calls, events, field, settled } = page();
		try {
			change('repo', `${VLLM_ORIGIN}/stepfun-ai/Step-3.5-Flash?hardware=mi300x&variant=int4`);
			submit();
			await settled();
			expect(field('result').hidden).toBeTrue();
			expect(calls).toEqual([]);
			expect(events.some(({ name }) => name === 'model_fit_lookup')).toBeFalse();
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([true, false])(
		'records anonymous demand per recipe and ignores repeat actions and estimates, standalone=%s',
		async (standalone) => {
			const { site, field, change, settled, actions, events, demand, counts, submit } = page(
				hub,
				standalone
			);
			try {
				site.localStorage.setItem('hotaisle:analytics', 'denied');
				const placement = standalone ? 'standalone' : 'homepage';
				const a = modelChoice(RECIPE_URL);
				const b = modelChoice(`${SGLANG_ROOT}Qwen/Qwen3.8`);
				const copied = () =>
					field('serve-copy').dispatchEvent(
						new site.Event('hotaisle:command-copied') as unknown as Event
					);
				change('model', 'qwen');
				expect(demand).toEqual([]);
				change('model', a.value, 'change');
				await settled();
				const rent = field('rent-link');
				rent.addEventListener('click', (event) => event.preventDefault());
				rent.click();
				rent.click();
				copied();
				copied();
				change('model', b.value, 'change');
				await settled();
				copied();
				change('model', a.value, 'change');
				await settled();
				change('model', FIT_MODELS[1].id, 'change');
				copied();
				rent.click();
				change('repo', CUSTOM);
				submit();
				await settled();
				copied();
				expect(demand).toEqual([
					{ placement, recipe: a.id, action: 'search' },
					{ placement, recipe: a.id, action: 'loaded' },
					{ placement, recipe: a.id, action: 'rent_click' },
					{ placement, recipe: a.id, action: 'launch_copy' },
					{ placement, recipe: b.id, action: 'search' },
					{ placement, recipe: b.id, action: 'loaded' },
					{ placement, recipe: b.id, action: 'launch_copy' },
				]);
				expect(actions).toEqual([]);
				expect(events).toEqual([]);
				for (const countRequest of counts) {
					expect(countRequest).toMatchObject({
						credentials: 'omit',
						referrerPolicy: 'no-referrer',
						keepalive: true,
					});
					expect(String(countRequest.body)).not.toContain(encodeURIComponent(CUSTOM));
				}
			} finally {
				await site.happyDOM.close();
			}
		}
	);
	test('records only the settled single match before selection and never a transient search', async () => {
		const { site, change, demand, settled } = page();
		try {
			const recipe = modelChoice(RECIPE_URL);
			change('model', recipe.label);
			change('model', 'qwen');
			await sleep(1050);
			expect(demand).toEqual([]);
			change('model', recipe.label);
			await sleep(1050);
			expect(demand).toEqual([
				{ placement: 'standalone', recipe: recipe.id, action: 'search' },
			]);
			change('model', recipe.value, 'change');
			await settled();
			expect(demand.map((item) => item.action)).toEqual(['search', 'loaded']);
		} finally {
			await site.happyDOM.close();
		}
	});
	test('keeps a direct guide load and a failed lookup distinct from search and from the previous selection', async () => {
		const guide = MODEL_PAGES.find(({ recipes, estimate }) => !estimate && recipes.length > 0);
		if (!guide) {
			throw new Error('Missing recipe guide');
		}
		const recipe = modelChoice(guide.recipes[0].selection).id;
		const { site, demand, change, field, settled } = page(
			() => Promise.resolve(new Response(null, { status: 503 })),
			true,
			'',
			guide
		);
		try {
			expect(demand).toEqual([{ placement: 'standalone', recipe, action: 'loaded' }]);
			const live = MODEL_CHOICES.find((choice) => choice.live);
			if (!live) {
				throw new Error('Missing live recipe');
			}
			change('model', live.value, 'change');
			await settled();
			field('serve-copy').dispatchEvent(
				new site.Event('hotaisle:command-copied') as unknown as Event
			);
			expect(demand.slice(1)).toEqual([
				{ placement: 'standalone', recipe: live.id, action: 'search' },
				{ placement: 'standalone', recipe: live.id, action: 'failed' },
			]);
		} finally {
			await site.happyDOM.close();
		}
	});
	test('counts each rental type once but only one handoff, never for a cluster', async () => {
		const { site, field, change, settled, actions, events, metrics } = page();
		try {
			const link = field('rent-link');
			link.addEventListener('click', (event) => event.preventDefault());
			change('model', `${SGLANG_ROOT}Qwen/Qwen3.8`, 'change');
			await settled();
			expect(field('rent').hidden).toBe(true);
			expect(link.hasAttribute('href')).toBe(false);
			link.click();
			change('model', RECIPE_URL, 'change');
			await settled();
			const gpus = MODEL_PAGES.flatMap(({ recipes }) => recipes).find(
				({ selection }) => selection === RECIPE_URL
			)?.recipe.gpus;
			expect(gpus).toBeGreaterThan(0);
			expect(field('rent').hidden).toBe(false);
			expect(link.getAttribute('href')).toBe(`https://console.hotaisle.app/?gpus=${gpus}`);
			link.click();
			link.click();
			expect(events.at(-1)).toMatchObject({
				name: 'model_fit_rent_click',
				result_type: 'recipe',
				gpu_count: String(gpus),
			});
			change('model', FIT_MODELS[1].id, 'change');
			link.dispatchEvent(new site.MouseEvent('auxclick', { button: 1 }) as unknown as Event);
			expect(
				actions.map(({ action }) => action).filter((action) => action.startsWith('rent_'))
			).toEqual(['rent_recipe', 'rent_estimate']);
			expect(metrics.filter((m) => m.startsWith('rent_'))).toEqual([
				'rent_view',
				'rent_click',
				'rent_recipe',
				'rent_estimate',
			]);
			expect(metrics.filter((m) => m === 'handoff')).toHaveLength(1);
			expect(events.at(-1)).toMatchObject({
				name: 'model_fit_rent_click',
				result_type: 'estimate',
				gpu_count: '1',
			});
		} finally {
			await site.happyDOM.close();
		}
	});
	test.each([true, false])(
		'default rental keeps the GPU count without a fabricated estimate, opt-out=%s',
		async (denied) => {
			const { site, doc, field, events, metrics, actions } = page(hub, false);
			try {
				if (denied) {
					site.localStorage.setItem('hotaisle:analytics', 'denied');
				}
				await prepareRentalLinks(doc);
				const link = field('rent-link');
				const destination = 'https://console.hotaisle.app/?gpus=1';
				expect(field('rent').hidden).toBe(false);
				expect(link.getAttribute('href')).toBe(destination);
				const opened: string[] = [];
				const create = doc.createElement.bind(doc);
				Object.assign(doc, {
					createElement(name: string) {
						const el = create(name);
						if (name === 'a') {
							el.click = () => opened.push((el as HTMLAnchorElement).href);
						}
						return el;
					},
				});
				link.addEventListener('click', (event) => event.preventDefault());
				link.dispatchEvent(
					new site.MouseEvent('auxclick', { button: 2 }) as unknown as Event
				);
				field('output').setAttribute('inert', '');
				link.click();
				field('output').removeAttribute('inert');
				for (const bad of ['?gpus=16', '?gpus=1&model=private', '?gpus=1#private']) {
					link.setAttribute('href', `https://console.hotaisle.app/${bad}`);
					link.click();
				}
				expect(metrics).toEqual([]);
				expect(actions).toEqual([]);
				link.setAttribute('href', destination);
				link.click();
				expect(metrics).toEqual([
					'view',
					'start',
					'handoff',
					'console',
					'rent_view',
					'rent_click',
					'rent_estimate',
				]);
				expect(link.getAttribute('href')).toBe(destination);
				if (denied) {
					expect(actions).toEqual([]);
					expect(events).toEqual([]);
					expect(opened).toEqual([]);
					expect(site.localStorage.getItem('hotaisle:rental-visit')).toBeNull();
				} else {
					expect(actions[0]).toMatchObject({ action: 'rent_estimate', start: '1' });
					expect(opened).toEqual([`${destination}#ref=${actions[0].visit}`]);
					expect(actions[1]).toMatchObject({
						kind: 'console_click',
						visit: actions[0].visit,
					});
					expect(events.map((e) => e.name)).toEqual([
						'model_fit_start',
						'model_fit_rent_click',
					]);
				}
			} finally {
				await site.happyDOM.close();
			}
		}
	);
	test('opening a shared recipe restores the result without starting a visit until interaction', async () => {
		const url = `${SGLANG_ROOT}Qwen/Qwen3.8`;
		const { site, field, settled, actions, metrics, events, change } = page(
			hub,
			true,
			`?model=${modelChoice(url).id}`
		);
		try {
			await settled();
			expect(field('console').hidden).toBe(false);
			expect(actions).toEqual([]);
			expect(events.filter((e) => e.name !== 'model_fit_view')).toEqual([]);
			expect(metrics).not.toContain('start');
			expect(site.localStorage.getItem('hotaisle:rental-visit')).toBeNull();
			change('model', url, 'change');
			await settled();
			expect(actions.map((e) => e.action)).toEqual(['recipe_lookup', 'recipe']);
			expect(actions[0].start).toBe('1');
			expect(metrics.filter((k) => k === 'start')).toHaveLength(1);
		} finally {
			await site.happyDOM.close();
		}
	});
	test.each(['fit-model', 'fit-rent-link'])(
		'counts a visible %s once without minting a rental visit on scroll',
		async (id) => {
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
						constructor(
							callback: (entries: Partial<IntersectionObserverEntry>[]) => void
						) {
							intersections.push((ratio) =>
								callback([{ isIntersecting: ratio > 0, intersectionRatio: ratio }])
							);
						}
						observe(target: Element) {
							this.target = target;
						}
						disconnect() {
							expect(this.target?.id).toBe(id);
							intersections.length = 0;
						}
					},
				});
				const rent = id === 'fit-rent-link';
				doc.body.innerHTML = rent
					? '<a id="fit-rent-link" href="https://console.hotaisle.app/?gpus=2">Rent this configuration</a>'
					: '<input id="fit-model" />';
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
				expect(events).toEqual(rent ? [] : ['model_fit_view']);
				expect(views).toEqual([
					`${METRICS_PATH}?placement=homepage&metric=${rent ? 'rent_view' : 'view'}`,
				]);
				expect(site.localStorage.length).toBe(0);
			} finally {
				await site.happyDOM.close();
			}
		}
	);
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
				expect(field('rent-link').getAttribute('href')).toBe(
					'https://console.hotaisle.app/?gpus=2'
				);
				change('sequences', '64');
				change('sequences', '128');
				expect(events).toHaveLength(4);
				change('sequences', '128', 'change');
				expect(events.at(-1)).toMatchObject({ fit_result: 'no_fit', gpu_count: 'none' });
				expect(field('actions').hidden).toBe(true);
				expect(field('rent').hidden).toBe(true);
				expect(field('rent-link').hasAttribute('href')).toBe(false);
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

type FitField = (id: string) => HTMLInputElement;

function cloudInitURL(field: FitField) {
	expect(field('cloud-init').hidden).toBe(false);
	const url = new URL(field('cloud-copy').dataset.copyCommandText ?? '');
	expect(url.origin).toBe(ORIGIN);
	expect(url.pathname).toBe(CLOUD_INIT_PATH);
	for (const id of ['cloud-view', 'cloud-download']) {
		expect(field(id).getAttribute('href')).toBe(url.pathname + url.search);
	}
	return url;
}

async function bootFile(field: FitField) {
	const url = cloudInitURL(field);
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
	const checkpoint = field('name').textContent;
	if (checkpoint === PENANCE_MODEL) {
		expect(script).toContain(`vllm serve ${PENANCE_BASE}`);
		expect(script).toContain('--lora-split-k-reduction kernel');
		expect(script).toContain(`--lora-modules ${PENANCE_ALIAS}=/tmp/penance/adapter`);
		expect(script).toContain(PENANCE_SHA256);
	} else {
		expect(script).toContain(checkpoint ?? '');
	}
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
	test('matches tool badges to cloud-init and clears them for a tool-disabled launch', async () => {
		const { site, field, change, settled, submit } = page();
		try {
			expect(field('tools').hidden).toBe(true);
			expect(field('cloud-omp-help').textContent).toContain('Chat only');
			change('model', 'tool calling');
			const qwen = field('option-qwen3-8b');
			expect(qwen.hidden).toBe(false);
			expect(qwen.querySelector('.fit-tools')?.textContent).toBe('Tools with omp');
			expect(qwen.getAttribute('aria-description')).toContain('Tool calling with omp');
			expect(field('option-deepseek-r1-distill-llama-70b').hidden).toBe(true);
			qwen.click();
			expect(field('tools').textContent).toBe('Tool calling with omp');
			expect((await bootFile(field)).script).not.toContain('--tool-call-parser');
			field('cloud-omp').click();
			const url = cloudInitURL(field);
			const yaml = await handleFitCloudInit(new Request(url), url.searchParams).text();
			expect(yaml).toContain('--tool-call-parser hermes');
			expect(yaml).toContain('--enable-auto-tool-choice');

			const llama = `${SGLANG_ROOT}Meta/Llama3.3-70B`;
			change('model', llama, 'change');
			await settled();
			expect(field('tools').textContent).toBe('Tool calling enabled');
			expect(field('serve').textContent).toContain('--tool-call-parser llama3');
			change('repo', `${llama}#toolcall=disabled`);
			expect(field('tools').hidden).toBe(true);
			submit();
			await settled();
			expect(field('serve').textContent).not.toContain('--tool-call-parser');
			expect(field('tools').hidden).toBe(true);
			expect(field('cloud-init').hidden).toBe(true);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('keeps all three cloud-init links in sync when opting into omp and switching models', async () => {
		const { site, field, change, settled } = page();
		try {
			const omp = field('cloud-omp');
			const original = cloudInitURL(field);
			expect(original.searchParams.has('omp')).toBe(false);
			omp.click();
			expect(cloudInitURL(field).href).toBe(`${original.href}&omp=1`);
			field('sglang').click();
			const updated = cloudInitURL(field);
			expect(updated.searchParams.get('engine')).toBe('sglang');
			expect(updated.searchParams.getAll('omp')).toEqual(['1']);
			change('model', `${SGLANG_ROOT}Meta/Llama3.3-70B`, 'change');
			await settled();
			const recipe = cloudInitURL(field);
			expect(recipe.searchParams.get('recipe')).toBe('Meta/Llama3.3-70B');
			expect(recipe.searchParams.getAll('omp')).toEqual(['1']);
			omp.click();
			recipe.searchParams.delete('omp');
			expect(cloudInitURL(field).href).toBe(recipe.href);
			expect((await bootFile(field)).automatic).toBe(false);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('switches from a chat server with omp to manual tasks and back without stale links', async () => {
		const { site, field, change, settled } = page();
		const select = async (url: string) => {
			change('model', url, 'change');
			await settled();
		};
		try {
			await select(QWEN3_TEMPLATE);
			field('cloud-omp').click();
			expect(cloudInitURL(field).searchParams.get('omp')).toBe('1');
			expect(field('tools').hidden).toBe(false);
			expect(field('benchmark').hidden).toBe(false);
			await select(
				`${VLLM_ORIGIN}/Qwen/Qwen3-Embedding-0.6B?hardware=mi300x&variant=default_generic`
			);
			expect(field('title').textContent).toContain('Embeddings');
			expect(field('recipe-note').textContent).toContain('/v1/embeddings');
			expect(field('serve-copy').dataset.copyCommandText).toContain('--runner pooling');
			expect(field('benchmark').hidden).toBe(true);
			expect(field('tools').hidden).toBe(true);
			expect(field('cloud-init').hidden).toBe(true);
			expect(field('cloud-view').hasAttribute('href')).toBe(false);
			expect(field('cloud-download').hasAttribute('href')).toBe(false);
			expect(field('cloud-copy').dataset.copyCommandText).toBeUndefined();
			expect(field('cloud-start').textContent).toBe('');
			expect(field('cloud-omp-option').hidden).toBe(true);
			expect(field('cloud-omp').checked).toBe(false);
			expect(new URLSearchParams(site.location.search).has('omp')).toBe(false);
			await select(
				`${VLLM_ORIGIN}/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16?hardware=mi300x&variant=base_bf16`
			);
			expect(field('recipe-note').textContent).toContain('/v1/completions');
			const completion = field('serve-copy').dataset.copyCommandText;
			expect(completion).toContain('--enable-auto-tool-choice');
			expect(completion).toContain('--tool-call-parser qwen3_coder');
			expect(field('tools').hidden).toBe(true);
			expect(field('cloud-init').hidden).toBe(true);
			await select(`${VLLM_ORIGIN}/Qwen/Qwen3Guard-Gen-8B?hardware=mi300x`);
			expect(field('title').textContent).toContain('Safety classification');
			expect(field('cloud-init').hidden).toBe(true);
			await select(`${VLLM_ORIGIN}/deepseek-ai/DeepSeek-OCR?hardware=mi300x`);
			expect(field('title').textContent).toContain('OCR');
			expect(field('cloud-init').hidden).toBe(true);
			expect(field('serve-copy').dataset.copyCommandText).not.toContain(
				'vllm.model_executor.models.deepseek_ocr:NGramPerReqLogitsProcessor'
			);
			await select(
				`${VLLM_ORIGIN}/mistralai/Voxtral-Mini-4B-Realtime-2602?hardware=mi300x&variant=default`
			);
			expect(field('recipe-note').textContent).toContain('/v1/realtime');
			expect(field('serve-copy').dataset.copyCommandText).toContain('soundfile-0.13.1');
			await select(QWEN3_TEMPLATE);
			const restored = cloudInitURL(field);
			expect(restored.searchParams.get('recipe')).toBe(QWEN3_MODEL);
			expect(restored.searchParams.has('omp')).toBe(false);
			expect(field('cloud-omp-option').hidden).toBe(false);
			expect(field('cloud-omp').checked).toBe(false);
			expect(field('tools').hidden).toBe(false);
			expect(field('benchmark').hidden).toBe(false);
			expect(field('serve-copy').dataset.copyCommandText).not.toContain('soundfile');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('shares cloud-init after a restored bare-metal estimate changes to a VM', async () => {
		const { site, field, change } = page(undefined, true, '?context=32768&sequences=64');
		try {
			expect(field('cloud-init').hidden).toBeTrue();
			change('sequences', '1');
			expect(field('cloud-init').hidden).toBeFalse();
			field('cloud-init').querySelector('summary')?.click();
			await site.happyDOM.waitUntilComplete();
			expect(new URLSearchParams(site.location.search).has('open', 'cloud-init')).toBeTrue();
		} finally {
			await site.happyDOM.close();
		}
	});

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
		...Object.entries(vllm.recipes).map(([id, recipe]) => ({
			url: vllmExample(id, recipe).url,
			manual: 'chatTested' in recipe && !recipe.chatTested,
		})),
		...Object.keys(sglang.recipes).map((id) => ({ url: `${SGLANG_ROOT}${id}`, manual: false })),
	])('offers the supported launch for $url', async ({ url, manual }) => {
		const { site, field, change, settled } = page();
		try {
			change('model', url, 'change');
			await settled();
			const experiment = experimentalRecipes.get(modelChoice(url).id);
			if (experiment) {
				expect(field('recipe').hidden).toBe(false);
				expect(field('serve-copy').dataset.copyCommandText).toContain(
					experiment.recipe.launcher
				);
				expect(field('tested').hidden).toBe(false);
				expect(field('cloud-view').hasAttribute('href')).toBe(false);
				expect(field('cloud-copy').dataset.copyCommandText).toBeUndefined();
				expect(field('tools').hidden).toBe(true);
				return;
			}
			if (manual) {
				expect(field('tested').hidden).toBe(false);
				expect(field('benchmark').hidden).toBe(true);
				expect(field('recipe-note').hidden).toBe(false);
				expect(field('recipe').hidden).toBe(false);
				expect(field('serve-copy').dataset.copyCommandText).toMatch(PINNED_MODEL);
				expect(field('verify-copy').dataset.copyCommandText).toContain(
					'localhost:8000/v1/models'
				);
				expect(field('cloud-init').hidden).toBe(true);
				expect(field('cloud-omp-option').hidden).toBe(true);
				expect(field('cloud-copy').dataset.copyCommandText).toBeUndefined();
				expect(field('tools').hidden).toBe(true);
				expect(
					field(`option-${modelChoice(url).id}`).querySelector('.fit-tools')
				).toBeNull();
				return;
			}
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
			const port = url.startsWith(SGLANG_ROOT) ? 30_000 : 8000;
			expect(script).toContain(`-p 127.0.0.1:${port}:${port}`);
			if (script.includes('--trust-remote-code')) {
				expect(automatic).toBe(false);
				expect(field('cloud-start').textContent).toContain('Review the code');
				expect(field('cloud-start').querySelector('code')?.textContent).toBe(
					'sudo hotaisle-fit'
				);
			} else {
				expect(automatic).toBe(field('recipe-gated').hasAttribute('hidden'));
			}
		} finally {
			await site.happyDOM.close();
		}
	});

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
const B300_FLASH =
	'https://lmsysorg.mintlify.app/cookbook/autoregressive/GLM/GLM-5.3-Flash#hw=b300&strategy=low-latency&quant=fp8&pdMode=unified&kvDsaPair=fp8-trtllm&bcg=off&mmTransport=auto&hicache=off&parsers=auto';

async function loadCookbookRecipe(recipe: string) {
	const response = await handleModelFit(request({ recipe }), lookupBindings(), hub);
	expect(response.status).toBe(200);
	const result = (await response.json()) as { recipe: ServingRecipe };
	return result.recipe;
}

const GLM52 = `${COOKBOOK}GLM/GLM-5.2`;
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

	test('clears previous copy controls after a pasted cookbook refusal', async () => {
		const { site, field, change, submit, settled } = page();
		try {
			change('model', GLM52, 'change');
			await settled();
			expect(field('serve-copy').dataset.copyCommandText).toContain('zai-org/GLM-5.2-FP8');
			change('repo', GLM53_BALANCED);
			submit();
			await settled();
			expect(field('lookup-status').textContent).toContain('GPU memory fault');
			expect(field('serve-copy').dataset.copyCommandText).toBeFalsy();
			expect(field('verify-copy').dataset.copyCommandText).toBeFalsy();
			expect(field('cloud-copy').dataset.copyCommandText).toBeUndefined();
			expect(field('sglang-options').hidden).toBe(true);
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([`${COOKBOOK}GLM/GLM-5.1`, GLM53])(
		'does not restore tool or boot controls through share settings for %s',
		async (url) => {
			const query = `?model=${modelChoice(url).id}&tp=8&strategy=balanced&tool-call=on&reasoning=off&omp=1`;
			const { site, calls, field, settled } = page(undefined, true, query);
			try {
				await settled();
				const { id } = modelChoice(url);
				expect(calls).toEqual([`/recipe-launch/${id}.json`]);
				expect(field('serve-copy').dataset.copyCommandText).toContain(
					`/recipe-launch/${id}.sh`
				);
				expect(field('sglang-options').hidden).toBe(true);
				expect(field('tested').hidden).toBe(false);
				expect(field('tools').hidden).toBe(true);
				expect(field('cloud-download').hasAttribute('href')).toBe(false);
			} finally {
				await site.happyDOM.close();
			}
		}
	);
});

describe('MI300X SGLang strategy and Playground', () => {
	test.each([
		[`${COOKBOOK}GLM/GLM-5.2`, '--cuda-graph-max-bs 256'],
		[`${COOKBOOK}DeepSeek/DeepSeek-V4`, '--attn-dp-size 8'],
	])(
		'shares a reviewed strategy and discards overrides on base changes for %s',
		async (model, flag) => {
			const { site, field, change, settled, calls } = page();
			try {
				change('model', model, 'change');
				await settled();
				const balanced = field('serve').textContent;
				expect(field('balanced').checked).toBe(true);
				field('cache-enabled').click();
				expect(field('serve').textContent).toContain('--enable-hierarchical-cache');
				field('low-latency').click();
				const low = await loadCookbookRecipe(`${model}#strategy=low-latency`);
				expect(field('serve').textContent).toBe(low.commands[0]);
				expect(field('cache-enabled').checked).toBe(false);
				expect(field('repo').value).toBe(low.source);
				expect(field('source').getAttribute('href')).toBe(low.source);
				field('high-throughput').click();
				expect(field('serve').textContent).toContain(flag);
				expect(field('serve-copy').dataset.copyCommandText).toBe(
					field('serve').textContent
				);
				expect(field('base').textContent).toContain('High-Throughput');
				expect(calls).toHaveLength(1);
				expect(site.location.search).toContain('strategy=high-throughput');
				field('balanced').click();
				expect(field('base').textContent).toContain('Balanced');
				expect(field('serve').textContent).toBe(balanced);
				field('cache-enabled').click();
				change('model', `${COOKBOOK}GLM/GLM-5.3-Flash`, 'change');
				await settled();
				expect(field('strategy').hidden).toBe(true);
				expect(field('base').textContent).toBe('MI300X · FP8');
				expect(site.location.search).not.toContain('strategy=');
				expect(site.location.search).not.toContain('cache=');
			} finally {
				await site.happyDOM.close();
			}
		}
	);

	test.each([
		['low-latency', '--chunked-prefill-size 131072'],
		['high-throughput', '--max-running-requests 256'],
		['bogus', '--max-running-requests 80'],
	])('restores only supported strategies on model guides: %s', async (strategy, flag) => {
		const guide = MODEL_PAGES.find(({ checkpoint }) => checkpoint === 'zai-org/GLM-5.2-FP8');
		const { site, field, calls } = page(
			undefined,
			true,
			`?model=${modelChoice(GLM52).id}&strategy=${strategy}`,
			guide
		);
		try {
			expect(calls).toHaveLength(0);
			expect(field('serve').textContent).toContain(flag);
			expect(field('serve').textContent).not.toContain('bogus');
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([true, false])(
		'shares parser edits (reasoning: %s) and resets them on strategy changes',
		async (reasoning) => {
			const { site, doc, field, change, submit, settled } = page();
			try {
				initializeCopyCommandScript(doc);
				change('repo', `${GLM52}#strategy=balanced`);
				submit();
				await settled();
				const command = field('serve').textContent;
				expect(field('sglang-options').hidden).toBe(false);
				expect(field('tp').value).toBe('8');
				expect(field('cp').closest('label')?.hidden).toBe(true);
				expect(field('cp-note').hidden).toBe(true);
				expect(field('speculation').hidden).toBe(true);
				expect(field('moe').closest('label')?.hidden).toBe(true);
				expect(field('reasoning').checked).toBe(false);
				expect(field('tool-call').checked).toBe(false);
				if (reasoning) {
					field('reasoning').click();
				}
				field('tool-call').click();
				expect(field('serve').textContent?.includes('--reasoning-parser glm45')).toBe(
					reasoning
				);
				expect(field('serve').textContent).toContain('--tool-call-parser glm47');
				expect(field('tools').hidden).toBe(false);
				change('dp', '8', 'change');
				change('ep', '4', 'change');
				change('tp', '4', 'change');
				expect(field('serve').textContent).toContain('--tp 4');
				expect(field('serve').textContent).toContain('--ep 4');
				expect(field('serve').textContent).not.toContain('--dp-size 8');
				expect(field('recipe-note').textContent).toContain('run out of memory');
				expect(field('cloud-init').hidden).toBe(true);
				change('dp', '4', 'change');
				expect(field('serve').textContent).toContain('--dp-size 4');
				expect(field('serve').textContent).toContain('--enable-dp-attention');
				expect(field('serve').textContent).not.toContain('deepep');
				const shared = page(undefined, true, site.location.search);
				try {
					await shared.settled();
					expect(shared.field('serve').textContent).toBe(field('serve').textContent);
					expect(shared.field('playground').hasAttribute('open')).toBe(true);
					expect(shared.field('ep').value).toBe('4');
					expect(shared.field('tp').value).toBe('4');
					expect(shared.field('dp').value).toBe('4');
				} finally {
					await shared.site.happyDOM.close();
				}
				field('serve-copy').click();
				expect(await site.navigator.clipboard.readText()).toBe(field('serve').textContent);
				await waitForReference(site);
				expectParameterHelp(field('serve'));
				field('low-latency').click();
				expect(field('repo').value).toContain('strategy=low-latency');
				expect(site.location.search).toContain('strategy=low-latency');
				expect(new URLSearchParams(site.location.search).has('tp')).toBe(false);
				expect(field('tools').hidden).toBe(true);
				field('balanced').click();
				expect(field('serve').textContent).toBe(command);
			} finally {
				await site.happyDOM.close();
			}
		}
	);

	test('pairs GLM workers through a private router and enables persistent HiCache storage', async () => {
		const { site, field, change, settled } = page();
		try {
			change('model', `${COOKBOOK}GLM/GLM-5.2`, 'change');
			await settled();
			const original = field('serve').textContent;
			field('reasoning').click();
			field('tool-call').click();
			change('role', 'prefill', 'change');
			const prefill = field('serve').textContent;
			expect(prefill).toContain('--reasoning-parser glm45');
			expect(prefill).toContain('--tool-call-parser glm47');
			expect(prefill).toContain('--disaggregation-mode prefill');
			expect(prefill).toContain('--disaggregation-transfer-backend mooncake');
			expect(prefill).toContain('--network host');
			expect(prefill).toContain('PREFILL_IP');
			expect(prefill).not.toContain('0.0.0.0');
			expect(field('router').textContent).toContain('sgl-router');
			expect(field('router').textContent).toContain('DECODE_IP');
			expect(field('verify').textContent).toContain('localhost:8000');
			expect(field('terms').textContent).toContain('Per worker');
			expect(field('prompt').textContent).toContain(
				'2 bare-metal servers with 8 × MI300X in SPX mode each on private RDMA'
			);
			change('role', 'decode', 'change');
			change('transfer', 'nixl', 'change');
			field('cache-enabled').click();
			change('storage', 'mooncake', 'change');
			change('write', 'write_back', 'change');
			const decode = field('serve').textContent;
			expect(decode).toContain('--disaggregation-transfer-backend nixl');
			expect(decode).toContain('--disaggregation-decode-enable-radix-cache');
			expect(decode).toContain('--port 30100');
			expect(decode).toContain('DECODE_IP');
			expect(decode).toContain('--hicache-storage-backend mooncake');
			expect(decode).toContain('HICACHE_CONFIG');
			expect(decode).toContain('--hicache-write-policy write_back');
			const shared = page(undefined, true, site.location.search);
			try {
				await shared.settled();
				expect(shared.field('serve').textContent).toBe(decode);
				expect(shared.field('router').textContent).toBe(field('router').textContent);
				expect(shared.field('verify').textContent).toBe(field('verify').textContent);
				shared.change('role', 'off', 'change');
				shared.field('cache-enabled').click();
				for (const key of ['role', 'transfer', 'cache', 'storage', 'write']) {
					expect(new URLSearchParams(shared.site.location.search).has(key)).toBe(false);
				}
			} finally {
				await shared.site.happyDOM.close();
			}
			await waitForReference(site);
			expectParameterHelp(field('serve'));
			expectParameterHelp(field('router'));
			field('low-latency').click();
			expect(field('router-setup').hidden).toBe(true);
			field('balanced').click();
			expect(field('verify').textContent).toContain('localhost:30000');
			expect(field('serve').textContent).toBe(original);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('removes conflicting DeepSeek DP, speculation and cache settings', async () => {
		const { site, field, change, settled } = page();
		try {
			change('model', `${COOKBOOK}DeepSeek/DeepSeek-V4`, 'change');
			await settled();
			const original = field('serve').textContent;
			expect(field('tp').value).toBe('2');
			expect(field('dp').value).toBe('2');
			expect(original).toContain('--tp 2');
			change('tp', '8', 'change');
			change('cp', '8', 'change');
			expect(field('dp').disabled).toBe(true);
			change('speculative', 'mtp-112', 'change');
			change('moe', 'mori', 'change');
			change('role', 'prefill', 'change');
			field('cache-enabled').click();
			change('storage', 'file', 'change');
			change('write', 'write_through_selective', 'change');
			const prefill = field('serve').textContent;
			expect(prefill).toContain('--attn-cp-size 8');
			expect(prefill).toContain(images.sglangRocm72);
			expect(prefill).toContain('--cp-strategy interleave');
			expect(prefill).not.toContain('--attn-dp-size');
			expect(prefill).not.toContain('SGLANG_DP_USE_GATHERV');
			expect(prefill).not.toContain('--enable-prefill-delayer');
			expect(prefill).toContain('--speculative-num-steps 1');
			expect(prefill).toContain('--speculative-num-draft-tokens 2');
			expect(prefill).toContain('--moe-a2a-backend mori');
			expect(prefill).toContain('--disaggregation-transfer-backend mori');
			expect(prefill).toContain('MORI_IO_SQ_BACKOFF_TIMEOUT_US');
			expect(prefill).toContain('--hicache-ratio 4');
			expect(prefill).toContain('--hicache-write-policy write_through_selective');
			expect(prefill).toContain('-v hotaisle-hicache:/tmp/hicache');
			const shared = page(undefined, true, site.location.search);
			try {
				await shared.settled();
				expect(shared.field('serve').textContent).toBe(prefill);
				expect(shared.field('cp').value).toBe('8');
				expect(shared.field('speculative').value).toBe('mtp-112');
			} finally {
				await shared.site.happyDOM.close();
			}
			await waitForReference(site);
			expectParameterHelp(field('serve'));
			change('role', 'decode', 'change');
			change('speculative', 'off', 'change');
			expect(field('cache-enabled').disabled).toBe(true);
			expect(field('serve').textContent).not.toContain('--hicache');
			expect(field('serve').textContent).not.toContain('--speculative-');
			expect(field('serve').textContent).not.toContain('--attn-cp-size');
			field('low-latency').click();
			field('balanced').click();
			expect(field('serve').textContent).toBe(original);
		} finally {
			await site.happyDOM.close();
		}
	});
});

describe('MI300X cookbook-specific settings', () => {
	test.each([
		[
			'GLM/GLM-5.3-Flash',
			'concurrency=16',
			'--max-running-requests 32',
			'--enable-hierarchical-cache',
		],
		[
			'GLM/GLM-5.3-Flash',
			'concurrency=24',
			'--cuda-graph-max-bs-decode 48',
			'--hicache-host-memory-fraction',
		],
		[
			'GLM/GLM-5.3-Flash',
			'concurrency=40',
			'--enable-hierarchical-cache',
			'--cuda-graph-max-bs-decode 16',
		],
		[
			'MiniMax/MiniMax-M3',
			'moe=aiter&dp=4&ep=2',
			'--moe-runner-backend aiter',
			'--moe-runner-backend triton',
		],
		['Meta/Llama3.3-70B', 'tool-call=off', '--tp 1', '--tool-call-parser'],
		[
			'Qwen/Qwen3-Coder-Next#quantization=fp8',
			'mamba=v2',
			'--mamba-radix-cache-strategy extra_buffer',
			'--page-size 32',
		],
		[
			'Qwen/Qwen3-Coder#modelSize=30b&quantization=bf16',
			'tool-call=on',
			'--tool-call-parser qwen3_coder',
			'--tp 8',
		],
	])(
		'restores %s with %s until the model is reselected',
		async (path, query, include, exclude) => {
			const url = `${COOKBOOK}${path}`;
			const { site, field, settled, change } = page(
				undefined,
				true,
				`?model=${modelChoice(url).id}&${query}`
			);
			try {
				await settled();
				const command = field('serve').textContent;
				expect(command).toContain(include);
				expect(command).not.toContain(exclude);
				expect(field('benchmark').hidden).toBe(true);
				expect(field('tested').hidden).toBe(true);
				expect(field('strategy').hidden).toBe(true);
				expect(field('playground').hasAttribute('open')).toBe(true);
				await waitForReference(site);
				expectParameterHelp(field('serve'));
				const published = experimentalRecipes.get(modelChoice(url).id);
				if (published) {
					expect(field('launcher').hidden).toBe(true);
					expect(field('cookbook-note').textContent).toContain('upstream 8-GPU recipe');
				}
				change('model', url, 'change');
				await settled();
				const original = published?.recipe ?? (await loadCookbookRecipe(url));
				expect(field('serve').textContent).toBe(original.commands[0]);
				expect(field('benchmark').hidden).toBe(!original.benchmark);
				expect(field('tested').textContent).toBe(
					original.testedVersion
						? `Tested on Hot Aisle with SGLang ${original.testedVersion}`
						: ''
				);
				expect(field('launch-change').hidden).toBe(
					!(original.testedVersion && original.launchVersion) ||
						original.testedVersion === original.launchVersion
				);
				expect(site.location.search).toBe(`?model=${modelChoice(url).id}`);
			} finally {
				await site.happyDOM.close();
			}
		}
	);

	test('retains two pipeline stages and the selected machine across edits', async () => {
		const { id } = modelChoice(`${COOKBOOK}Qwen/Qwen3.8`);
		const { site, field, settled, change } = page(
			undefined,
			true,
			`?model=${id}&node=1&ep=4&dp=2&tool-call=off`
		);
		try {
			await settled();
			expect(field('serve').textContent).toContain('--node-rank 1');
			expect(field('serve').textContent).not.toContain('--tool-call-parser');
			change('dp', '4', 'change');
			expect(field('serve').textContent).toContain('--node-rank 1');
			expect(site.location.search).toContain('node=1');
			for (const node of ['1', '0']) {
				change('node', node, 'change');
				const command = field('serve').textContent;
				expect(command).toContain(`--node-rank ${node}`);
				expect(command).toContain('--pp-size 2');
				expect(command).toContain('--attn-dp-size 4');
				expect(command).toContain('--ep 4');
				expect(command).toContain('--disable-custom-all-reduce');
				expect(command).toContain('--kv-cache-dtype fp8_e4m3');
			}
			expect(field('speculation').hidden).toBe(true);
			expect(field('disaggregation').hidden).toBe(true);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('switches R1 between the TP feature set and the two advanced scenarios', async () => {
		const url = `${COOKBOOK}DeepSeek/DeepSeek-R1`;
		const { site, field, settled, change } = page(
			undefined,
			true,
			`?model=${modelChoice(url).id}`
		);
		try {
			await settled();
			const original = field('serve').textContent;
			const badge = field('tested').textContent;
			const { rate } = measurement(R1.standard.id, 16);
			expect(original).toContain('--tp 4');
			expect(field('title').textContent).toContain('4 × MI300X');
			expect(badge).toContain('Tested on Hot Aisle with SGLang');
			expect(field('throughput-16').textContent).toBe(rate);
			expect(field('cloud-init').hidden).toBe(false);
			expect(field('standard').checked).toBe(true);
			expect(field('balanced').closest('label')?.hidden).toBe(true);
			change('dp', '8', 'change');
			expect(field('serve').textContent).toContain('--tp 8');
			expect(field('title').textContent).toContain('8 × MI300X');
			expect(field('tested').hidden).toBe(true);
			expect(field('tested-date').hasAttribute('datetime')).toBe(false);
			expect(field('benchmark').hidden).toBe(true);
			expect(field('cloud-init').hidden).toBe(true);
			change('ep', '8', 'change');
			change('speculative', 'mtp-314', 'change');
			field('reasoning').click();
			field('tool-call').click();
			const combined = await loadCookbookRecipe(
				`${url}#strategy=tp,dp,ep,mtp&thinking=enabled&toolcall=enabled`
			);
			expect(field('serve').textContent).toBe(combined.commands[0]);
			expect(combined.commands[0]).toContain('--attn-dp-size 8');
			expect(combined.commands[0]).toContain('--ep 8');
			expect(combined.commands[0]).toContain('--speculative-num-draft-tokens 4');
			expect(combined.commands[0]).toContain('--chat-template /sgl-workspace/');
			await waitForReference(site);
			expectParameterHelp(field('serve'));
			const scenarios = [
				['low-latency', '128'],
				['high-throughput', '512'],
			];
			const profiles = await Promise.all(
				scenarios.map(([strategy]) =>
					loadCookbookRecipe(
						`${url}#hw=mi300x&quantization=fp8&gpuCount=8&scenario=${strategy}`
					)
				)
			);
			for (const [index, [strategy, limit]] of scenarios.entries()) {
				field(strategy).click();
				expect(field('playground').hidden).toBe(true);
				const recipe = profiles[index];
				expect(field('serve').textContent).toBe(recipe.commands[0]);
				expect(recipe.commands[0]).toContain(`--cuda-graph-max-bs-decode ${limit}`);
				expect(recipe.commands[0]).toContain(images.sglangRocm72);
				expect(field('runtime').textContent).toContain('SGLang 0.5.22');
				expect(recipe.commands[0]).not.toContain('install.sh');
				expect(field('benchmark').hidden).toBe(true);
				expect(new URLSearchParams(site.location.search).has('dp')).toBe(false);
			}
			field('standard').click();
			expect(field('serve').textContent).toBe(original);
			expect(field('title').textContent).toContain('4 × MI300X');
			expect(field('tested').textContent).toBe(badge);
			expect(field('benchmark').hidden).toBe(false);
			expect(field('throughput-16').textContent).toBe(rate);
			expect(field('cloud-init').hidden).toBe(false);
			expect(field('playground').hidden).toBe(false);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('returns a pasted R1 feature profile to plain TP4 without a manual TP warning', async () => {
		const { site, field, change, submit, settled } = page();
		try {
			change('repo', `${COOKBOOK}DeepSeek/DeepSeek-R1#strategy=tp,ep&thinking=enabled`);
			submit();
			await settled();
			expect(field('ep').value).toBe('8');
			change('ep', 'auto', 'change');
			expect(field('serve').textContent).toContain('--tp 8');
			expect(field('title').textContent).toContain('8 × MI300X');
			field('reasoning').click();
			expect(field('serve').textContent).toContain('--tp 4');
			expect(field('title').textContent).toContain('4 × MI300X');
			expect(field('recipe-note').textContent).not.toContain('run out of memory');
			expect(field('tested').hidden).toBe(true);
			expect(field('cloud-init').hidden).toBe(true);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('does not transfer the AITER benchmark or boot file to a different graph limit', async () => {
		const { id } = modelChoice(DEEPSEEK_TEMPLATE);
		const { site, field, settled } = page(
			undefined,
			true,
			`?model=${id}&strategy=high-throughput`
		);
		try {
			await settled();
			expect(field('serve').textContent).toContain('install.sh');
			expect(field('serve').textContent).toContain('--cuda-graph-max-bs-decode 512');
			expect(field('benchmark').hidden).toBe(true);
			expect(field('tested').textContent).toBe('');
			expect(field('benchmark-build').textContent).toBe('');
			const date = field('tested-date');
			expect(date.hasAttribute('datetime')).toBe(false);
			expect(date.textContent).toBe('');
			expect(field('cloud-init').hidden).toBe(true);
			field('low-latency').click();
			expect(field('serve').textContent).toContain('--cuda-graph-max-bs-decode 128');
			expect(field('benchmark').hidden).toBe(false);
			expect(field('tested').textContent).toContain('SGLang 17c0bb6bf (patched)');
			const measured = measurement(modelChoice(DEEPSEEK_TEMPLATE).id, 1);
			expect(date.getAttribute('datetime')).toBe(measured.date);
			expect(date.hasAttribute('popover')).toBe(false);
			expect(date.textContent).toBe(
				new Date(measured.date).toLocaleString(undefined, {
					dateStyle: 'short',
					timeStyle: 'medium',
				})
			);
			field('high-throughput').click();
			expect(date.hasAttribute('datetime')).toBe(false);
			expect(date.textContent).toBe('');
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([
		'Qwen/Qwen2.5-VL',
		'LiquidAI/LFM3',
		'LiquidAI/LFM3#variant=vl',
		'InclusionAI/Ling-3.1-flash',
	])('does not invent MI300X options for %s', async (path) => {
		const url = `${COOKBOOK}${path}`;
		const { site, field, settled } = page(
			undefined,
			true,
			`?model=${modelChoice(url).id}&strategy=high-throughput&moe=deepep&cp=8`
		);
		try {
			await settled();
			expect(field('sglang-options').hidden).toBe(true);
			const original =
				experimentalRecipes.get(modelChoice(url).id)?.recipe ??
				(await loadCookbookRecipe(url));
			expect(field('serve').textContent).toBe(original.commands[0]);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('discards incompatible, duplicate and unsafe overrides while retaining unrelated URL state', async () => {
		const { id } = modelChoice(GLM52);
		const { site, field, settled } = page(
			undefined,
			true,
			`?model=${id}&strategy=low-latency&tp=4&tp=8&cp=8&moe=deepep&speculative=dflash&dp=4%3Becho&role=bad&storage=file&write=write_back&x=y#share`
		);
		try {
			await settled();
			expect(field('serve').textContent).toBe(
				(await loadCookbookRecipe(`${GLM52}#strategy=low-latency`)).commands[0]
			);
			expect(Object.fromEntries(new URLSearchParams(site.location.search))).toEqual({
				model: id,
				x: 'y',
				strategy: 'low-latency',
			});
			expect(site.location.hash).toBe('#share');
			expect(field('playground').hasAttribute('open')).toBe(false);
		} finally {
			await site.happyDOM.close();
		}
	});
});

describe('MI300X SGLang recipes', () => {
	test('shows token instructions only for the gated Llama checkpoint', async () => {
		const { site, field, change, settled } = page();
		const llama = `${SGLANG_ROOT}Meta/Llama3.3-70B`;
		const fp8 = `${llama}#quantization=fp8`;
		const { rate } = measurement(modelChoice(fp8).id, 16);
		const selectRecipe = async (url: string) => {
			change('model', url, 'change');
			await settled();
			expect(field('recipe-instructions').hidden).toBe(false);
		};
		try {
			await selectRecipe(fp8);
			expect(field('recipe-gated').hidden).toBe(true);
			expect(field('throughput-16').textContent).toBe(rate);
			await selectRecipe(llama);
			expect(field('recipe-gated').hidden).toBe(false);
			expect(field('tested').hidden).toBe(true);
			expect(field('benchmark').hidden).toBe(true);
			await selectRecipe(fp8);
			expect(field('recipe-gated').hidden).toBe(true);
			expect(field('tested').hidden).toBe(false);
			expect(field('benchmark').hidden).toBe(false);
			expect(field('throughput-16').textContent).toBe(rate);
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
			expect(command).toContain(`--entrypoint python3 ${images.sglang}`);
			expect(command).toMatch(PINNED_CONTAINER);
			expect(command).toContain('-m sglang.launch_server');
			expect(command).toContain('--model-path deepseek-ai/DeepSeek-R1-0528');
			expect(command).toContain('--tp 4');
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
			expect(command).toContain(images.sglangRocm72);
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
			change('repo', B300_FLASH);
			submit();
			await settled();
			expect(field('title').textContent).toContain('SGLang recipe: 2 × MI300X');
			expect(field('intro').contains(field('demo'))).toBe(true);
			expect(field('intro').hidden).toBe(false);
			expect(field('demo').getAttribute('href')).toBe('/private-inference');
			expect(field('title').querySelector('strong')?.textContent).toBe('2');
			expect(field('rate').textContent).toBe('$5.98/hr');
			expect(field('recipe-note').hidden).toBe(false);
			expect(field('recipe-note').textContent).toContain('Your link selects B300');
			expect(field('recipe-note').textContent).toContain('1,048,576 to 32,768 tokens');
			expect(field('source').getAttribute('href')).toStartWith(
				`${COOKBOOK}GLM/GLM-5.3-Flash#mi300x-`
			);
			const command = field('serve-copy').dataset.copyCommandText;
			expect(command).toContain('127.0.0.1:30000:30000');
			expect(command).toContain('rocm10-mi30x@sha256:');
			expect(command).toContain('sglang.launch_server');
			expect(command).toContain('--model-path zai-org/GLM-5.3-Flash');
			expect(command).toContain('--tp-size 2');
			expect(command).toContain('--context-length 32768');
			expect(command).toContain('--mem-fraction-static 0.91');
			expect(command).toContain('--chunked-prefill-size 2048');
			expect(command).toContain('--max-prefill-tokens 2048');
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
		['vllm-qwen3-8-27b-fp8', 'Qwen/Qwen3.8-27B-FP8', 'vLLM 0.36.0rc1.dev666+gc389fd6fa'],
		['vllm-qwen3-6-35b-a3b-fp8', 'Qwen/Qwen3.6-35B-A3B-FP8', 'vLLM 0.35.0'],
		['vllm-gpt-oss-20b', 'openai/gpt-oss-20b', 'vLLM 0.35.0'],
		['vllm-qwen3-6-27b', 'Qwen/Qwen3.6-27B', 'vLLM 0.31.0'],
		['vllm-gpt-oss-120b', 'openai/gpt-oss-120b', 'vLLM 0.35.0'],
		['sglang-qwen3-coder-next-fp8', 'Qwen/Qwen3-Coder-Next-FP8', 'SGLang 0.5.22'],
		[
			'sglang-qwen3-coder-30b-a3b-instruct',
			'Qwen/Qwen3-Coder-30B-A3B-Instruct',
			'SGLang 0.5.22',
		],
		[
			'vllm-ministral-3-14b-instruct-2512',
			'mistralai/Ministral-3-14B-Instruct-2512',
			'vLLM 0.35.0',
		],
		['sglang-qwen2-5-vl-7b-instruct', 'Qwen/Qwen2.5-VL-7B-Instruct', 'SGLang 0.5.22'],
		['sglang-qwen2-5-vl-3b-instruct', 'Qwen/Qwen2.5-VL-3B-Instruct', 'SGLang 0.5.22'],
	] as const)('restores the measured configuration from ?model=%s', async (id, model, build) => {
		const { site, field, settled } = page(undefined, true, `?model=${id}`);
		try {
			await settled();
			expect(field('name').textContent).toBe(model);
			const sglangRecipe = id.startsWith('sglang-');
			const image = sglangRecipe ? images.sglang : images.vllm;
			const version = sglangRecipe ? image.split(':v')[1].split('-')[0] : images.vllmVersion;
			expect(field('serve').textContent).toContain(image);
			expect(field('tested').hidden).toBe(false);
			expect(field('tested').textContent).toContain(build);
			expect(field('launch-change').hidden).toBe(false);
			expect(field('launch-change').textContent).toContain(version);
			expect(field('benchmark-build').textContent).toBe(build);
			expect(field('benchmark').hidden).toBe(false);
			expect(field('benchmark-host').textContent).toBe(measurement(id, 1).host);
			expect(field('tested-launch').hidden).toBe(false);
			expect(field('tested-serve-label').textContent).toContain(build);
			expect(field('tested-serve-copy').dataset.copyCommandText).toContain(
				`/recipe-launch/${id}.sh`
			);
			expect(field('serve-label').textContent).toContain(`${version} · Untested`);
			expect([1, 16, 64].map((n) => field(`throughput-${n}`).textContent)).toEqual(
				[1, 16, 64].map((n) => measurement(id, n).rate)
			);
		} finally {
			await site.happyDOM.close();
		}
	});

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

	test('shows energy only with the matching rate and clears it between models', async () => {
		const { site, field, change, settled } = page(undefined, true, '', undefined, '', {
			value: QWEN3_TEMPLATE,
			result: {
				at: '2026-12-30T19:45:28Z',
				bareMetal: false,
				throughput: [
					[1, '120.00'],
					[16, '512.00'],
					[64, '888.00'],
				],
				energy: { 16: { watts: '768', joulesPerToken: '1.5' } },
			},
		});
		try {
			change('model', QWEN3_TEMPLATE, 'change');
			await settled();
			expect(field('benchmark-host').textContent).toBe('a virtual machine');
			expect(field('power-heading').hidden).toBeFalse();
			expect(field('energy-heading').hidden).toBeFalse();
			expect(field('energy-method').textContent).toContain('median output rate');
			const body = field('benchmark-rates');
			expect(
				Array.from(body.querySelectorAll('tr'), (row) =>
					Array.from(row.children, (cell) => cell.textContent)
				)
			).toEqual([
				['1', '120.00', '—', '—'],
				['16', '512.00', '768', '1.5'],
				['64', '888.00', '—', '—'],
			]);
			change('model', HY_SOURCE, 'change');
			expect(field('benchmark').hidden).toBeTrue();
			expect(field('benchmark-context').textContent).toBe('');
			expect(body.childElementCount).toBe(0);
			await settled();
			expect(field('power-heading').hidden).toBeTrue();
			expect(field('energy-heading').hidden).toBeTrue();
			expect(field('energy-method').textContent).toBe('');
			expect(body.querySelectorAll('td')).toHaveLength(2);
			expect(field('throughput-4').textContent).toBe(
				measurement(modelChoice(HY_SOURCE).id, 4).rate
			);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('switches between builds without reusing the alternate command, host or rates', async () => {
		const guide = MODEL_PAGES.find(({ checkpoint }) => checkpoint === QWEN3_MODEL);
		const { site, field, change, settled } = page(undefined, true, '', guide);
		try {
			expect(field('benchmark-host').textContent).toBe('bare metal');
			change('model', `${VLLM_ORIGIN}/openai/gpt-oss-20b?hardware=mi300x`, 'change');
			expect(field('benchmark').hidden).toBe(true);
			await settled();
			const earlier = measurement('vllm-gpt-oss-20b', 1);
			expect(field('benchmark-host').textContent).toBe(earlier.host);
			expect(field('throughput-1').textContent).toBe(earlier.rate);
			expect(field('tested-launch').hidden).toBeFalse();
			expect(field('launch-change').hidden).toBe(false);
			expect(field('benchmark-build').textContent).toBe('vLLM 0.35.0');
			change('model', HY_SOURCE, 'change');
			await settled();
			expect(field('tested-launch').hidden).toBeTrue();
			expect(field('tested-serve-copy').dataset.copyCommandText).toBe('');
			expect(field('tested-script').hasAttribute('href')).toBeFalse();
			const benchmark = field('benchmark');
			expect(benchmark.querySelectorAll('tbody tr')).toHaveLength(2);
			expect(field('throughput-4').textContent).toBe(
				measurement(modelChoice(HY_SOURCE).id, 4).rate
			);
			expect(field('benchmark-method').textContent).toContain('38–40 input tokens');
			expect(field('benchmark-context').textContent).toBe(
				'38–40 input tokens + 128 output tokens = 166–168 tokens per request'
			);
			change('model', QWEN3_TEMPLATE, 'change');
			expect(benchmark.querySelector('#fit-throughput-4')).toBeNull();
			for (const count of [1, 16, 64]) {
				expect(field(`throughput-${count}`).textContent).toBe(
					measurement(modelChoice(QWEN3_TEMPLATE).id, count).rate
				);
			}
			expect(field('benchmark-method').textContent).toContain('512 random input tokens');
			expect(field('benchmark-context').textContent).toBe(
				'512 input tokens + 128 output tokens = 640 tokens per request'
			);
			expect(field('benchmark-method').textContent).toContain('requests sent together');
			expect(field('benchmark-host').textContent).toBe('bare metal');
			expect(field('launch-change').textContent).toBe('');
			expect(field('benchmark-build').textContent).toBe('vLLM 0.36.0rc1.dev217+g124544149');
		} finally {
			await site.happyDOM.close();
		}
	});
});

describe('Tested MI300X templates', () => {
	test.each([WORLDFLOW_REPO, `https://huggingface.co/${WORLDFLOW_MODEL}`, WORLDFLOW_TEMPLATE])(
		'loads a video render instead of a model server for %s',
		async (input) => {
			const { site, field, change, submit, settled } = page();
			try {
				field('cloud-omp').click();
				change('repo', input);
				submit();
				await settled();
				expect(field('name').textContent).toBe(WORLDFLOW_MODEL);
				expect(field('tested').hidden).toBe(false);
				expect(field('tested').textContent).toContain('PyTorch 2.15.0');
				expect(field('cloud-omp-option').hidden).toBe(true);
				expect(field('recipe-memory').hidden).toBe(true);
				expect(field('demo').closest('[hidden]')).toBe(field('intro'));
				expect(field('title').textContent).toContain('1 × MI300X');
				expect(field('settings').hidden).toBe(true);
				expect(field('sample').hidden).toBe(false);
				expect(field('sample').querySelector('video')?.poster).toContain('worldflow.webp');
				const result = field('validation');
				expect(result.hidden).toBeFalse();
				const facts = new Map(
					Array.from(
						result.querySelectorAll('dt'),
						(label) =>
							[label.textContent, label.nextElementSibling?.textContent] as const
					)
				);
				expect(facts.get('Format')).toBe('H.264');
				expect(facts.get('Frame rate')).toBe('24 fps');
				expect(facts.get('Render including load')).toMatch(RENDER_TIME);
				expect(facts.get('Sampled GPU memory')).toMatch(SAMPLED_MEMORY);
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
				expect(result.hidden).toBeTrue();
				expect(result.textContent).toBe('');
				expect(field('video-intro').hidden).toBe(true);
				expect(field('cloud-omp-option').hidden).toBe(false);
				expect(field('demo').closest('[hidden]')).toBeNull();
				expect(field('settings').hidden).toBe(false);
				expect(field('cloud-start').textContent).toContain('journalctl -fu hotaisle-fit');
			} finally {
				await site.happyDOM.close();
			}
		}
	);

	test.each(
		[
			{
				model: QWEN3_MODEL,
				source: QWEN3_TEMPLATE,
				gpus: 1,
				build: 'vLLM 0.36.0rc1.dev217+g124544149',
			},
			{
				model: DEEPSEEK_MODEL,
				source: DEEPSEEK_TEMPLATE,
				gpus: 8,
				build: 'SGLang 17c0bb6bf (patched)',
			},
		].flatMap((entry) =>
			[entry.model, `https://huggingface.co/${entry.model}`, entry.source].map((input) => ({
				...entry,
				input,
			}))
		)
	)(
		'loads the hardware-tested configuration for $input',
		async ({ model, source, gpus, input, build }) => {
			const { site, field, change, submit, settled } = page();
			try {
				change('repo', input);
				submit();
				await settled();
				expect(field('name').textContent).toBe(model);
				expect(field('source').getAttribute('href')).toBe(source);
				expect(field('tested').hidden).toBe(false);
				const benchmark = field('benchmark');
				expect(benchmark.hidden).toBe(false);
				expect(field('benchmark-method').textContent).toContain('on bare metal');
				expect(field('benchmark-method').textContent).toContain(build);
				expect(field('tested').textContent).toContain(build);
				expect(field('launch-change').hidden).toBe(true);
				const rows = field('benchmark-rates').querySelectorAll('tr');
				expect(Array.from(rows, (row) => row.querySelector('th')?.textContent)).toEqual([
					'1',
					'16',
					'64',
				]);
				expect(Array.from(rows, (row) => row.querySelector('td')?.textContent)).toEqual(
					[1, 16, 64].map((count) => measurement(modelChoice(source).id, count).rate)
				);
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
				expect(benchmark.hidden).toBe(true);
				submit();
				expect(field('repo').getAttribute('aria-invalid')).toBe('true');
				expect(field('tested').hidden).toBe(true);
				expect(benchmark.hidden).toBe(true);
			} finally {
				await site.happyDOM.close();
			}
		}
	);

	test('clears measured throughput for estimates and pending or failed lookups', async () => {
		const guide = MODEL_PAGES.find(({ checkpoint }) => checkpoint === QWEN3_MODEL);
		const { field, site, change, submit, settled } = page(
			nativeHub(PARAMS, []),
			true,
			'',
			guide
		);
		try {
			const benchmark = field('benchmark');
			expect(benchmark.hidden).toBe(false);
			expect(field('throughput-64').textContent).toBe(
				measurement(modelChoice(QWEN3_TEMPLATE).id, 64).rate
			);
			change('model', 'Qwen/Qwen3-8B', 'change');
			expect(benchmark.hidden).toBe(true);
			change('model', QWEN3_TEMPLATE, 'change');
			expect(benchmark.hidden).toBe(false);
			change('repo', NEMO);
			submit();
			expect(benchmark.hidden).toBe(true);
			await settled();
			expect(field('repo').getAttribute('aria-invalid')).toBe('true');
			expect(benchmark.hidden).toBe(true);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('switches the GLM-5.4 build and measurements together, including on shared links', async () => {
		const guide = MODEL_PAGES.find(({ checkpoint }) => checkpoint === 'zai-org/GLM-5.4-FP8');
		const { field, site } = page(undefined, true, '?model=sglang-glm-5-4-fp8', guide);
		try {
			for (const [engine, port, patch] of [
				['SGLang', 30_000, 'TRITON_DUAL_BANK_FUSED_MAX_ROWS'],
				['vLLM', 8000, '_*.abi3.so'],
			] as const) {
				const id = `${engine.toLowerCase()}-glm-5-4-fp8`;
				const rates = [1, 16, 64].map((count) => measurement(id, count).rate);
				if (engine === 'vLLM') {
					field('vllm-glm-5-4-fp8-option').click();
				}
				expect(field('model').value).toBe('GLM-5.4-FP8');
				expect(field('tested').textContent).toContain(engine);
				expect(field('title').textContent).toContain('8 × MI300X');
				expect(field('benchmark').hidden).toBe(false);
				expect([1, 16, 64].map((n) => field(`throughput-${n}`).textContent)).toEqual(rates);
				const command = field('serve-copy').dataset.copyCommandText;
				expect(command).toContain(patch);
				expect(command).toContain(`-p 127.0.0.1:${port}:${port}`);
				expect(command).toContain('--revision 8821d1de13c36c09d7eb89c3b5c95dc6d24599cd');
				expect(command).toBe(field('serve').textContent);
				expectParameterHelp(field('serve'));
			}
		} finally {
			await site.happyDOM.close();
		}
	});

	test('switches R1 measurements, commands and boot files with the selected server', async () => {
		const guide = MODEL_PAGES.find(({ checkpoint }) => checkpoint === DEEPSEEK_MODEL);
		const { field, site, doc } = page(undefined, true, '', guide);
		try {
			initializeCopyCommandScript(doc);
			expect(configuration(doc, R1.standard.selection).checked).toBe(true);
			const original = field('serve').textContent;
			field('prompt-copy').click();
			expect(await site.navigator.clipboard.readText()).toBe(field('prompt').textContent);
			expect(field('prompt-copy').textContent).toBe('Copied');
			for (const recipe of [R1.standard, R1.aiter, R1.vllm, R1.standard]) {
				const { engine, selection, version, gpus, port, boot } = recipe;
				const { date, rate } = measurement(recipe.id, 16);
				const option = configuration(doc, selection);
				if (!option.checked) {
					option.click();
					expect(field('prompt-copy').textContent).toBe('Copy');
				}
				const label = recipe === R1.aiter ? 'SGLang AITER' : engine;
				expect(option.closest('label')?.textContent).toContain(label);
				const prompt = field('prompt').textContent;
				expect(prompt).toContain(`${DEEPSEEK_MODEL} (${label}`);
				const machine = gpus === 8 ? 'bare-metal server' : 'VM';
				expect(prompt).toContain(`one ${machine} with ${gpus} × MI300X`);
				expect(field('prompt-copy').dataset.copyCommandText).toBe(prompt);
				expect(field('name').textContent).toBe(DEEPSEEK_MODEL);
				expect(field('title').textContent).toContain(`${gpus} × MI300X`);
				expect(field('tested').hidden).toBe(false);
				expect(field('tested').textContent).toContain(`${engine} ${version}`);
				expect(field('tested-date').getAttribute('datetime')).toBe(date);
				expect(field('benchmark').hidden).toBe(false);
				expect(field('benchmark-build').textContent).toBe(`${engine} ${version}`);
				expect(field('throughput-16').textContent).toBe(rate);
				expect(field('tested-date').textContent).toBe(
					new Date(date).toLocaleString(undefined, {
						dateStyle: 'short',
						timeStyle: 'medium',
					})
				);
				expect(field('tabs').hidden).toBe(false);
				expect(field('history').hidden).toBe(true);
				expect(field('source').getAttribute('href') ?? '').toStartWith(selection);
				const command = field('serve').textContent;
				const tp = engine === 'vLLM' ? '--tensor-parallel-size' : '--tp';
				expect(command).toContain(`${tp} ${gpus}`);
				expect(command).toContain(`-p 127.0.0.1:${port}:${port}`);
				expect(field('serve-copy').dataset.copyCommandText).toBe(command);
				expect(field('verify').textContent).toContain(`localhost:${port}/`);
				if (boot) {
					expect(cloudInitURL(field).searchParams.get('recipe')).toBe(boot);
				} else {
					expect(field('cloud-init').hidden).toBe(true);
					expect(field('cloud-copy').dataset.copyCommandText).toBeUndefined();
				}
			}
			expect(field('serve').textContent).toBe(original);
		} finally {
			await site.happyDOM.close();
		}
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
	test.each([
		['vllm-inclusionai-ling-3.3-flash-default', 'inclusionAI/Ling-3.3-flash', 2048],
		['vllm-primeintellect-intellect-4-default', 'PrimeIntellect/INTELLECT-4', 8192],
	] as const)(
		'restores the measured release from the previous %s link',
		async (id, name, context) => {
			const { site, field, settled } = page(undefined, true, `?model=${id}`);
			try {
				await settled();
				expect(field('name').textContent).toBe(name);
				expect(field('throughput-64').textContent).toBe(measurement(id, 64).rate);
				expect(field('serve').textContent).toContain(`--max-model-len ${context}`);
				expect(field('trust').hidden).toBe(name !== 'inclusionAI/Ling-3.3-flash');
				expectParameterHelp(field('serve'));
			} finally {
				await site.happyDOM.close();
			}
		}
	);

	test('keeps the December DeepSeek shared link distinct from the October default', async () => {
		const { site, field, change, settled } = page(
			undefined,
			true,
			'?model=vllm-deepseek-ai-deepseek-v4.1-flash-fp8_1214'
		);
		const upstream = 'https://recipes.vllm.ai/deepseek-ai/DeepSeek-V4.1-Flash?hardware=mi300x';
		try {
			await settled();
			expect(field('name').textContent).toBe('deepseek-ai/DeepSeek-V4.1-Flash-1214');
			expect(field('source').getAttribute('href')).toBe(`${upstream}&variant=fp8_1214`);
			expect(field('throughput-64').textContent).toBe(
				measurement(modelChoice(`${upstream}&variant=fp8_1214`).id, 64).rate
			);
			expect(field('serve').textContent).toContain(
				'--revision 1589ebaad349c28fa53ee02584ff0b48c1728522'
			);
			change('model', upstream, 'change');
			await settled();
			expect(field('name').textContent).toBe('deepseek-ai/DeepSeek-V4.1-Flash-1017');
			expect(field('source').getAttribute('href')).toBe(upstream);
			expect(field('tested').textContent).toContain('0.34.1rc1.dev254+gde7cf7f8c.rocm100');
			expect(field('benchmark').hidden).toBe(false);
			expect(field('throughput-64').textContent).toBe(
				measurement(modelChoice(upstream).id, 64).rate
			);
			expect(field('serve').textContent).toContain(
				'--revision 08c8657f02291e11b6f6b63e0e16014f8e748518'
			);
			change('model', `${upstream}&variant=fp8`, 'change');
			await settled();
			expect(field('name').textContent).toBe('deepseek-ai/DeepSeek-V4.1-Flash');
			expect(field('throughput-64').textContent).toBe(
				measurement(modelChoice(`${upstream}&variant=fp8`).id, 64).rate
			);
			expect(field('serve').textContent).toContain(
				'--revision 314113f8a7dadb388215396ba5fbee2c610a04d6'
			);
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([HY_FLASH, `https://huggingface.co/${HY_FLASH}`, HY_SOURCE])(
		'loads the reviewed two-GPU BF16 recipe for %s without an upstream lookup',
		async (input) => {
			const { site, field, change, submit, settled } = page();
			try {
				change('repo', input);
				submit();
				await settled();
				expect(field('name').textContent).toBe(HY_FLASH);
				expect(field('tested').hidden).toBe(false);
				expect(field('tested').textContent).toContain(
					'vLLM 0.36.0rc1.dev217+g124544149 (patched)'
				);
				const benchmark = field('benchmark');
				expect(benchmark.hidden).toBe(false);
				const rows = field('benchmark-rates').querySelectorAll('tr');
				expect(
					Array.from(rows, (row) => [
						row.querySelector('th')?.textContent,
						row.querySelector('td')?.textContent,
					])
				).toEqual(
					[1, 4].map((count) => [
						String(count),
						measurement(modelChoice(HY_SOURCE).id, count).rate,
					])
				);
				const method = field('benchmark-method').textContent;
				expect(method).toContain(
					`vLLM 0.36.0rc1.dev217+g124544149 (patched) on ${measurement(modelChoice(HY_SOURCE).id, 1).host}`
				);
				expect(method).toContain('38–40 input tokens and generated 128 tokens');
				expect(method).toContain('median of three warm runs');
				expect(method).not.toContain('512 random input tokens');
				expect(field('source').getAttribute('href')).toBe(HY_SOURCE);
				expect(field('title').textContent).toContain('2 × MI300X');
				expect(mi300xRental(2)).toEqual({
					rate: field('rate').textContent,
					terms: field('terms').textContent,
				});
				expect(field('recipe-note').textContent).toContain('Engram');
				expect(field('memory-summary').textContent).toBe('Published weights: 440.5 GB');
				expect(field('memory-explanation').textContent).toContain('not GPU memory');
				expect(field('measured-memory').textContent).toContain('151 GiB of host RAM');
				expect(field('sizing-toggle').hidden).toBe(true);
				expect(field('sizing').hasAttribute('open')).toBe(true);
				expect(field('memory').hidden).toBe(true);
				expect(field('workload').hidden).toBe(true);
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
				expect(benchmark.hidden).toBe(true);
				expect(field('recipe').hidden).toBe(true);
				expect(field('settings').hidden).toBe(false);
				expect(field('command').textContent).toContain('vllm serve Qwen/Qwen3-8B');
			} finally {
				await site.happyDOM.close();
			}
		}
	);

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

	test('uses the tested Qwen4 BF16 launch instead of the upstream gfx950 decoder on MI300X', async () => {
		const { site, field, change, settled } = page();
		try {
			const url = `${VLLM_ORIGIN}/Qwen/Qwen4-35B-A3B?hardware=mi300x&variant=bf16`;
			change('model', url, 'change');
			await settled();
			expect(field('tested').hidden).toBe(false);
			expect(field('benchmark').hidden).toBe(false);
			expect(field('throughput-64').textContent).toBe(
				measurement(modelChoice(url).id, 64).rate
			);
			expect(field('tested').textContent).toContain('vLLM 0.36.0rc1.dev879+g20a55dfe0');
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

	test.each([
		[
			'sglang-deepseek-v4-flash-fp8',
			'sgl-project/DeepSeek-V4-Flash-FP8',
			2,
			'--tp 2',
			'--attn-dp-size 2',
		],
		['sglang-glm-5-3-flash', 'zai-org/GLM-5.3-Flash', 2, '--tp-size 2', '--ep-size 2'],
		[
			'vllm-inkling-2-small-mxfp8',
			INKLING,
			4,
			'--tensor-parallel-size 4',
			'--max-num-batched-tokens 4096',
		],
		['vllm-glm-4-7', 'zai-org/GLM-4.7', 4, '--tensor-parallel-size 4', '--max-model-len auto'],
		[
			'vllm-zai-org-glm-4.7-fp8',
			'zai-org/GLM-4.7-FP8',
			2,
			'--tensor-parallel-size 2',
			'--max-model-len auto',
		],
	] as const)('restores the measured minimum width for %s', async (id, model, gpus, tp, flag) => {
		const { rate } = measurement(id, 16);
		const { site, field, settled } = page(undefined, true, `?model=${id}`);
		try {
			await settled();
			expect(field('name').textContent).toBe(model);
			expect(field('title').textContent).toContain(`${gpus} × MI300X`);
			expect(field('throughput-16').textContent).toBe(rate);
			expect(field('launch-change').hidden).toBe(true);
			const { script } = await bootFile(field);
			for (const command of [field('serve-copy').dataset.copyCommandText, script]) {
				expect(command).toContain(tp);
				expect(command).toContain(flag);
				if (model === INKLING) {
					expect(command).toContain('--allowed-media-domains offline.invalid');
					expect(command).toContain(SPECULATION);
				}
			}
		} finally {
			await site.happyDOM.close();
		}
	});

	test('reloads the former live Qwen3.8-27B link and keeps BF16 and FP8 pins separate', async () => {
		const model = 'Qwen/Qwen3.8-27B';
		const upstream = `${VLLM_ORIGIN}/${model}?hardware=mi300x`;
		const bf16Id = 'vllm-qwen-qwen3.8-27b-default';
		const fp8Id = 'vllm-qwen3-8-27b-fp8';
		const query = `?model=${bf16Id}`;
		const { rate: bf16Rate } = measurement(bf16Id, 16);
		const { site, field, change, settled } = page(undefined, true, query);
		try {
			await settled();
			const bf16 = field('serve-copy').dataset.copyCommandText;
			expect(field('name').textContent).toBe(model);
			expect(field('source').getAttribute('href')).toBe(`${upstream}&variant=default`);
			expect(field('benchmark-build').textContent).toBe('vLLM 0.36.0+rocm101');
			expect(field('throughput-16').textContent).toBe(bf16Rate);
			expect(field('launch-change').hidden).toBe(true);
			expect(bf16).toContain('--revision 37561816e66b5b9153b1b64c10968c18c1e6f4a0');
			expect(bf16).not.toContain('--kv-cache-dtype fp8');
			expect(cloudInitURL(field).searchParams.get('recipe')).toBe(`${model}-default`);
			change('model', `${upstream}&variant=fp8`, 'change');
			await settled();
			expect(site.location.search).toBe(`?model=${fp8Id}`);
			expect(field('name').textContent).toBe(`${model}-FP8`);
			expect(field('benchmark-build').textContent).toBe('vLLM 0.36.0rc1.dev666+gc389fd6fa');
			expect(field('throughput-16').textContent).toBe(measurement(fp8Id, 16).rate);
			expect(field('launch-change').hidden).toBe(false);
			expect(field('serve-copy').dataset.copyCommandText).toContain('--kv-cache-dtype fp8');
			expect(field('serve').textContent).toContain(
				'--revision c3a462cc3d38cf351f3b26cbd763469eeb74ef81'
			);
			expect(cloudInitURL(field).searchParams.get('recipe')).toBe(model);
			change('model', `${upstream}&variant=default`, 'change');
			await settled();
			expect(site.location.search).toBe(query);
			expect(field('serve-copy').dataset.copyCommandText).toBe(bf16);
			expect(field('throughput-16').textContent).toBe(bf16Rate);
			expect(field('launch-change').hidden).toBe(true);
			expect(cloudInitURL(field).searchParams.get('recipe')).toBe(`${model}-default`);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('a live variant of a reviewed recipe reloads without using the pinned FP8 boot file', async () => {
		const id = LIVE_MODEL;
		const url = LIVE_URL;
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
			expect(query).toBe('?model=vllm-mindlab-research-macaron-v1-coding-venti-default');
			expect(original.field('name').textContent).toBe(id);
		} finally {
			await original.site.happyDOM.close();
		}
		const { site, field, settled } = page(fetchRecipe, true, query);
		try {
			await settled();
			expect(field('repo').value).toBe(url);
			expect(field('model').value).toBe(modelChoice(url).label);
			expect(field('tested').hidden).toBe(true);
			expect(field('benchmark').hidden).toBe(true);
			expect(field('name').textContent).toBe(id);
			expect(field('serve').textContent).not.toContain('--quantization fp8_per_channel');
			expect(field('cloud-init').hidden).toBe(true);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('links to the source instead of serving a substituted variant', async () => {
		const id = LIVE_MODEL;
		const url = LIVE_URL;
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
			expect(field('output').hasAttribute('inert')).toBe(false);
			expect(field('result').hidden).toBe(true);
			expect(field('lookup-status').textContent).toContain('substituted');
			expect(field('lookup-status').querySelector('a')?.href).toBe(url);
			expect(field('recipe').hidden).toBe(true);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('does not show the previous estimate or source for an unknown live checkpoint', async () => {
		const id = 'other/New-Model';
		const { site, field, change, submit, settled } = page(() =>
			Promise.resolve(Response.json({ ...RECIPE, hf_id: id, argv: ['vllm', 'serve', id] }))
		);
		try {
			change('model', QWEN3_TEMPLATE, 'change');
			await settled();
			change('repo', `${VLLM_ORIGIN}/${id}?hardware=mi300x`);
			submit();
			await settled();
			expect(field('memory-summary').textContent).toBe('Weight size unavailable');
			expect(field('weight-files').hasAttribute('href')).toBe(false);
			expect(field('memory').hidden).toBe(true);
			expect(field('workload').hidden).toBe(true);
			expect(field('serve').textContent).toContain(`serve ${id}`);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('loads published weight information with the configured Inkling recipe and copies intact arguments', async () => {
		const urls: string[] = [];
		const { site, field, change, submit, settled } = page((url) => {
			urls.push(url);
			return Promise.resolve(
				Response.json({ ...RECIPE, docker_command: 'docker run --privileged' })
			);
		});
		try {
			change('repo', RECIPE_URL);
			submit();
			await settled();
			expect(urls).toEqual([`https://recipes.vllm.ai/${INKLING}.json?hardware=mi300x`]);
			expect(field('source').getAttribute('href')).toBe(RECIPE_URL);
			expect(field('name').textContent).toBe(INKLING);
			expect(field('weight-files').getAttribute('href')).toContain(`${INKLING}/tree/`);
			expect(field('recipe-memory').hidden).toBe(false);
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
			change('repo', 'https://recipes.vllm.ai/zai-org/GLM-5.2?variant=default&features=none');
			submit();
			await settled();
			expect(urls).toEqual([
				'https://recipes.vllm.ai/zai-org/GLM-5.2.json?variant=default&features=none&hardware=mi300x',
			]);
			expect(field('name').textContent).toBe('zai-org/GLM-5.2-FP8');
			expect(field('weight-files').getAttribute('href')).toContain(
				'zai-org/GLM-5.2-FP8/tree/'
			);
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
			expect(field('prompt').textContent).toContain('one bare-metal server with 8 × MI300X');
			expect(router).toContain('--worker-urls http://127.0.0.1:8100');
			expect(field('verify').textContent).toContain('localhost:8000/v1/models');
		} finally {
			await site.happyDOM.close();
		}
	});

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
			change('repo', `${RECIPE_URL}&strategy=multi_node_tp&nodes=2`);
			submit();
			await settled();
			expect(field('rate').textContent).toBe('');
			expect(field('terms').textContent).toContain('2 machines');
			expect(field('serve').textContent).toContain('--node-rank 0');
			expect(field('prompt').textContent).toContain(
				'2 bare-metal servers with 8 × MI300X each'
			);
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

describe('Model fit page to Worker', () => {
	test('offers the pinned SGLang command and SPX requirements for GLM-5.2 PTPC', async () => {
		const { site, field, change, submit, settled } = page(glmHub);
		try {
			const url = `https://huggingface.co/${GLM}`;
			change('context', '8192');
			change('sequences', '4');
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
		const { site, field, change, submit, settled } = page(lookup);
		try {
			change('repo', id);
			submit();
			await settled();
			expect(field('cache-note').textContent).toContain('512 tokens');
			expect(field('launch').hidden).toBe(true);
			change('sequences', '16');
			change('context', '8192');
			expect(field('value-cache').textContent).toBe('0.6 GB');
			change('context', '32768');
			expect(field('value-cache').textContent).toBe('2.2 GB');
		} finally {
			await site.happyDOM.close();
		}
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
		const { site, field, change, submit, settled } = page(lookup);
		try {
			change('repo', id);
			submit();
			await settled();
			expect(field('name').textContent).toBe(id);
			expect(field('memory').hidden).toBe(false);
			expect(field('label-cache').textContent).toBe('Cache and state');
			expect(field('cache-note').textContent).toContain('FP32 recurrent state');
			expect(field('weights-only').hidden).toBe(true);
			expect(field('launch').hidden).toBe(true);
			expect(field('cloud-init').hidden).toBe(true);
			const before = field('total').textContent;
			change('sequences', '16');
			expect(field('total').textContent).not.toBe(before);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('opens the reviewed tokenizer guide from a shared OpenUncensored weights link', async () => {
		const id = 'openuncensored-qwen4-35b-a3b-uncensored';
		const { site, field, settled } = page(hub, true, `?model=${id}&source=guide#models`);
		try {
			await settled();
			expect(site.location.search).toBe(`?model=vllm-${id}&source=guide`);
			expect(site.location.hash).toBe('#models');
			expect(field('name').textContent).toBe('OpenUncensored/Qwen4-35B-A3B-Uncensored');
			expect(field('weights-only').hidden).toBe(true);
			expect(field('trust').hidden).toBe(false);
			expect(field('recipe-note').textContent).toContain('tokenization_qwen4.py');
			expect(field('serve-copy').dataset.copyCommandText).toBe(field('serve').textContent);
			expect((await bootFile(field)).automatic).toBe(false);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('keeps the OpenUncensored Ergo terms and pinned draft distinct from its adapter', async () => {
		const id = 'OpenUncensored/Ergo-Uncensored';
		const guide = MODEL_PAGES.find(({ checkpoint }) => checkpoint === id);
		const { site, field, doc, change } = page(hub, true, '', guide);
		try {
			const license = doc.querySelector('[data-fit-license]:not([hidden])');
			expect(license?.textContent).toContain('$20 million');
			expect(license?.querySelector('a')?.href).toBe(
				`https://huggingface.co/${id}/blob/973074caa17ce970cc78d5881e13b7ab9cb1d90d/LICENSE.md`
			);
			expect(field('serve').textContent).toContain(`serve ${id}`);
			expect(field('serve').textContent).toContain('"model":"Amazon-FMR/Ergo-dspark"');
			expect(field('serve').textContent).toContain(
				'"revision":"dd6ea892381880c614a3b6167efb37ebd6dc781f"'
			);
			change('model', `${id}-LoRA`, 'change');
			expect(field('lookup-status').textContent).toContain(
				'LoRA adapter requires Amazon-FMR/Ergo'
			);
			expect(field('recipe').hidden).toBe(true);
			expect(field('tested').hidden).toBe(true);
			expect(field('cloud-init').hidden).toBe(true);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('keeps OpenUncensored loading failures separate from the Ling launch', async () => {
		const guide = MODEL_PAGES.find(
			({ checkpoint }) => checkpoint === 'OpenUncensored/Ling-3.2-flash-Uncensored'
		);
		const { site, field, change, settled } = page(hub, true, '', guide);
		try {
			expect(field('title').textContent).toContain('8 × MI300X');
			expect(field('serve').textContent).toContain('--max-model-len 2048');
			expect(field('serve').textContent).toContain('--language-model-only');
			expect(field('serve').textContent).not.toContain('--trust-remote-code');
			const checkWeights = async (name: string, reason: string) => {
				change('model', `OpenUncensored/${name}-Uncensored`, 'change');
				await settled();
				expect(field('terms').textContent).toContain(reason);
				expect(field('weights-only').hidden).toBe(false);
				expect(field('recipe').hidden).toBe(true);
				expect(field('tested').hidden).toBe(true);
				expect(field('benchmark').hidden).toBe(true);
				expect(field('cloud-init').hidden).toBe(true);
				expect(field('ai-prompt').hidden).toBe(true);
				expect(field('prompt-copy').dataset.copyCommandText).toBeUndefined();
			};
			await checkWeights('GLM-5.4', 'glm_loop');
			await checkWeights('NemoChonk-Nano-95B-A7B', 'mistral5 quantization on ROCm');
			await checkWeights('Realtime1-Mini-Thinker', 'compatibility: unverified');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('switches from a tested recipe to licensed weights and a base-dependent adapter', async () => {
		const guide = MODEL_PAGES.find(({ checkpoint }) => checkpoint === QWEN3_MODEL);
		const id = 'OpenUncensored/Realtime1-Mini-Thinker-Uncensored';
		const { site, doc, field, change, settled } = page(hub, true, '', guide);
		try {
			change('model', id, 'change');
			await settled();
			expect(field('name').textContent).toBe(id);
			expect(field('title').textContent).toContain('72.3 GB of model weights');
			expect(field('weights-only').hidden).toBe(false);
			expect(field('tested').hidden).toBe(true);
			expect(field('benchmark').hidden).toBe(true);
			expect(field('recipe').hidden).toBe(true);
			expect(field('cloud-init').hidden).toBe(true);
			const warning = doc.querySelector('[data-fit-license]:not([hidden])');
			expect(warning?.textContent).toContain(
				'Hosted services require a separate written license'
			);
			expect(warning?.querySelector('a')?.href).toBe(
				`https://huggingface.co/${id}/blob/444356875b8261a845aed813533c179a0ffe3f34/LICENSE`
			);
			change('model', 'OpenUncensored/Qwen4-35B-A3B-Uncensored-LoRA', 'change');
			expect(field('result').hidden).toBe(true);
			expect(field('lookup-status').textContent).toContain('LoRA adapter requires Qwen/');
			expect(warning?.hasAttribute('hidden')).toBe(true);
			expect(site.location.search).toContain(
				'model=openuncensored-qwen4-35b-a3b-uncensored-lora'
			);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('shows only weights for an unreviewed publisher of the same vision model', async () => {
		const id = 'other/Hy4.1-flash';
		const guide = MODEL_PAGES.find(({ checkpoint }) => checkpoint === QWEN3_MODEL);
		const { site, field, change, submit, settled } = page(flashHub(id), true, '', guide);
		try {
			expect(field('benchmark').hidden).toBe(false);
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
			expect(field('benchmark').hidden).toBe(true);
			expect(field('rent').hidden).toBe(true);
			expect(field('rent-link').hasAttribute('href')).toBe(false);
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
		{ checkpoint: { precision: 'BF16', bytes: 4_000_000_000, linear: { stateHeads: 8 } } },
	])('rejects incomplete sizing data without reporting a failed fit %#', async (fields) => {
		const { site, field, change, submit, settled } = page();
		try {
			const model = { ...FIT_MODELS[0], id: CUSTOM, revision: SHA, ...fields };
			Object.assign(site, { fetch: () => Promise.resolve(Response.json({ model })) });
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
			change('repo', NEMO);
			submit();
			await settled();
			expect(field('lookup-status').textContent).toContain('complete set of safetensors');
			expect(field('repo').getAttribute('aria-describedby')).toContain('fit-lookup-status');
			expect(field('import').hasAttribute('open')).toBe(true);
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
			change('repo', 'https://example.com/other/model');
			expect(field('result').hidden).toBe(true);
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
			expect(field('lookup').hidden).toBe(false);
			expect(field('repo').value).toBe(FIT_MODELS[0].id);
			change('repo', 'another/model');
			expect(field('result').hidden).toBe(true);
		} finally {
			await site.happyDOM.close();
		}
	});
});
