import { describe, expect, test } from 'bun:test';
import { extraRecipeLayout } from '@/lib/recipe-cache.ts';

const nano = {
	architectures: ['NemotronHForCausalLM'],
	model_type: 'nemotron_h',
	hidden_size: 3136,
	num_attention_heads: 40,
	num_key_value_heads: 8,
	head_dim: 128,
	num_hidden_layers: 42,
	max_position_embeddings: 262_144,
	hybrid_override_pattern: 'M-M-M-MM-M-M*-M-M*-M-M-M*-M-M-MM*-MMM-M-M-',
	mamba_num_heads: 96,
	mamba_head_dim: 80,
	n_groups: 8,
	ssm_state_size: 128,
	conv_kernel: 4,
};
const ultra = {
	architectures: ['NemotronHForCausalLM'],
	model_type: 'nemotron_h',
	hidden_size: 8192,
	num_attention_heads: 64,
	num_key_value_heads: 2,
	head_dim: 128,
	max_position_embeddings: 262_144,
	// A shortened Ultra decoder: its block list, not num_hidden_layers, sets depth.
	layers_block_type: ['mamba', 'moe', 'mamba', 'attention', 'moe'],
	mtp_layers_block_type: ['attention', 'moe'],
	num_nextn_predict_layers: 1,
	mamba_num_heads: 256,
	mamba_head_dim: 64,
	mamba_ssm_cache_dtype: 'float32',
	n_groups: 8,
	ssm_state_size: 128,
	conv_kernel: 4,
};
const FULL = 'full_attention';
const CONV = 'conv';
const liquid = {
	architectures: ['Lfm2ForCausalLM'],
	model_type: 'lfm2',
	hidden_size: 1024,
	num_attention_heads: 16,
	num_key_value_heads: 8,
	num_hidden_layers: 16,
	max_position_embeddings: 128_000,
	conv_L_cache: 3,
	conv_dim: 1024,
	layer_types: [
		CONV,
		CONV,
		FULL,
		CONV,
		CONV,
		FULL,
		CONV,
		CONV,
		FULL,
		CONV,
		FULL,
		CONV,
		FULL,
		CONV,
		FULL,
		CONV,
	],
};

describe('recipe decoder state layouts', () => {
	test('counts 21 Mamba and four KV layers in Nemotron Nano 4B, excluding MLPs', () => {
		expect(extraRecipeLayout(nano)).toEqual({
			heads: 40,
			kvHeads: 8,
			headDim: 128,
			layers: 4,
			maxContext: 262_144,
			linear: { stateHeads: 8, stateBytesPerRequest: 83_801_088 },
		});
	});

	test.each([
		ultra,
		{
			...ultra,
			layers_block_type: ['linear_attention', 'mlp', 'linear_attention', FULL, 'moe'],
		},
		{
			...ultra,
			layers_block_type: undefined,
			num_hidden_layers: 5,
			hybrid_override_pattern: 'MEM*E',
			mtp_layers_block_type: undefined,
			mtp_hybrid_override_pattern: '*E',
		},
	])('excludes MoE and draft layers in either Nemotron schedule %#', (config) => {
		expect(extraRecipeLayout(config)).toEqual({
			heads: 64,
			kvHeads: 2,
			headDim: 128,
			layers: 1,
			maxContext: 262_144,
			linear: { stateHeads: 8, stateBytesPerRequest: 16_998_400 },
		});
	});

	test.each([
		liquid,
		{
			architectures: ['Lfm2VlForConditionalGeneration'],
			model_type: 'lfm2_vl',
			text_config: liquid,
			vision_config: { hidden_size: 768 },
		},
	])('counts six KV layers and ten short convolution histories in LFM2 %#', (config) => {
		expect(extraRecipeLayout(config)).toEqual({
			heads: 16,
			kvHeads: 8,
			headDim: 64,
			layers: 6,
			maxContext: 128_000,
			linear: { stateHeads: 1024, stateBytesPerRequest: 40_960, convolutionOnly: true },
		});
	});

	test('shards LFM2 MoE history by hidden channels without a separate conv_dim', () => {
		const layout = extraRecipeLayout({
			...liquid,
			architectures: ['Lfm2MoeForCausalLM'],
			model_type: 'lfm2_moe',
			hidden_size: 2048,
			num_attention_heads: 32,
			num_hidden_layers: 4,
			conv_dim: undefined,
			layer_types: [CONV, CONV, FULL, CONV],
		});
		expect(layout).toEqual({
			heads: 32,
			kvHeads: 8,
			headDim: 64,
			layers: 1,
			maxContext: 128_000,
			linear: { stateHeads: 2048, stateBytesPerRequest: 24_576, convolutionOnly: true },
		});
	});

	test.each([
		{ ...nano, num_hidden_layers: 41 },
		{ ...nano, num_hidden_layers: 3, hybrid_override_pattern: 'M*?' },
		{ ...nano, num_hidden_layers: 2, hybrid_override_pattern: '*E' },
		{ ...nano, num_hidden_layers: 2, hybrid_override_pattern: 'M-' },
		{ ...nano, n_groups: 7 },
		{ ...nano, mamba_head_dim: 0 },
		{ ...nano, mamba_num_heads: 0 },
		{ ...nano, ssm_state_size: 1.5 },
		{ ...nano, mamba_d_conv: 5 },
		{ ...nano, mamba_num_groups: 4 },
		{ ...nano, mamba_ssm_cache_dtype: 'bfloat16' },
		{ ...ultra, num_hidden_layers: 6 },
		{ ...ultra, hybrid_override_pattern: 'ME*ME' },
		{ ...ultra, layers_block_type: ['attention', 'mamba', 'conv'] },
		{ ...ultra, layers_block_type: ['M', '*'] },
		{ ...liquid, use_cache: false },
		{ ...liquid, conv_dim: 512 },
		{ ...liquid, head_dim: 128 },
		{ ...liquid, conv_L_cache: 1 },
		{ ...liquid, mamba_cache_dtype: 'float32' },
		{ ...liquid, num_hidden_layers: 15 },
		{ ...liquid, num_hidden_layers: 2, layer_types: [CONV, CONV] },
		{ ...liquid, num_hidden_layers: 2, layer_types: [FULL, FULL] },
		{ ...liquid, num_hidden_layers: 2, layer_types: [FULL, 'linear_attention'] },
		{ ...liquid, full_attn_idxs: [0] },
	])('keeps malformed or conflicting state layouts weights-only %#', (config) => {
		expect(extraRecipeLayout(config)).toBeUndefined();
	});
});
