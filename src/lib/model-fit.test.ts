import { describe, expect, test } from 'bun:test';
import { FIT_MODELS, repositoryId } from '@/lib/fit-models.ts';
import { contextOptions, estimateFit, estimateMemory, GB, parseSettings } from '@/lib/model-fit.ts';

const [model] = FIT_MODELS;
const defaults = { context: 8192, sequences: 4, precision: 'bf16', engine: 'vllm' } as const;

describe('MI300X inference estimates', () => {
	test.each([
		{ sequences: 1, gpus: 1, rate: '$2.99/hr' },
		{ sequences: 4, gpus: 2, rate: '$5.98/hr' },
		{ sequences: 32, gpus: 4, rate: '$11.96/hr' },
		{ sequences: 64, gpus: 8, rate: '$27.12/hr' },
	])(
		'selects the smallest compatible layout for $sequences full 32K requests',
		({ sequences, gpus, rate }) => {
			const fit = estimateFit(model, { ...defaults, context: 32_768, sequences });
			expect(fit.gpus).toBe(gpus);
			expect(fit.rate).toBe(rate);
			expect(fit.terms).toContain(
				gpus === 8 ? '8-hour minimum ($216.96)' : 'Billed by the minute'
			);
			expect(fit.weights).toBeCloseTo(141.107_412_992);
			expect(fit.cache).toBeCloseTo(10.737_418_24 * sequences);
			expect(fit.remaining).toBeGreaterThanOrEqual(0);
			expect(fit.remaining + fit.reserve + fit.cache + fit.weights).toBeCloseTo(gpus * 192);
			expect(fit.command).toContain(`--tensor-parallel-size ${gpus}`);
			expect(fit.command).toContain('--max-model-len 32768');
			expect(fit.command).toContain(`--max-num-seqs ${sequences}`);
			expect(fit.command).toContain('--host 127.0.0.1');
			expect(fit.command).not.toContain('--quantization');
		}
	);
	test.each([
		{ precision: 'bf16', gpus: 2 },
		{ precision: 'fp8', gpus: 1 },
	] as const)('uses SGLang limits and the $precision layout', ({ precision, gpus }) => {
		const fit = estimateFit(model, {
			...defaults,
			context: 32_768,
			engine: 'sglang',
			precision,
		});
		expect(fit.gpus).toBe(gpus);
		expect(fit.reserve).toBeCloseTo(gpus * 192 * 0.15);
		expect(fit.command).toContain(`--tp-size ${gpus}`);
		expect(fit.command).toContain('--context-length 32768');
		expect(fit.command).toContain('--max-running-requests 4');
		expect(fit.command).toContain('--mem-fraction-static 0.85');
		expect(fit.command).toContain('--kv-cache-dtype bfloat16');
		expect(fit.command.includes('--quantization fp8')).toBe(precision === 'fp8');
		expect(fit.command).not.toContain('fp8_per_tensor');
		expect(fit.command).not.toContain('--trust-remote-code');
	});
	test('accounts for full-precision embeddings, including tied weights, and leaves KV at BF16', () => {
		const fp8 = { ...defaults, precision: 'fp8' } as const;
		const result = estimateFit(model, fp8);
		expect(result.weights).toBeCloseTo(
			(model.parameters + 2 * model.hidden * model.vocab) / 1e9
		);
		expect(estimateFit({ ...model, tied: true }, fp8).weights).toBeCloseTo(
			(model.parameters + model.hidden * model.vocab) / 1e9
		);
		expect(result.cache).toBe(estimateFit(model, defaults).cache);
		expect(result.command).toContain('--quantization fp8_per_tensor');
	});
	test.each(['vllm', 'sglang'] as const)(
		'preserves estimates without unsafe %s commands',
		(engine) => {
			const settings = { ...defaults, engine };
			const fit = estimateFit({ ...model, id: 'zai-org/GLM-5.3' }, settings);
			expect(fit.weights).toBe(estimateFit(model, settings).weights);
			expect(fit.remaining).toBeGreaterThan(0);
			expect(fit.command).toBe('');
			expect(fit.checkCommand).toBe('');
			expect(fit.terms).toContain('GPU memory fault');
			expect(
				estimateFit({ ...model, id: 'zai-org/GLM-5.3-Flash' }, settings).command
			).toContain('GLM-5.3-Flash');
		}
	);
	test('does not invent a price or command for an impossible fit', () => {
		const result = estimateFit(model, { ...defaults, context: 131_072, sequences: 128 });
		expect(result.command).toBe('');
		expect(result.rate).toBe('');
		expect(result.remaining).toBeLessThan(0);
	});
	test('replicates the compressed cache per GPU but counts published weights only once', () => {
		const layout = { ...model, mlaBytesPerTokenPerGpu: 64_000 };
		const fit = estimateMemory(layout, 210, defaults);
		expect(fit.gpus).toBe(2);
		expect(fit.cache).toBeCloseTo((64_000 * 8192 * 4 * 2) / GB);
		expect(fit.weights).toBe(210);
	});

	test.each([
		{ context: 512, retained: 512, sequences: 1 },
		{ context: 1024, retained: 1024, sequences: 2 },
		{ context: 8192, retained: 1024, sequences: 4 },
	])('caps only the sliding layers at $context tokens', ({ context, retained, sequences }) => {
		const layout = {
			...model,
			heads: 16,
			layers: 5,
			kvHeads: 2,
			headDim: 512,
			window: { layers: 25, kvHeads: 8, headDim: 256, tokens: 1024 },
		};
		const fit = estimateMemory(layout, 400, { ...defaults, context, sequences });
		expect(fit.gpus).toBe(4);
		// Only the full-attention heads replicate at TP4.
		const full = 5 * 4 * 512 * context;
		const sliding = 25 * 8 * 256 * retained;
		expect(fit.cache).toBe(((full + sliding) * 4 * sequences) / GB);
	});

	test('rejects TP layouts incompatible with local heads even if global heads divide', () => {
		const layout = {
			...model,
			heads: 24,
			kvHeads: 8,
			window: { layers: 12, kvHeads: 6, headDim: 128, tokens: 512 },
		};
		const fit = estimateMemory(layout, 400, defaults);
		expect(fit.gpus).toBe(2);
		expect(fit.remaining).toBeLessThan(0);
	});

	test('scales recurrent state per request, not per token, and respects its sharding limit', () => {
		const layout = {
			...model,
			layers: 16,
			kvHeads: 4,
			headDim: 128,
			linear: { stateBytesPerRequest: 50_000_000, stateHeads: 6 },
		};
		const small = estimateMemory(layout, 210, defaults);
		const large = estimateMemory(layout, 210, { ...defaults, context: 16_384 });
		expect(2 * small.cache - large.cache).toBeCloseTo(0.2);
		expect(small.cache).toBeCloseTo((16 * 4 * 128 * 4 * 8192 * 4) / GB + 0.2);
		const overflow = estimateMemory(layout, 400, defaults);
		expect(overflow.gpus).toBe(2);
		expect(overflow.remaining).toBeLessThan(0);
	});

	test('respects head sharding and KV replication', () => {
		const multi = { ...model, parameters: 200_000_000_000, kvHeads: 1 };
		expect(estimateFit(multi, defaults).gpus).toBe(4);
		expect(estimateFit(multi, defaults).cache).toBeCloseTo(
			estimateFit(model, defaults).cache / 2
		);
		expect(estimateFit({ ...multi, heads: 33 }, defaults).command).toBe('');
	});
	test.each(FIT_MODELS)('caps context at the model maximum for $id', (item) => {
		const choices = contextOptions(item);
		expect(choices.at(-1)).toBe(item.maxContext);
		expect(new Set(choices).size).toBe(choices.length);
		expect(repositoryId(`https://huggingface.co/${item.id}/`)).toBe(item.id);
		expect(parseSettings(item, defaults)).toEqual(defaults);
	});
	test.each([
		{ context: 524_288 },
		{ context: -1 },
		{ sequences: 0 },
		{ sequences: 1.5 },
		{ sequences: 129 },
		{ precision: 'int4' },
		{ engine: 'unknown' },
	])('rejects invalid settings %#', (bad) => {
		expect(parseSettings(model, { ...defaults, ...bad })).toBeNull();
	});
	test.each([
		'https://huggingface.co.example.com/Qwen/Model',
		'https://huggingface.co@evil.invalid/a/b',
		'a/../b',
		'a/b?x=1',
		'a/b;echo',
		'-a/b',
		'a/b\n--help',
		'a/b$(id)',
		'a/b#rev',
		'a/%252e',
		'a/b.git',
		'a/b/c',
	])('rejects ambiguous model identifier %s', (bad) => {
		expect(repositoryId(bad)).toBeUndefined();
	});
});
