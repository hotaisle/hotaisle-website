import { dimension } from '@/lib/recipe-dimension.ts';
import type { RecipeLayout } from '@/lib/recipe-memory.ts';
import { stateLayout } from '@/lib/recipe-state.ts';
import { windowLayout } from '@/lib/recipe-windows.ts';
import { isRecord } from '@/worker/form-request.ts';

type Config = Record<string, unknown>;

// Match both the outer class and the text backbone. A multimodal wrapper alone
// doesn't tell us which decoder (or even which attention mechanism) it uses.
const BACKBONES: Readonly<Record<string, readonly string[]>> = {
	DeepseekV3ForCausalLM: ['deepseek_v3', 'kimi_k2'],
	KimiK25ForConditionalGeneration: ['kimi_k2'],
	Gemma3ForConditionalGeneration: ['gemma3_text'],
	Gemma4ForConditionalGeneration: ['gemma4_text'],
	Gemma4UnifiedForConditionalGeneration: ['gemma4_unified_text'],
	LagunaForCausalLM: ['laguna'],
	MellumForCausalLM: ['mellum'],
	NemotronHForCausalLM: ['nemotron_h'],
	Lfm2ForCausalLM: ['lfm2'],
	Lfm2MoeForCausalLM: ['lfm2_moe'],
	Lfm2VlForConditionalGeneration: ['lfm2'],
	K2HorizonForCausalLM: ['k2_horizon'],
	Qwen3NextForCausalLM: ['qwen3_next'],
	Qwen3_5ForConditionalGeneration: ['qwen3_5_text'],
	Qwen3_5Model: ['qwen3_5_text'],
	Qwen3_5MoeForConditionalGeneration: ['qwen3_5_moe_text'],
	Qwen3_5MoeForCausalLM: ['qwen3_5_moe_text'],
	InternS2PreviewForConditionalGeneration: ['qwen3_5_moe_text'],
	Qwen2_5_VLForConditionalGeneration: ['qwen2_5_vl', 'qwen2_5_vl_text'],
	Qwen3VLForConditionalGeneration: ['qwen3_vl_text'],
	Qwen3VLMoeForConditionalGeneration: ['qwen3_vl_moe_text'],
	InternS1ForConditionalGeneration: ['qwen3_moe'],
	Mistral3ForConditionalGeneration: ['ministral3'],
	MiniMaxM2ForCausalLM: ['minimax_m2'],
	Glm4MoeForCausalLM: ['glm4_moe'],
	Glm4vForConditionalGeneration: ['glm4v_text'],
	Glm4vMoeForConditionalGeneration: ['glm4v_moe_text'],
	Ernie4_5_MoeForCausalLM: ['ernie4_5_moe'],
	Ernie4_5_VLMoeForConditionalGeneration: ['ernie4_5_moe_vl'],
	GraniteMoeForCausalLM: ['granitemoe'],
	HYV3ForCausalLM: ['hy_v3'],
	Phi3ForCausalLM: ['phi3'],
	SeedOssForCausalLM: ['seed_oss'],
};
const INDEX_FIELDS = /^index(?:er)?_/u;
const IMPLICIT_HEAD_DIM = {
	lfm2: true,
	lfm2_moe: true,
	qwen2_5_vl: true,
	qwen2_5_vl_text: true,
	glm4v_text: true,
	ernie4_5_moe: true,
	ernie4_5_moe_vl: true,
	granitemoe: true,
	phi3: true,
};

const WINDOW_MODELS = {
	gemma3_text: true,
	gemma4_text: true,
	gemma4_unified_text: true,
	laguna: true,
	mellum: true,
};

function unsupportedCache(config: Config, model?: string) {
	if (
		config.use_cache === false ||
		config.add_cross_attention ||
		config.kv_sharing ||
		(config.num_kv_shared_layers &&
			model !== 'gemma4_text' &&
			model !== 'gemma4_unified_text') ||
		config.per_layer_config ||
		config.hybrid_layer_pattern ||
		config.dsa ||
		config.compress_ratios ||
		config.attention_chunk_size ||
		(config.use_sliding_window && model !== 'mellum') ||
		(config.full_attn_mod !== undefined && config.full_attn_mod !== 1)
	) {
		return true;
	}
	return Object.keys(config).some((key) => INDEX_FIELDS.test(key));
}

function attentionLayers(config: Config, total: number) {
	const { layer_types: types, full_attention_interval: interval } = config;
	// Transformers uses the interval only in the absence of an explicit schedule.
	// In particular, d3-edge retains a non-periodic subset of its parent's layers.
	if (types === undefined) {
		return dimension(interval, total) ? Math.floor(total / interval) : undefined;
	}
	if (!Array.isArray(types) || types.length !== total) {
		return;
	}
	let full = 0;
	for (const type of types) {
		if (type === 'full_attention') {
			full += 1;
		} else if (type !== 'linear_attention') {
			return;
		}
	}
	return full;
}

function gatedDeltaLayout(config: Config, shape: RecipeLayout): RecipeLayout | undefined {
	const {
		linear_num_key_heads: keyHeads,
		linear_num_value_heads: valueHeads,
		linear_key_head_dim: keyDim,
		linear_value_head_dim: valueDim,
		linear_conv_kernel_dim: kernel,
		mamba_ssm_dtype: stateDtype,
	} = config;
	const layers = attentionLayers(config, shape.layers);
	if (
		!layers ||
		layers === shape.layers ||
		!dimension(valueHeads, 4096) ||
		!dimension(keyHeads, valueHeads) ||
		valueHeads % keyHeads !== 0 ||
		!dimension(keyDim, 1024) ||
		!dimension(valueDim, 1024) ||
		!dimension(kernel, 128) ||
		(stateDtype !== undefined && stateDtype !== 'float32')
	) {
		return;
	}
	// vLLM gated_delta_net_state_shape, without speculative tokens: BF16 Q/K/V
	// convolution history and one FP32 recurrent matrix per value head.
	const history = (kernel - 1) * (2 * keyHeads * keyDim + valueHeads * valueDim) * 2;
	const recurrent = valueHeads * keyDim * valueDim * 4;
	const stateBytesPerRequest = (shape.layers - layers) * (history + recurrent);
	// Both head groups shard; divisibility of key heads also guarantees value heads.
	return { ...shape, layers, linear: { stateBytesPerRequest, stateHeads: keyHeads } };
}

function decoderShape(text: Config, model: string) {
	// Nemotron Ultra publishes the block list in place of a layer count.
	const blocks = model === 'nemotron_h' ? text.layers_block_type : undefined;
	const {
		num_attention_heads: heads,
		num_key_value_heads: kvHeads,
		num_hidden_layers: layers = Array.isArray(blocks) ? blocks.length : undefined,
		max_position_embeddings: maxContext,
		sliding_window: window,
	} = text;
	if (!(dimension(heads, 4096) && dimension(kvHeads, heads)) || heads % kvHeads !== 0) {
		return;
	}
	if (!(dimension(layers, 1024) && dimension(maxContext, 4_194_304)) || maxContext < 512) {
		return;
	}
	// Qwen2.5-VL publishes a disabled window; Phi-4 Mini's exceeds its full context.
	if (
		!Object.hasOwn(WINDOW_MODELS, model) &&
		window !== undefined &&
		window !== null &&
		text.use_sliding_window !== false &&
		(!dimension(window, 4_194_304) || window < maxContext)
	) {
		return;
	}
	return { heads, kvHeads, layers, maxContext };
}

function fullAttention(text: Config, layers: number) {
	const { attn_type_list: attention } = text;
	// MiniMax-M2 uses a numeric per-layer attention schedule.
	if (
		attention !== undefined &&
		(text.model_type !== 'minimax_m2' ||
			!Array.isArray(attention) ||
			attention.length !== layers ||
			!attention.every((v) => v === 1))
	) {
		return false;
	}
	return (
		text.linear_conv_kernel_dim === undefined &&
		text.linear_num_key_heads === undefined &&
		text.full_attention_interval === undefined &&
		(text.layer_types === undefined || attentionLayers(text, layers) === layers)
	);
}

export function extraRecipeLayout(config: Config): RecipeLayout | undefined {
	const { architectures, text_config: text = config } = config;
	if (!Array.isArray(architectures) || architectures.length !== 1 || !isRecord(text)) {
		return;
	}
	const [architecture] = architectures;
	const { model_type: model, kv_lora_rank: rank, qk_rope_head_dim: rope } = text;
	if (
		typeof architecture !== 'string' ||
		!Object.hasOwn(BACKBONES, architecture) ||
		typeof model !== 'string' ||
		!BACKBONES[architecture].includes(model) ||
		unsupportedCache(text, model) ||
		(text !== config && unsupportedCache(config))
	) {
		return;
	}
	const shape = decoderShape(text, model);
	if (!shape) {
		return;
	}
	if (model === 'deepseek_v3' || model === 'kimi_k2') {
		const plain = text.qk_nope_head_dim;
		if (
			shape.heads !== shape.kvHeads ||
			!fullAttention(text, shape.layers) ||
			!dimension(rank, 131_072) ||
			!dimension(rope, 1024) ||
			!dimension(plain, 1024 - rope)
		) {
			return;
		}
		// Absorbed MLA replicates the BF16 latent and rotary key on each TP rank.
		const mlaBytesPerTokenPerGpu = shape.layers * (rank + rope) * 2;
		return { ...shape, headDim: plain + rope, mlaBytesPerTokenPerGpu };
	}
	return attentionLayout(text, model, shape);
}

function attentionLayout(text: Config, model: string, shape: Omit<RecipeLayout, 'headDim'>) {
	let headDim = text.head_dim;
	if (headDim === undefined && Object.hasOwn(IMPLICIT_HEAD_DIM, model)) {
		if (!dimension(text.hidden_size, 131_072)) {
			return;
		}
		headDim = text.hidden_size / shape.heads;
	}
	if (
		text.kv_lora_rank !== undefined ||
		text.qk_rope_head_dim !== undefined ||
		text.qk_nope_head_dim !== undefined ||
		text.v_head_dim !== undefined ||
		text.qk_head_dim !== undefined ||
		!dimension(headDim, 1024)
	) {
		return;
	}
	const layout = { ...shape, headDim };
	if (model === 'qwen3_next' || model === 'qwen3_5_text' || model === 'qwen3_5_moe_text') {
		return gatedDeltaLayout(text, layout);
	}
	if (Object.hasOwn(WINDOW_MODELS, model)) {
		return windowLayout(text, layout);
	}
	if (model === 'nemotron_h' || model === 'lfm2' || model === 'lfm2_moe') {
		return stateLayout(text, layout);
	}
	if (fullAttention(text, shape.layers)) {
		return layout;
	}
}
