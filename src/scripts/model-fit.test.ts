/// <reference types="bun-types" />
import { describe, expect, setSystemTime, test } from 'bun:test';
import { spawnSync, YAML } from 'bun';
import { Window } from 'happy-dom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ModelFit } from '@/components/ModelFit.tsx';
import sglang from '@/data/recipes/sglang.json';
import vllm from '@/data/recipes/vllm.json';
import { CLOUD_INIT_PATH } from '@/lib/fit-cloud-init.ts';
import type { FitModel } from '@/lib/fit-models.ts';
import { FIT_MODELS, MODEL_EMAIL_PATH, MODEL_LOOKUP_PATH } from '@/lib/fit-models.ts';
import { DEFAULT_FIT_SETTINGS, estimateFit } from '@/lib/model-fit.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import { SGLANG_ROOT, VLLM_ORIGIN } from '@/lib/serving-recipes.ts';
import { initializeModelFit } from '@/scripts/model-fit.ts';
import { handleFitCloudInit } from '@/worker/fit-cloud-init.ts';
import type { HubFetch } from '@/worker/hugging-face.ts';
import type { ModelFitBindings } from '@/worker/model-fit.ts';
import { handleModelFit } from '@/worker/model-fit.ts';
import type { SetupMessage } from '@/worker/model-fit-email.ts';
import { ModelFitLimiter } from '@/worker/model-fit-limiter.ts';

const ORIGIN = 'https://hotaisle.xyz';
const EMAIL = 'tester@example.org';
const BASIC = {
	model: FIT_MODELS[0].id,
	revision: FIT_MODELS[0].revision,
	email: EMAIL,
	context: 8192,
	sequences: 4,
	precision: 'bf16',
};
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

function request(data: unknown, path = MODEL_EMAIL_PATH, origin = ORIGIN) {
	return new Request(`${ORIGIN}${path}`, {
		method: 'POST',
		body: JSON.stringify(data),
		headers: { 'content-type': 'application/json', origin, 'CF-Connecting-IP': '192.0.2.20' },
	});
}

function inbox() {
	const mail: SetupMessage[] = [];
	const limits = new Map<string, ModelFitLimiter>();
	const env: ModelFitBindings = {
		MODEL_FIT_EMAIL: {
			send: (message) => {
				mail.push(message);
				return Promise.resolve({ messageId: 'local-receipt' });
			},
		},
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
	return { env, mail, limits };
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
		const { env } = inbox();
		const urls: string[] = [];
		const redirect: HubFetch = (url, options) => {
			expect(options.redirect).toBe('manual');
			urls.push(url);
			return Promise.resolve(Response.redirect('https://example.org/other', 302));
		};
		const response = await handleModelFit(
			request({ model: CUSTOM }, MODEL_LOOKUP_PATH),
			env,
			redirect
		);
		expect(response.status).toBe(503);
		expect(urls).toHaveLength(1);
	});

	test('uses the trusted template, current rates and separate IP and recipient keys', async () => {
		const { env, mail, limits } = inbox();
		const response = await handleModelFit(
			request({
				...BASIC,
				subject: 'untrusted',
				command: 'untrusted',
				to: 'untrusted',
				cc: 'untrusted',
				replyTo: 'untrusted',
				html: 'untrusted',
				rate: 0,
				context: 32_768,
				sequences: 64,
			}),
			env,
			hub
		);
		expect(await response.json()).toEqual({ accepted: true });
		expect(response.headers.get('cache-control')).toBe('no-store');
		const keys = [...limits.keys()];
		expect(keys).toHaveLength(2);
		expect(keys[0]).toStartWith('ip:');
		expect(keys[0]).not.toContain('192.0.2.20');
		expect(keys[1]).toStartWith('recipient:');
		expect(keys[1]).not.toContain(EMAIL);
		expect(mail).toHaveLength(1);
		expect(mail[0]).toMatchObject({
			from: 'support@hotaisle.app',
			to: EMAIL,
			cc: 'hello@hotaisle.ai',
			replyTo: 'hello@hotaisle.ai',
		});
		expect(JSON.stringify(mail)).not.toContain('untrusted');
		expect(mail[0].text).toContain('$216.96');
		expect(mail[0].text).toContain('--tensor-parallel-size 8');
		expect(mail[0].text).toContain(`--revision ${BASIC.revision}`);
		expect(mail[0].text).toContain('https://hotaisle.xyz/recipes/deepseek-r1');
		expect(mail[0].text).toContain(`${ORIGIN}/will-it-fit`);
		expect(mail[0].text).toContain('http://127.0.0.1:8000/v1/models');
		const site = new Window();
		try {
			const doc = new site.DOMParser().parseFromString(mail[0].html, 'text/html');
			expect(doc.body.textContent).toContain('$216.96');
			const commands = doc.querySelectorAll('pre code');
			expect(commands).toHaveLength(2);
			expect(commands[0].textContent).toContain('--tensor-parallel-size 8');
			expect(commands[1].textContent).toContain('http://127.0.0.1:8000/v1/models');
			for (const command of commands) {
				expect(mail[0].text).toContain(`\n${command.textContent}\n`);
			}
			const urls = Array.from(doc.querySelectorAll('a'), (anchor) => anchor.href);
			expect(urls).toContain(`${ORIGIN}/quick-start`);
			expect(urls).toContain(`${ORIGIN}/recipes/deepseek-r1`);
			const calculator = doc.querySelector(`a[href="${ORIGIN}/will-it-fit"]`);
			expect(calculator?.textContent).toBe(`${ORIGIN}/will-it-fit`);
			expect(calculator?.closest('p')?.textContent).toBe(mail[0].text.split('\n').at(-1));
			const yaml = urls.find((url) => url.startsWith(`${ORIGIN}${CLOUD_INIT_PATH}?`));
			expect(yaml).toBeUndefined();
			for (const body of [doc.body.textContent, mail[0].text]) {
				expect(body?.toLowerCase()).not.toContain('cloud-init');
				expect(body).not.toContain('on boot');
				expect(body).not.toContain('sudo hotaisle-fit');
				expect(body).not.toContain('Custom cloud-init');
			}
		} finally {
			await site.happyDOM.close();
		}
	});
	test.each(['vllm', 'sglang'])(
		'keeps VM cloud-init instructions in a %s setup email',
		async (engine) => {
			const { env, mail } = inbox();
			const response = await handleModelFit(request({ ...BASIC, engine }), env, hub);
			expect(response.status).toBe(200);
			expect(mail).toHaveLength(1);
			expect(mail[0].text).toContain('Cloud-init YAML for this configuration:');
			expect(mail[0].text).toContain('on boot');
			expect(mail[0].html).toContain('Download cloud-init YAML');
		}
	);

	test.each([
		{ email: 'x@example.org\nBcc:a@example.org' },
		{ email: 'a@example.org,other@example.org' },
		{ fax: 'spam' },
		{ model: 'https://example.org/a/b' },
		{ context: 0 },
		{ sequences: 0 },
		{ context: 131_072, sequences: 128 },
		{ precision: '--help' },
		{ engine: 'sglang --trust-remote-code' },
		{ excess: 'x'.repeat(3000) },
	])('rejects invalid or infeasible requests %#', async (bad) => {
		const { env, mail } = inbox();
		expect((await handleModelFit(request({ ...BASIC, ...bad }), env, hub)).status).toBe(400);
		expect(mail).toHaveLength(0);
	});
	test.each([CUSTOM, `https://huggingface.co/${CUSTOM}`, GLM, INKLING])(
		'rejects unapproved email model %s without contacting the model host',
		async (model) => {
			const { env, mail } = inbox();
			const urls: string[] = [];
			const response = await handleModelFit(
				request({ ...BASIC, model, revision: SHA, engine: 'sglang', precision: 'fp8' }),
				env,
				(url, options) => {
					urls.push(url);
					return hub(url, options);
				}
			);
			expect(response.status).toBe(400);
			expect(urls).toEqual([]);
			expect(mail).toHaveLength(0);
		}
	);
	test.each(['ip', 'recipient'])(
		'caps concurrent email attempts per %s across regions',
		async (key) => {
			const { env, mail } = inbox();
			const attempts = Array.from({ length: 4 }, (_, index) => {
				const email = key === 'ip' ? `visitor${index}@example.org` : EMAIL;
				const submission = request({
					...BASIC,
					email: index === 3 ? email.toUpperCase() : email,
				});
				if (key === 'recipient') {
					submission.headers.set('CF-Connecting-IP', `192.0.2.${index + 1}`);
				}
				return handleModelFit(submission, { ...env });
			});
			const responses = await Promise.all(attempts);
			expect(responses.map(({ status }) => status).sort()).toEqual([200, 200, 200, 429]);
			expect(mail).toHaveLength(3);
		}
	);

	test('expires attempts individually and keeps lookup and email limits separate', async () => {
		const { env, mail } = inbox();
		const lookup = () =>
			handleModelFit(request({ model: CUSTOM }, MODEL_LOOKUP_PATH), env, hub);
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
			expect((await handleModelFit(request(BASIC), env)).status).toBe(200);
			expect(mail).toHaveLength(1);
			setSystemTime(start + 60_000);
			expect((await lookup()).status).toBe(200);
			expect((await lookup()).status).toBe(429);
		} finally {
			setSystemTime();
		}
	});

	test('fails closed on origin, broken bindings and provider failure', async () => {
		const { env, mail } = inbox();
		expect(
			(await handleModelFit(request(BASIC, MODEL_EMAIL_PATH, 'https://example.org'), env))
				.status
		).toBe(403);
		expect((await handleModelFit(new Request(ORIGIN + MODEL_EMAIL_PATH), env)).status).toBe(
			405
		);
		expect((await handleModelFit(request(BASIC))).status).toBe(503);
		const unprotected = { ...env, MODEL_FIT_LIMITS: undefined };
		expect((await handleModelFit(request(BASIC), unprotected)).status).toBe(503);
		expect(mail).toHaveLength(0);
		env.MODEL_FIT_EMAIL = { send: () => Promise.resolve({ messageId: '' }) };
		expect((await handleModelFit(request(BASIC), env)).status).toBe(503);
		env.MODEL_FIT_EMAIL = { send: () => Promise.reject(new Error('undelivered')) };
		expect((await handleModelFit(request(BASIC), env)).status).toBe(503);
	});
	test('does not send checkpoint-only data to a calculator expecting parameter counts', async () => {
		const { env } = inbox();
		const response = await handleModelFit(
			request({ model: NEMO }, MODEL_LOOKUP_PATH),
			env,
			nativeHub(PARAMS, SHARDS)
		);
		expect(response.status).toBe(422);
		expect(await response.json()).toEqual({ error: expect.stringContaining('Refresh') });

		const standard = await handleModelFit(
			request({ model: CUSTOM }, MODEL_LOOKUP_PATH),
			env,
			hub
		);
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
		const { env } = inbox();
		const lookup: HubFetch = (url) =>
			Promise.resolve(
				Response.json(
					url.includes('/raw/')
						? { ...GLM_CONFIG, quantization_config: { quant_method: method } }
						: { id: model, sha: SHA, safetensors: { totalFileSize: 756_277_445_507 } }
				)
			);
		const response = await handleModelFit(
			request({ model, supportsCheckpoints: true, supportsMla: true }, MODEL_LOOKUP_PATH),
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
			request({ model: GLM, supportsCheckpoints: true }, MODEL_LOOKUP_PATH),
			inbox().env,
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
			const { env, mail } = inbox();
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
				request({ model: CUSTOM, supportsCheckpoints: true }, MODEL_LOOKUP_PATH),
				env,
				lookup
			);
			expect(await response.json()).toMatchObject({
				model: { checkpoint: { bytes: 2_666_027_672, precision } },
			});
			const forged = request({ ...BASIC, model: CUSTOM, revision: SHA });
			expect((await handleModelFit(forged, env, lookup)).status).toBe(400);
			expect(mail).toHaveLength(0);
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
			request({ model: NEMO, supportsCheckpoints: true }, MODEL_LOOKUP_PATH),
			inbox().env,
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
			request({ model: NEMO }, MODEL_LOOKUP_PATH),
			inbox().env,
			nativeHub(PARAMS, siblings)
		);
		expect(response.status).toBe(422);
		expect(await response.json()).toMatchObject({
			error: expect.stringContaining('complete set of safetensors'),
		});
	});

	test.each([
		{ bad: { num_key_value_heads: 7 }, reason: 'attention cache' },
		{
			bad: { architectures: ['OtherForCausalLM'] },
			reason: 'calculator can’t estimate this architecture',
		},
		{ bad: { kv_lora_rank: 512 }, reason: 'attention cache' },
		{ bad: { ...GLM_CONFIG, kv_lora_rank: 0 }, reason: 'attention cache' },
		{ bad: { ...GLM_CONFIG, qk_rope_head_dim: null }, reason: 'attention cache' },
		{ bad: { ...GLM_CONFIG, index_head_dim: 64 }, reason: 'attention cache' },
		{ bad: { ...GLM_CONFIG, indexer_types: ['full'] }, reason: 'attention cache' },
		{
			bad: { ...GLM_CONFIG, indexer_types: new Array(78).fill('shared') },
			reason: 'attention cache',
		},
		{ bad: { vision_config: {} }, reason: 'vision' },
		{ bad: { hidden_size: -2 }, reason: 'dimensions' },
		{ bad: { max_position_embeddings: null }, reason: 'context length' },
		{ bad: { hybrid_layer_pattern: 'M*' }, reason: 'attention cache' },
	])('explains unsupported Hugging Face configurations %#', async ({ bad, reason }) => {
		const lookup: HubFetch = (url) =>
			Promise.resolve(Response.json(url.includes('/raw/') ? { ...CONFIG, ...bad } : META));
		const response = await handleModelFit(
			request({ model: CUSTOM }, MODEL_LOOKUP_PATH),
			inbox().env,
			lookup
		);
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
				request({ model: CUSTOM }, MODEL_LOOKUP_PATH),
				inbox().env,
				lookup
			);
			expect(response.status).toBe(422);
			const text = await response.text();
			expect(text).toContain(reason);
			expect(text).not.toContain('private details');
		}
	);
	test.each([SHA, undefined])(
		'rejects a stale or missing preset revision: %s',
		async (revision) => {
			const { env, mail } = inbox();
			const response = await handleModelFit(request({ ...BASIC, revision }), env, hub);
			expect(response.status).toBe(409);
			expect(mail).toHaveLength(0);
		}
	);
});

function page(hubFetch: HubFetch = hub) {
	const site = new Window({ url: `${ORIGIN}/will-it-fit` });
	const doc = site.document as unknown as Document;
	const { env, mail } = inbox();
	const events: unknown[] = [];
	const calls: string[] = [];
	Object.assign(site, {
		dataLayer: events,
		fetch: (url: string, init: RequestInit) => {
			calls.push(url);
			return handleModelFit(
				request(JSON.parse(String(init.body)), new URL(url).pathname),
				env,
				hubFetch
			);
		},
	});
	doc.body.innerHTML = renderToStaticMarkup(createElement(ModelFit, { standalone: true }));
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
		field(id).value = value;
		field(id).dispatchEvent(new site.Event(event, { bubbles: true }) as unknown as Event);
	};
	const submit = (id: string) =>
		field(id).dispatchEvent(new site.Event('submit', { cancelable: true }) as unknown as Event);
	const settled = (id: 'email' | 'lookup') =>
		new Promise<void>((resolve) => {
			const node = site.document.querySelector(`#fit-${id}-status`);
			if (!node) {
				throw new Error(`missing ${id} status`);
			}
			const observer = new site.MutationObserver(() => {
				if (!node.textContent?.endsWith('…')) {
					observer.disconnect();
					resolve();
				}
			});
			observer.observe(node, { childList: true });
		});
	return { field, mail, events, env, calls, site, change, submit, settled };
}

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
			await settled('lookup');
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
		...Object.keys(vllm).map((id) => `${VLLM_ORIGIN}/${id}?hardware=mi300x`),
		...Object.keys(sglang.recipes).map((id) => `${SGLANG_ROOT}${id}`),
	])('provisions the menu recipe %s', async (url) => {
		const { site, field, change, settled } = page();
		try {
			change('model', url, 'change');
			await settled('lookup');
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
				const port = url.startsWith(VLLM_ORIGIN) ? 8000 : 30_000;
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
	const response = await handleModelFit(request({ recipe }, MODEL_LOOKUP_PATH), inbox().env, hub);
	expect(response.status).toBe(200);
	const result = (await response.json()) as { recipe: ServingRecipe };
	return result.recipe;
}

describe('MI300X SGLang recipes', () => {
	test.each(['', '?q=mi300x', '#text'])(
		'guides directory links to a model page without a lookup: %s',
		async (suffix) => {
			const { site, field, change, submit, calls } = page();
			try {
				field('paste').click();
				change('repo', `https://docs.sglang.io/cookbook/browse/by-modality${suffix}`);
				submit('lookup');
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
			submit('lookup');
			await settled('lookup');
			expect(field('title').textContent).toContain('SGLang recipe: 4 × MI300X');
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
			await settled('lookup');
			expect(field('recipe-note').hidden).toBe(true);
			expect(field('title').textContent).toContain('vLLM recipe');
			expect(field('serve-copy').dataset.copyCommandText).not.toContain('sglang');
		} finally {
			await site.happyDOM.close();
		}
	});

	for (const [link, checkpoint, gpus, flag] of [
		['GLM/GLM-5.3-Flash', 'zai-org/GLM-5.3-Flash', 4, '--ep-size 4'],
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
			expect(recipe.checkCommand).toContain('http://127.0.0.1:30000/v1/models');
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
		`${COOKBOOK}GLM/GLM-5.2#hw=mi300x&quant=fp4`,
		`${COOKBOOK}GLM/GLM-5.3-Flash#hw=b300&quant=fp4`,
		`${COOKBOOK}Qwen/Qwen3-Coder#modelSize=30b%3Brm`,
		`${COOKBOOK}Qwen/Qwen3-Coder?hardware=b300#hardware=mi300x`,
		`${COOKBOOK}Other/Unknown`,
		'https://docs.sglang.io.example.org/cookbook/autoregressive/GLM/GLM-5.3',
	]) {
		test(`rejects unsupported settings or untrusted sources: ${recipe}`, async () => {
			const response = await handleModelFit(
				request({ recipe }, MODEL_LOOKUP_PATH),
				inbox().env,
				hub
			);
			expect(response.status).toBe(422);
		});
	}
});

describe('MI300X vLLM recipes', () => {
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
			submit('lookup');
			await settled('lookup');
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
			expect(field('verify').textContent).toContain('127.0.0.1:8000/v1/models');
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
			submit('lookup');
			await settled('lookup');
			expect(urls).toEqual([
				'https://recipes.vllm.ai/zai-org/GLM-5.2.json?variant=default&features=none&hardware=mi300x',
			]);
			expect(field('name').textContent).toBe('zai-org/GLM-5.2-FP8');
			expect(field('rate').textContent).toBe('$11.96/hr');
			expect(field('trust').hidden).toBe(false);
			expect(field('serve').textContent).toContain('-e VLLM_ROCM_USE_AITER=1');
			expect(field('serve').textContent).toContain('127.0.0.1:8100:8100');
			expect(field('verify').textContent).toContain('127.0.0.1:8100/v1/models');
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
			submit('lookup');
			await settled('lookup');
			expect(field('router-setup').hidden).toBe(false);
			expect(field('cloud-init').hidden).toBe(true);
			expect(field('serve').textContent).toContain('127.0.0.1:8100:8100');
			const router = field('router-copy').dataset.copyCommandText;
			expect(router).toContain('--host 127.0.0.1 --port 8000');
			expect(router).toContain('--intra-node-data-parallel-size 8');
			expect(router).toContain('--worker-urls http://127.0.0.1:8100');
			expect(field('verify').textContent).toContain('127.0.0.1:8000/v1/models');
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
			submit('lookup');
			await settled('lookup');
			expect(field('rate').textContent).toBe('');
			expect(field('terms').textContent).toContain('2 machines');
			expect(field('serve').textContent).toContain('--node-rank 0');
			change('node', '1', 'change');
			expect(field('serve-copy').dataset.copyCommandText).toContain('--node-rank 1');
			expect(field('serve-copy').dataset.copyCommandText).toContain('--headless');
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
		const response = await handleModelFit(
			request({ recipe }, MODEL_LOOKUP_PATH),
			inbox().env,
			(url) => {
				urls.push(url);
				return Promise.resolve(Response.json(RECIPE));
			}
		);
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
				request({ recipe: RECIPE_URL }, MODEL_LOOKUP_PATH),
				inbox().env,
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
			expect(recipe.checkCommand).toContain(`127.0.0.1:${port}/v1/models`);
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
			request({ recipe: RECIPE_URL }, MODEL_LOOKUP_PATH),
			inbox().env,
			() => Promise.resolve(Response.json({ ...RECIPE, ...fields }))
		);
		expect(response.status).toBe(422);
		expect(await response.json()).not.toHaveProperty('recipe');
	});

	test('never follows redirects away from the recipe endpoint', async () => {
		const urls: string[] = [];
		const response = await handleModelFit(
			request({ recipe: RECIPE_URL }, MODEL_LOOKUP_PATH),
			inbox().env,
			(url, options) => {
				urls.push(url);
				expect(options.redirect).toBe('manual');
				return Promise.resolve(Response.redirect('https://example.org/another-recipe'));
			}
		);
		expect(response.status).toBe(503);
		expect(urls).toEqual([`https://recipes.vllm.ai/${INKLING}.json?hardware=mi300x`]);
	});

	test('keeps Omni commands local without inventing a GPU count', async () => {
		const model = 'Qwen/Qwen-Image';
		const response = await handleModelFit(
			request({ recipe: `https://recipes.vllm.ai/${model}` }, MODEL_LOOKUP_PATH),
			inbox().env,
			() =>
				Promise.resolve(
					Response.json({
						hf_id: model,
						hardware: 'mi300x',
						selection: { hardware: 'mi300x', task: 't2i' },
						task: 't2i',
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
	test('offers the pinned SGLang command and SPX requirements for GLM-5.2 PTPC on screen only', async () => {
		const { site, field, change, submit, settled } = page(glmHub);
		try {
			const url = `https://huggingface.co/${GLM}`;
			change('context', '8192');
			change('sequences', '4');
			field('paste').click();
			change('repo', url);
			submit('lookup');
			await settled('lookup');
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
			expect(field('launch-note').querySelector('code')?.textContent).toBe(
				'rocm-smi --showcomputepartition'
			);
			expect(field('email-form').hidden).toBe(true);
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
			request(
				{ model: GLM, supportsCheckpoints: true, supportsMla: true },
				MODEL_LOOKUP_PATH
			),
			inbox().env,
			glmHub
		);
		const { model } = (await response.json()) as { model: FitModel };
		expect(estimateFit(model, { ...DEFAULT_FIT_SETTINGS, ...settings }).command).toBe('');
	});

	test('switches commands, checks and email together for a preset', async () => {
		const { site, field, change, submit, settled, mail } = page();
		try {
			field('sglang').click();
			field('fp8').click();
			change('sequences', '6');
			const command = field('command').textContent ?? '';
			const check = field('check').textContent ?? '';
			expect(command).toContain(`--revision ${BASIC.revision}`);
			expect(command).toContain('--max-running-requests 6');
			expect(command).toContain('--quantization fp8');
			expect(check).toContain('127.0.0.1:30000/v1/models');
			expect(field('check-copy').dataset.copyCommandText).toBe(check);
			expect(field('email-label').textContent).toContain('SGLang');
			change('email', EMAIL);
			submit('email-form');
			await settled('email');
			expect(mail[0].text).toContain(command);
			expect(mail[0].text).toContain(check);
			expect(mail[0].text).not.toContain('vLLM');
			const doc = new site.DOMParser().parseFromString(mail[0].html, 'text/html');
			expect(
				Array.from(doc.querySelectorAll('pre code'), (code) => code.textContent)
			).toEqual([command, check]);
			expect(mail[0].html).toContain(CLOUD_INIT_PATH);
			field('vllm').click();
			expect(field('email-status').textContent).toBe('');
			expect(field('command-copy').dataset.copyCommandText).toContain('fp8_per_tensor');
			expect(field('check-copy').dataset.copyCommandText).toContain('127.0.0.1:8000/');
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
			submit('lookup');
			await settled('lookup');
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
			submit('lookup');
			await settled('lookup');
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

	test('associates the specific lookup failure with the field until it changes', async () => {
		const { site, field, change, submit, settled } = page(nativeHub(PARAMS, []));
		try {
			field('paste').click();
			change('repo', NEMO);
			submit('lookup');
			await settled('lookup');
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
			expect(field('demo').getAttribute('href')).toBe('/recipes/deepseek-r1');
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
			expect(field('title').textContent).toBe('Fits on 4 × MI300X');
			expect(field('bar-remaining').hidden).toBe(false);
			expect(field('demo').getAttribute('href')).toBe('/recipes/qwen3');
			expect(field('demo-name').textContent).toContain('Qwen3 8B');
			expect(field('launch').hidden).toBe(false);
			expect(field('command').textContent).toContain('vllm serve Qwen/Qwen3-8B');
		} finally {
			await site.happyDOM.close();
		}
	});
	test('blocks email for a custom URL and sends only the next selected preset once', async () => {
		const { site, field, mail, events, calls, submit, change, settled } = page();
		try {
			field('paste').click();
			expect(field('result').hidden).toBe(true);
			change('repo', 'https://example.com/other/model');
			submit('lookup');
			expect(field('repo').getAttribute('aria-invalid')).toBe('true');
			expect(calls).toHaveLength(0);
			change('repo', `https://huggingface.co/${CUSTOM}`);
			submit('lookup');
			await settled('lookup');
			expect(field('repo').getAttribute('aria-invalid')).toBe('false');
			expect(field('demo-name').textContent).toBe('Explore private inference demos');
			expect(field('name').textContent).toBe(CUSTOM);
			expect(field('command').textContent).toContain(`--revision ${SHA}`);
			expect(field('email-form').hidden).toBe(true);
			expect(field('cloud-init').hidden).toBe(true);
			change('email', EMAIL);
			submit('email-form');
			expect(calls).toEqual([`${ORIGIN}${MODEL_LOOKUP_PATH}`]);
			change('model', BASIC.model, 'change');
			expect(field('email-form').hidden).toBe(false);
			submit('email-form');
			submit('email-form');
			await settled('email');
			expect(calls).toEqual([
				`${ORIGIN}${MODEL_LOOKUP_PATH}`,
				`${ORIGIN}${MODEL_EMAIL_PATH}`,
			]);
			expect(mail).toHaveLength(1);
			expect(mail[0].text).toContain(field('command').textContent ?? 'missing');
			expect(mail[0].text).toContain(BASIC.model);
			expect(JSON.stringify(mail)).not.toContain(CUSTOM);
			expect(field('email-status').textContent).toContain('Setup sent');
			expect(events).toHaveLength(1);
			expect(JSON.stringify(events)).toContain('model_fit_email_sent');
			expect(JSON.stringify(events)).not.toContain(EMAIL);
			expect(JSON.stringify(events)).not.toContain(CUSTOM);
			field('paste').click();
			change('repo', 'another/model');
			expect(field('result').hidden).toBe(true);
			expect(field('email-status').textContent).toBe('');
		} finally {
			await site.happyDOM.close();
		}
	});
	test('retains input and allows retry after delivery failure', async () => {
		const { site, field, events, env, change, submit, settled } = page();
		try {
			env.MODEL_FIT_EMAIL = undefined;
			change('email', EMAIL);
			submit('email-form');
			await settled('email');
			expect(field('email').value).toBe(EMAIL);
			expect(field('email-status').textContent).toContain('Try again');
			expect(events).toHaveLength(0);
		} finally {
			await site.happyDOM.close();
		}
	});
});
