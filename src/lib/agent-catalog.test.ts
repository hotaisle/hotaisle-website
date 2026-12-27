import { describe, expect, test } from 'bun:test';
import { estimateModel, getRecipe, searchModels } from '@/lib/agent-catalog.ts';
import { MODEL_PAGES } from '@/lib/fit-catalog.ts';
import { CLOUD_INIT_PATH, FIT_ORIGIN } from '@/lib/fit-cloud-init.ts';
import { RECIPES, recipeURL } from '@/lib/inference-recipes.ts';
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
			url: 'https://hotaisle.xyz/will-it-fit/glm-5-2-fp8',
			recipeEngines: expect.arrayContaining(['sglang', 'vllm']),
		});
	});

	test('keeps the DeepSeek cookbook default and offers AITER as a separate recipe', () => {
		const calculatorUrl = `${FIT_ORIGIN}/will-it-fit?model=sglang-deepseek-r1-0528`;
		const standard = { engine: 'sglang', tested: false, calculatorUrl };
		const optimized = {
			engine: 'sglang',
			variant: 'AITER',
			tested: true,
			testedVersion: '17c0bb6bf (patched)',
			launchVersion: '17c0bb6bf (patched)',
			calculatorUrl: `${calculatorUrl}-aiter`,
		};
		const { models } = searchModels('DeepSeek AITER', 0);
		expect(models).toMatchObject([
			{ checkpoint: DEEPSEEK_MODEL, recipes: [standard, optimized] },
		]);
		expect(models[0].recipeEngines).toEqual(['sglang']);
		const result = getRecipe(DEEPSEEK_MODEL, 'sglang');
		expect(result).toMatchObject({
			...standard,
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
			calculatorUrl: `${FIT_ORIGIN}/will-it-fit?model=vllm-qwen3-30b-a3b`,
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
			expect(models).toMatchObject([
				{
					checkpoint,
					recipes: [
						{ engine: 'vllm', tested: true, calculatorUrl: result.calculatorUrl },
					],
				},
			]);
		}
	);

	test('distinguishes a demo and estimate from a similarly named FP8 checkpoint', () => {
		const { models } = searchModels('qwen3 coder 30b', 0);
		expect(models).toMatchObject([
			{ checkpoint: CODER, canEstimate: true, recipeEngines: ['sglang', 'demo'] },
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
			`${FIT_ORIGIN}/will-it-fit?model=${engine}-glm-5-2-fp8`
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
			cloudInitUrl: recipeURL(demo),
			minutes: demo.minutes,
			gpus: 1,
		});
		expect(JSON.stringify(result)).not.toContain('sudo');
	});
});
