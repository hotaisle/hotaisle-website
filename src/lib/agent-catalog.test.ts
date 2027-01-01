import { describe, expect, test } from 'bun:test';
import { estimateModel, getRecipe, searchModels } from '@/lib/agent-catalog.ts';
import { MODEL_PAGES } from '@/lib/fit-catalog.ts';
import { CLOUD_INIT_PATH, FIT_ORIGIN } from '@/lib/fit-cloud-init.ts';
import { RECIPES } from '@/lib/inference-recipes.ts';
import {
	DEEPSEEK_MODEL,
	DEEPSEEK_TEMPLATE,
	HY41_MODEL,
	QWEN3_MODEL,
	QWEN3_TEMPLATE,
	WORLDFLOW_MODEL,
} from '@/lib/serving-recipes.ts';
import { handleFitCloudInit } from '@/worker/fit-cloud-init.ts';

const DISTILL = 'deepseek-ai/DeepSeek-R1-Distill-Llama-70B';
const GATED = 'meta-llama/Llama-3.3-70B-Instruct';
const CODER = 'Qwen/Qwen3-Coder-30B-A3B-Instruct';

async function bootYaml(value: unknown) {
	if (typeof value !== 'string') {
		throw new Error('Expected a cloud-init URL');
	}
	const url = new URL(value);
	expect(url.origin).toBe(FIT_ORIGIN);
	expect(url.pathname).toBe(CLOUD_INIT_PATH);
	const response = handleFitCloudInit(new Request(url), url.searchParams);
	expect(response.status).toBe(200);
	return await response.text();
}

describe('Agent model catalog', () => {
	test('requires a complete file selection for a shared OpenUncensored GGUF repository', () => {
		const repo = 'OpenUncensored/Qwen4-35B-A3B-Uncensored-GGUF';
		expect(getRecipe(repo, 'llama.cpp')).toHaveProperty('error');
		const { models } = searchModels(`${repo} Q8_0`, 0);
		expect(models).toMatchObject([
			{ checkpoint: `${repo}-Q8_0`, recipeEngines: ['llama.cpp'] },
		]);
		expect(getRecipe(`${repo}-Q8_0`, 'llama.cpp')).toMatchObject({
			servedModelName: repo,
			gpus: 1,
			manualOnly: true,
			cloudInitUrl: null,
			automaticStart: false,
		});
	});

	test.each([
		['int4', 'Q4_K_S', 1],
		['int8', 'Q8_0', 2],
	] as const)('offers only the measured manual engine for Step %s', (variant, quant, gpus) => {
		const slug = `step-3-5-flash-${variant}`;
		const repository = `stepfun-ai/Step-3.5-Flash-GGUF-${quant}`;
		for (const query of [`Step GGUF ${quant}`, repository]) {
			expect(searchModels(query, 0).models).toMatchObject([
				{ slug, recipeEngines: ['llama.cpp'] },
			]);
		}
		for (const model of [slug, repository]) {
			expect(getRecipe(model, 'llama.cpp')).toMatchObject({
				gpus,
				servedModelName: repository,
				tested: true,
				manualOnly: true,
				cloudInitUrl: null,
				automaticStart: false,
				setup: null,
			});
		}
		expect(getRecipe(slug, 'vllm')).toHaveProperty('error');
	});

	test('distinguishes the four-GPU MiniMax fit from the faster eight-GPU launch', () => {
		expect(getRecipe('MiniMaxAI/MiniMax-M3-MXFP8', 'vllm')).toMatchObject({
			gpus: 4,
			warnings: expect.arrayContaining([
				expect.stringContaining('remove VLLM_MXFP8_EMULATION_DEQUANT_AT_LOAD=0'),
			]),
		});
	});

	test.each([
		['XiaomiMiMo/MiMo-V2.6-Flash-MOPD', '6,496-token'],
		['XiaomiMiMo/MiMo-V2.6-Flash-RL', '3,232-token'],
	])('shows the context vLLM selected for the one-GPU %s variant', (model, context) => {
		expect(getRecipe(model, 'vllm')).toMatchObject({
			gpus: 1,
			warnings: expect.arrayContaining([expect.stringContaining(context)]),
		});
	});

	test('distinguishes the Ultra API model from the checkpoint to download', () => {
		const checkpoint = 'nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16';
		const servedModelName = 'nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B';
		expect(getRecipe(checkpoint, 'vllm')).toMatchObject({
			checkpoint,
			servedModelName,
			tested: true,
			gpus: 8,
			automaticStart: false,
			cloudInitUrl: null,
			warnings: expect.arrayContaining([
				expect.stringContaining(`${servedModelName} as the model ID`),
			]),
		});
	});

	test.each([
		['zai-org/GLM-5-FP8', 'vllm'],
		['zai-org/GLM-5.1-FP8', 'vllm'],
		['glm-5-1-fp8', 'sglang'],
		['zai-org/GLM-5.3', 'vllm'],
		['glm-5-3', 'sglang'],
	] as const)('does not offer setup or a tested badge for %s on %s', (model, engine) => {
		expect(getRecipe(model, engine)).toEqual({
			error: expect.stringContaining('GPU memory fault'),
		});
	});

	test('keeps a blocked model searchable without advertising a launch engine', () => {
		const page = searchModels('glm 5.3', 0).models.find((model) => model.slug === 'glm-5-3');
		expect(page?.recipeEngines).toEqual([]);
	});

	test('paginates through every checkpoint once without losing engine variants', () => {
		const checkpoints: string[] = [];
		let offset: number | null = 0;
		while (offset !== null) {
			const result = searchModels('', offset);
			checkpoints.push(...result.models.map((model) => model.checkpoint));
			if (result.nextOffset !== null) {
				expect(result.nextOffset).toBeGreaterThan(offset);
				expect(result.nextOffset).toBeLessThan(result.total);
			}
			offset = result.nextOffset;
		}
		expect(checkpoints).toEqual(MODEL_PAGES.map((page) => page.checkpoint));
		expect(searchModels('GLM 5.2 fp8', 0).models[0]).toMatchObject({
			url: 'https://recipes.hotaisle.app/models/glm-5-2-fp8',
			recipeEngines: expect.arrayContaining(['sglang', 'vllm']),
		});
	});

	test('keeps the DeepSeek cookbook default and offers AITER as a separate recipe', () => {
		const calculatorUrl = 'https://recipes.hotaisle.app/?model=sglang-deepseek-r1-0528';
		const standard = { engine: 'sglang', tested: true, testedVersion: '1.0.1', calculatorUrl };
		const optimized = {
			engine: 'sglang',
			variant: 'AITER',
			tested: true,
			testedVersion: '17c0bb6bf (patched)',
			launchVersion: '17c0bb6bf (patched)',
			calculatorUrl: `${calculatorUrl}-aiter`,
		};
		const vllm = {
			engine: 'vllm',
			tested: true,
			testedVersion: '0.36.0+rocm101',
			calculatorUrl:
				'https://recipes.hotaisle.app/?model=vllm-deepseek-ai-deepseek-r1-r1_0528',
		};
		const { models } = searchModels('DeepSeek AITER', 0);
		expect(models).toMatchObject([
			{
				checkpoint: DEEPSEEK_MODEL,
				recipes: [standard, optimized, { variant: 'InferenceX TP8', tested: true }, vllm],
			},
		]);
		expect(models[0].recipeEngines).toEqual(['sglang', 'vllm']);
		expect(getRecipe(DEEPSEEK_MODEL, 'vllm')).toMatchObject({ ...vllm, gpus: 4 });
		const result = getRecipe(DEEPSEEK_MODEL, 'sglang');
		expect(result).toMatchObject({
			...standard,
			gpus: 4,
			sourceUrl: expect.stringContaining('/cookbook/autoregressive/DeepSeek/DeepSeek-R1#'),
			alternatives: [
				{
					...optimized,
					sourceUrl: DEEPSEEK_TEMPLATE,
					gpus: 8,
					trustRemoteCode: true,
					warnings: expect.arrayContaining([expect.stringContaining('publisher code')]),
					setup: expect.stringContaining('SSH'),
				},
				{
					variant: 'InferenceX TP8',
					calculatorUrl: 'https://recipes.hotaisle.app/?model=inferencex-dsr1-tp8',
				},
			],
		});
		expect(JSON.stringify(result)).not.toContain('docker run');
	});

	test.each([
		['openai/gpt-oss-20b', 'vllm', '0.35.0'],
		['Qwen/Qwen2.5-VL-7B-Instruct', 'sglang', '0.5.22'],
	] as const)('distinguishes the measured and current builds of %s', (model, engine, version) => {
		const { models } = searchModels(`tested ${model} ${version}`, 0);
		const result = getRecipe(model, engine);
		const evidence = { engine, tested: true, testedVersion: version };
		expect(models).toMatchObject([{ checkpoint: model, recipes: [evidence] }]);
		expect(result).toMatchObject(evidence);
		expect(result.launchVersion).toBeString();
		expect(result.launchVersion).not.toBe(version);
		expect(result.warnings).toEqual(
			expect.arrayContaining([expect.stringContaining(String(result.launchVersion))])
		);
	});

	test('links the Qwen3 BF16 recipe to its own automatic boot configuration', async () => {
		const result = getRecipe(QWEN3_MODEL, 'vllm');
		expect(result).toMatchObject({
			calculatorUrl: 'https://recipes.hotaisle.app/?model=vllm-qwen3-30b-a3b',
			sourceUrl: QWEN3_TEMPLATE,
			tested: true,
			gpus: 1,
			automaticStart: true,
		});
		const yaml = await bootYaml(result.cloudInitUrl);
		expect(yaml).toContain(QWEN3_MODEL);
		expect(yaml).toContain('runcmd:');
	});

	test.each(['Qwen/Qwen4-35B-A3B', HY41_MODEL, QWEN3_MODEL])(
		'finds the exact tested vLLM configuration for %s',
		(checkpoint) => {
			const { models } = searchModels(`tested ${checkpoint}`, 0);
			const result = getRecipe(checkpoint, 'vllm');
			expect(result.tested).toBe(true);
			expect(models.find((model) => model.checkpoint === checkpoint)).toMatchObject({
				recipes: [{ engine: 'vllm', tested: true, calculatorUrl: result.calculatorUrl }],
			});
		}
	);

	test('distinguishes a demo and estimate from a similarly named FP8 checkpoint', () => {
		const { models } = searchModels('qwen3 coder 30b', 0);
		expect(models).toMatchObject([
			{ checkpoint: CODER, canEstimate: true, recipeEngines: ['sglang', 'vllm', 'demo'] },
			{ checkpoint: `${CODER}-FP8`, canEstimate: false, recipeEngines: ['sglang'] },
		]);
		expect(estimateModel(`${CODER}-FP8`, {})).toEqual({ error: expect.any(String) });
		expect(getRecipe(`${CODER}-FP8`, 'demo')).toEqual({ error: expect.any(String) });
		expect(getRecipe(`${CODER}-FP8`, 'vllm')).toEqual({ error: expect.any(String) });
	});

	test.each(['qwen3', 'https://huggingface.co/Qwen/Qwen3-8B', 'qwen3-8b?token=private'])(
		'rejects non-catalog IDs without reflecting %s',
		(id) => {
			for (const result of [estimateModel(id, {}), getRecipe(id, 'demo')]) {
				expect(result).toEqual({ error: expect.any(String) });
				expect(result.error).not.toContain(id);
			}
		}
	);

	test.each([{ context: 8193 }, { context: 65_536 }, { sequences: 129 }])(
		'rejects unsupported settings rather than silently rounding %#',
		(options) => {
			expect(estimateModel('qwen3-8b', options)).toEqual({ error: expect.any(String) });
		}
	);

	test('uses the chosen engine, precision and workload for sizing and reviewed YAML', async () => {
		const settings = { engine: 'sglang', precision: 'fp8', context: 32_768, sequences: 4 };
		const result = estimateModel(DISTILL, settings);
		if ('error' in result) {
			throw new Error(result.error);
		}
		expect(result).toMatchObject({ ...settings, fits: true, gpus: 1 });
		expect(result).not.toHaveProperty('tested');
		const yaml = await bootYaml(result.cloudInitUrl);
		expect(yaml).toContain(DISTILL);
		expect(yaml).toContain('--quantization fp8');
		expect(yaml).toContain('--context-length 32768');
		expect(yaml).toContain('--max-running-requests 4');
	});

	test('distinguishes bare metal from a shortfall and never suggests VM setup for either', () => {
		expect(estimateModel(DISTILL, { context: 32_768, sequences: 64 })).toMatchObject({
			fits: true,
			gpus: 8,
			cloudInitUrl: null,
		});
		const result = estimateModel(DISTILL, { context: 131_072, sequences: 128 });
		if ('error' in result) {
			throw new Error(result.error);
		}
		expect(result).toMatchObject({
			fits: false,
			gpus: null,
			largestCompatibleGpus: 8,
			cloudInitUrl: null,
			setup: null,
		});
		expect(result.memoryGB.remaining).toBeLessThan(0);
	});

	test.each([
		{ checkpoint: 'Qwen/Qwen3.8-27B-FP8', engine: 'vllm', automatic: true },
		{ checkpoint: 'tencent/Hy4.1-flash', engine: 'vllm', automatic: true },
		{ checkpoint: 'zai-org/GLM-5.3-Flash', engine: 'sglang', automatic: false },
		{ checkpoint: 'LiquidAI/LFM3-1.7B', engine: 'sglang', automatic: false },
		{ checkpoint: GATED, engine: 'sglang', automatic: false },
	] as const)('links the exact $checkpoint YAML and reports manual starts', async (item) => {
		const result = getRecipe(item.checkpoint, item.engine);
		const yaml = await bootYaml(result.cloudInitUrl);
		expect(yaml).toContain(item.checkpoint);
		expect(yaml.includes('runcmd:')).toBe(item.automatic);
		expect(result.automaticStart).toBe(item.automatic);
		if (!item.automatic) {
			expect(result.setup).toContain('SSH');
			expect(result.warnings).not.toEqual([]);
		}
	});

	test.each([
		['deepseek-ai/DeepSeek-OCR', 'OCR', 'vllm-deepseek-ocr'],
		['deepseek-ai/DeepSeek-OCR-2', 'OCR', 'vllm-deepseek-ai-deepseek-ocr-2-default'],
		['Qwen/Qwen3Guard-Gen-8B', 'Safety classification', 'vllm-qwen3guard-gen-8b'],
		[
			'Qwen/Qwen3-Embedding-0.6B',
			'Embeddings',
			'vllm-qwen-qwen3-embedding-0.6b-default_generic',
		],
	] as const)(
		'finds the manual %s guide without offering agent setup',
		(checkpoint, task, id) => {
			const info = {
				task,
				manualOnly: true,
				tested: true,
				calculatorUrl: `https://recipes.hotaisle.app/?model=${id}`,
			};
			const { models } = searchModels(`${checkpoint} ${task}`, 0);
			expect(models.find((model) => model.checkpoint === checkpoint)).toMatchObject({
				recipes: [info],
			});
			expect(getRecipe(checkpoint, 'vllm')).toMatchObject({
				...info,
				cloudInitUrl: null,
				automaticStart: false,
				setup: null,
			});
			const page = MODEL_PAGES.find((model) => model.checkpoint === checkpoint);
			expect(page?.recipes[0].recipe.commands[0]).toContain(checkpoint);
			expect(page?.recipes[0].recipe.example).toBeUndefined();
		}
	);

	test('keeps publisher-specific profiles reachable by slug and checkpoint', () => {
		const slug = 'qwen3-6-35b-a3b-fp8';
		const model = 'Qwen3.6-35B-A3B-FP8';
		expect(getRecipe(slug, 'vllm')).toMatchObject({
			checkpoint: `Qwen/${model}`,
			calculatorUrl: `https://recipes.hotaisle.app/?model=vllm-${slug}`,
		});
		const alternate = getRecipe(`redhatai-${slug}`, 'vllm');
		expect(alternate).toMatchObject({
			checkpoint: `RedHatAI/${model}`,
			calculatorUrl:
				'https://recipes.hotaisle.app/?model=vllm-qwen-qwen3.6-35b-a3b-redhat_fp8_plain',
		});
		expect(getRecipe(`RedHatAI/${model}`, 'vllm')).toEqual(alternate);
	});

	test('offers the offline renderer, not a chat estimate or server, for WorldFlow', async () => {
		const { models } = searchModels('tested video pytorch', 0);
		expect(models).toContainEqual(
			expect.objectContaining({
				checkpoint: WORLDFLOW_MODEL,
				canEstimate: false,
				recipeEngines: ['pytorch'],
			})
		);
		const result = getRecipe('worldflow', 'pytorch');
		expect(result).toMatchObject({ gpus: 1, tested: true, automaticStart: true });
		const yaml = await bootYaml(result.cloudInitUrl);
		expect(yaml).toContain(String(result.revision));
		expect(yaml).toContain('worldflow-setup.service');
		expect(yaml).toContain('--network none');
		expect(yaml).not.toContain('hotaisle-fit.service');
	});

	test.each(['vllm', 'sglang'] as const)('links to the selected %s recipe for GLM', (engine) => {
		expect(getRecipe('glm-5-2-fp8', engine).calculatorUrl).toBe(
			`https://recipes.hotaisle.app/?model=${engine}-glm-5-2-fp8`
		);
	});

	test('keeps nondefault cookbook weights on a manual path, even with a preset', () => {
		for (const model of [CODER, `${CODER}-FP8`]) {
			const result = getRecipe(model, 'sglang');
			expect(result).toMatchObject({ checkpoint: model, gpus: 1, cloudInitUrl: null });
			expect(result.sourceUrl).toContain('modelSize=30b');
			const quantization = model === CODER ? 'bf16' : 'fp8';
			expect(result.sourceUrl).toContain(`quantization=${quantization}`);
		}
	});

	test('distinguishes clusters from single machines without returning shell instructions', () => {
		const cluster = getRecipe('Qwen/Qwen3.8-2.4T-A95B-FP8', 'sglang');
		expect(cluster).toMatchObject({ machines: 2, gpus: 16, cloudInitUrl: null });
		const bare = getRecipe('glm-5-2-fp8', 'sglang');
		expect(bare).toMatchObject({ gpus: 8, cloudInitUrl: null });
		expect(JSON.stringify(bare.warnings)).toContain('SPX');
		expect(JSON.stringify(bare)).not.toContain('rocm-smi');
	});

	test.each(RECIPES)('returns the private $slug demo, not the standard server', (demo) => {
		const result = getRecipe(demo.model, 'demo');
		expect(result).not.toHaveProperty('tested');
		expect(result).toMatchObject({
			url: `https://recipes.hotaisle.app/private-inference/${demo.slug}`,
			cloudInitUrl: `https://recipes.hotaisle.app/private-inference/${demo.slug}.yaml`,
			minutes: demo.minutes,
			gpus: 1,
		});
		expect(JSON.stringify(result)).not.toContain('sudo');
	});
});
