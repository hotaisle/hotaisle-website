import { describe, expect, test } from 'bun:test';
import { extraRecipeLayout } from '@/lib/recipe-cache.ts';

const FULL = 'full_attention';
const SWA = 'sliding_attention';
const mixed = {
	num_attention_heads: 32,
	num_key_value_heads: 4,
	head_dim: 128,
	num_hidden_layers: 4,
	max_position_embeddings: 131_072,
	layer_types: [SWA, SWA, SWA, FULL],
	sliding_window: 1024,
};
const gemma = {
	...mixed,
	model_type: 'gemma4_text',
	attention_k_eq_v: true,
	global_head_dim: 512,
	num_global_key_value_heads: 2,
	num_attention_heads: 16,
	num_key_value_heads: 8,
	head_dim: 256,
	use_bidirectional_attention: 'vision',
};
const laguna = {
	...mixed,
	architectures: ['LagunaForCausalLM'],
	model_type: 'laguna',
	num_attention_heads: 48,
	num_key_value_heads: 8,
	layer_types: [FULL, SWA, SWA, SWA],
	sliding_window: 512,
};

describe('mixed full and sliding attention recipe layouts', () => {
	test.each([
		{
			architectures: ['Gemma3ForConditionalGeneration'],
			text_config: {
				...mixed,
				model_type: 'gemma3_text',
				layer_types: [SWA, FULL, SWA, SWA],
			},
		},
		{
			...mixed,
			architectures: ['MellumForCausalLM'],
			model_type: 'mellum',
			use_sliding_window: true,
			max_window_layers: 0,
		},
	])('uses the explicit schedule with equal-width cache groups %#', (config) => {
		expect(extraRecipeLayout(config)).toEqual({
			heads: 32,
			kvHeads: 4,
			headDim: 128,
			layers: 1,
			maxContext: 131_072,
			window: { layers: 3, kvHeads: 4, headDim: 128, tokens: 1024 },
		});
	});

	test.each([
		{ arch: 'Gemma4ForConditionalGeneration', model: 'gemma4_text', kvHeads: 2 },
		{ arch: 'Gemma4UnifiedForConditionalGeneration', model: 'gemma4_unified_text', kvHeads: 1 },
	])('uses global KV heads for tied Gemma 4 layers %#', ({ arch, model, kvHeads }) => {
		const layout = extraRecipeLayout({
			architectures: [arch],
			text_config: { ...gemma, model_type: model, num_global_key_value_heads: kvHeads },
		});
		expect(layout).toEqual({
			heads: 16,
			kvHeads,
			headDim: 512,
			layers: 1,
			maxContext: 131_072,
			window: { layers: 3, kvHeads: 8, headDim: 256, tokens: 1024 },
		});
	});

	test.each([null, 2])('untied Gemma 4 stores only the unshared prefix %#', (override) => {
		const layout = extraRecipeLayout({
			architectures: ['Gemma4ForConditionalGeneration'],
			text_config: {
				...gemma,
				attention_k_eq_v: false,
				num_global_key_value_heads: override,
				num_hidden_layers: 6,
				layer_types: [SWA, FULL, SWA, SWA, FULL, FULL],
				num_kv_shared_layers: 3,
			},
		});
		expect(layout).toEqual({
			heads: 16,
			kvHeads: 8,
			headDim: 512,
			layers: 1,
			maxContext: 131_072,
			window: { layers: 2, kvHeads: 8, headDim: 256, tokens: 1024 },
		});
	});

	test.each([
		{ perLayer: [48, 64, 64, 64], heads: 16 },
		{ perLayer: [48, 72, 72, 72], heads: 24 },
		{ perLayer: [48, 64, 64, 72], heads: 8 },
	])('Laguna constrains sharding by every Q count %#', ({ perLayer, heads }) => {
		expect(extraRecipeLayout({ ...laguna, num_attention_heads_per_layer: perLayer })).toEqual({
			heads,
			kvHeads: 8,
			headDim: 128,
			layers: 1,
			maxContext: 131_072,
			window: { layers: 3, kvHeads: 8, headDim: 128, tokens: 512 },
		});
	});

	test('Laguna-M uses a plain cache with no schedule and a zero window', () => {
		const layout = extraRecipeLayout({
			...laguna,
			num_attention_heads: 64,
			num_hidden_layers: 70,
			max_position_embeddings: 262_144,
			layer_types: undefined,
			sliding_window: 0,
		});
		expect(layout).toEqual({
			heads: 64,
			kvHeads: 8,
			headDim: 128,
			layers: 70,
			maxContext: 262_144,
		});
	});

	test.each([
		{ num_kv_shared_layers: -1 },
		{ num_kv_shared_layers: 1.5 },
		{ num_kv_shared_layers: 4 },
		{ num_kv_shared_layers: 1 },
		{ num_kv_shared_layers: 2, layer_types: [FULL, FULL, SWA, FULL] },
		{ num_kv_shared_layers: 2, layer_types: [SWA, FULL, 'unknown', FULL] },
		{ layer_types: [FULL, SWA, SWA, SWA] },
		{ global_head_dim: 0 },
		{ num_global_key_value_heads: 3 },
		{ num_global_key_value_heads: null },
		{ attention_k_eq_v: 'false' },
		{ use_bidirectional_attention: 'all' },
		{ per_layer_config: { 3: { head_dim: 256 } } },
	])('rejects invalid Gemma 4 sharing, schedules or global shapes %#', (overrides) => {
		expect(
			extraRecipeLayout({
				architectures: ['Gemma4ForConditionalGeneration'],
				text_config: { ...gemma, ...overrides },
			})
		).toBeUndefined();
	});

	test.each([
		{ layer_types: undefined },
		{ layer_types: [FULL, SWA] },
		{ layer_types: [SWA, SWA, SWA, SWA] },
		{ layer_types: [FULL, SWA, 'linear_attention', SWA] },
		{ sliding_window: 0 },
		{ use_sliding_window: false },
		{ sliding_window: -1 },
		{ sliding_window: 262_144 },
		{ num_attention_heads_per_layer: [48, 64] },
		{ num_attention_heads_per_layer: [48, 64, 64, 0] },
		{ num_attention_heads_per_layer: [48, 64, 60, 64] },
		{ num_kv_shared_layers: 1 },
	])('rejects ambiguous Laguna windows or invalid Q groups %#', (overrides) => {
		expect(extraRecipeLayout({ ...laguna, ...overrides })).toBeUndefined();
	});
});
