import { describe, expect, test } from 'bun:test';
import { extraRecipeLayout } from '@/lib/recipe-cache.ts';

const deepSeek = {
	architectures: ['DeepseekV3ForCausalLM'],
	model_type: 'deepseek_v3',
	hidden_size: 7168,
	num_attention_heads: 128,
	num_key_value_heads: 128,
	num_hidden_layers: 61,
	num_nextn_predict_layers: 1,
	max_position_embeddings: 163_840,
	kv_lora_rank: 512,
	qk_rope_head_dim: 64,
	qk_nope_head_dim: 128,
	v_head_dim: 128,
};
const gatedDelta = {
	hidden_size: 2048,
	num_attention_heads: 16,
	num_key_value_heads: 2,
	head_dim: 256,
	num_hidden_layers: 48,
	max_position_embeddings: 262_144,
	full_attention_interval: 4,
	linear_num_key_heads: 16,
	linear_num_value_heads: 32,
	linear_key_head_dim: 128,
	linear_value_head_dim: 128,
	linear_conv_kernel_dim: 4,
};
const next = {
	...gatedDelta,
	architectures: ['Qwen3NextForCausalLM'],
	model_type: 'qwen3_next',
};
const vl = {
	architectures: ['Qwen2_5_VLForConditionalGeneration'],
	model_type: 'qwen2_5_vl',
	hidden_size: 3584,
	num_attention_heads: 28,
	num_key_value_heads: 4,
	num_hidden_layers: 28,
	max_position_embeddings: 128_000,
	use_sliding_window: false,
	sliding_window: 32_768,
	vision_config: { hidden_size: 1280, num_heads: 16 },
};

const LINEAR = 'linear_attention';
const FULL = 'full_attention';

describe('text cache layouts for recipe checkpoints', () => {
	test('counts a single replicated DeepSeek latent and rotary key, excluding draft layers', () => {
		expect(extraRecipeLayout(deepSeek)).toEqual({
			heads: 128,
			kvHeads: 128,
			headDim: 192,
			layers: 61,
			maxContext: 163_840,
			mlaBytesPerTokenPerGpu: 70_272,
		});
	});

	test('splits Qwen3 Next into 12 KV layers and 36 fixed-size recurrent states', () => {
		expect(extraRecipeLayout(next)).toEqual({
			heads: 16,
			kvHeads: 2,
			headDim: 256,
			layers: 12,
			maxContext: 262_144,
			linear: { stateHeads: 16, stateBytesPerRequest: 77_266_944 },
		});
	});

	test('uses d3-edge’s explicit Qwen3.5 schedule instead of its inherited interval', () => {
		const text = {
			...gatedDelta,
			model_type: 'qwen3_5_text',
			hidden_size: 1024,
			num_attention_heads: 8,
			num_hidden_layers: 12,
			linear_num_value_heads: 16,
			mamba_ssm_dtype: 'float32',
			layer_types: [
				LINEAR,
				LINEAR,
				FULL,
				LINEAR,
				LINEAR,
				FULL,
				LINEAR,
				LINEAR,
				FULL,
				FULL,
				FULL,
				FULL,
			],
		};
		const layout = extraRecipeLayout({ architectures: ['Qwen3_5Model'], text_config: text });
		expect(layout).toEqual({
			heads: 8,
			kvHeads: 2,
			headDim: 256,
			layers: 6,
			maxContext: 262_144,
			linear: { stateHeads: 16, stateBytesPerRequest: 6_512_640 },
		});
	});

	test('counts the entire stored K2 Horizon head, not just its rotary dimensions', () => {
		const config = {
			architectures: ['K2HorizonForCausalLM'],
			model_type: 'k2_horizon',
			num_attention_heads: 48,
			num_key_value_heads: 8,
			num_hidden_layers: 61,
			max_position_embeddings: 524_288,
			head_dim: 128,
			rope_head_dim: 64,
		};
		expect(extraRecipeLayout(config)).toEqual({
			heads: 48,
			kvHeads: 8,
			layers: 61,
			headDim: 128,
			maxContext: 524_288,
		});
		expect(extraRecipeLayout({ ...config, sliding_window: 512 })).toBeUndefined();
	});

	test('uses Qwen2.5-VL text dimensions and ignores the disabled window', () => {
		expect(extraRecipeLayout(vl)).toEqual({
			heads: 28,
			kvHeads: 4,
			headDim: 128,
			layers: 28,
			maxContext: 128_000,
		});
	});

	test('prefers the nested text decoder over conflicting wrapper dimensions', () => {
		const layout = extraRecipeLayout({
			...vl,
			hidden_size: 1280,
			text_config: { ...vl, model_type: 'qwen2_5_vl_text' },
		});
		expect(layout?.headDim).toBe(128);
	});

	test('uses the explicit head width for nested GQA rather than hidden size per head', () => {
		const layout = extraRecipeLayout({
			architectures: ['Qwen3VLMoeForConditionalGeneration'],
			text_config: {
				model_type: 'qwen3_vl_moe_text',
				hidden_size: 4096,
				num_attention_heads: 64,
				num_key_value_heads: 4,
				head_dim: 128,
				num_hidden_layers: 94,
				max_position_embeddings: 262_144,
			},
		});
		expect(layout?.headDim).toBe(128);
	});

	test.each([
		{ ...deepSeek, index_topk: 2048 },
		{ ...deepSeek, indexer_types: ['full'] },
		{ ...deepSeek, kv_lora_rank: 0 },
		{ ...deepSeek, qk_rope_head_dim: undefined },
		{ ...next, head_dim: undefined },
		{ ...next, layer_types: [LINEAR, FULL] },
		{ ...next, num_hidden_layers: 2, layer_types: ['sliding_attention', FULL] },
		{ ...next, full_attention_interval: 1 },
		{ ...next, full_attention_interval: 0 },
		{ ...next, linear_conv_kernel_dim: 2.5 },
		{ ...next, linear_num_value_heads: 17 },
		{ ...next, linear_key_head_dim: -1 },
		{ ...next, mamba_ssm_dtype: 'bfloat16' },
		{ ...vl, architectures: ['UnknownForConditionalGeneration'] },
		{ ...vl, text_config: null },
		{ ...vl, kv_sharing: true },
		{ ...vl, num_kv_shared_layers: 12 },
		{ ...vl, v_head_dim: 64 },
		{ ...vl, use_sliding_window: true },
		{ ...vl, num_key_value_heads: 3 },
		{ ...vl, hidden_size: 3585 },
		{ ...vl, max_position_embeddings: Number.NaN },
	])('leaves an unmodeled or malformed layout weights-only %#', (config) => {
		expect(extraRecipeLayout(config)).toBeUndefined();
	});
});
