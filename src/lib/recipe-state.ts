import { dimension } from '@/lib/recipe-dimension.ts';
import type { RecipeLayout } from '@/lib/recipe-memory.ts';

type Config = Record<string, unknown>;

// Transformers normalizes the legacy attention/mamba names before converting
// layers_block_type to vLLM's compact Nemotron-H decoder pattern.
const BLOCK_CODES: Readonly<Record<string, string>> = {
	attention: '*',
	full_attention: '*',
	mamba: 'M',
	linear_attention: 'M',
	mlp: '-',
	moe: 'E',
};

function matchesIfSet(value: unknown, expected: number | string) {
	return value === undefined || value === expected;
}

function nemotronLayers(config: Config, total: number) {
	const { hybrid_override_pattern: pattern, layers_block_type: blocks } = config;
	let schedule: string | unknown[];
	if (typeof pattern === 'string' && blocks === undefined) {
		schedule = pattern;
	} else if (Array.isArray(blocks) && pattern === undefined) {
		schedule = blocks;
	} else {
		return;
	}
	if (schedule.length !== total) {
		return;
	}
	// MTP uses a separate draft schedule. Neither feed-forward block holds state.
	let layers = 0;
	let mamba = 0;
	for (const block of schedule) {
		if (typeof block !== 'string') {
			return;
		}
		const code = typeof schedule === 'string' ? block : BLOCK_CODES[block];
		if (code === '*') {
			layers += 1;
		} else if (code === 'M') {
			mamba += 1;
		} else if (code !== '-' && code !== 'E') {
			return;
		}
	}
	if (layers && mamba) {
		return { layers, mamba };
	}
}

function nemotronLayout(config: Config, shape: RecipeLayout): RecipeLayout | undefined {
	const {
		mamba_num_heads: heads,
		mamba_head_dim: headDim,
		n_groups: groups,
		ssm_state_size: state,
		conv_kernel: kernel,
	} = config;
	const counts = nemotronLayers(config, shape.layers);
	if (
		!(counts && dimension(heads, 4096) && dimension(groups, heads)) ||
		heads % groups !== 0 ||
		!dimension(headDim, 1024) ||
		!dimension(state, 1024) ||
		!dimension(kernel, 128) ||
		kernel < 2 ||
		config.layer_types !== undefined ||
		!matchesIfSet(config.mamba_ssm_cache_dtype, 'float32') ||
		!matchesIfSet(config.mamba_ssm_dtype, 'float32')
	) {
		return;
	}
	// Older releases can also publish aliases for the same dimensions.
	if (
		!(
			matchesIfSet(config.mamba_n_groups, groups) &&
			matchesIfSet(config.mamba_num_groups, groups) &&
			matchesIfSet(config.mamba_state_dim, state) &&
			matchesIfSet(config.mamba_d_conv, kernel) &&
			matchesIfSet(config.attention_head_dim, shape.headDim) &&
			matchesIfSet(config.num_query_groups, shape.kvHeads)
		)
	) {
		return;
	}
	// vLLM mamba2_state_shape: BF16 history for x, B and C and one FP32 SSM
	// state per Mamba head. Sharding by groups splits both without replication.
	const width = heads * headDim;
	const history = (kernel - 1) * (width + 2 * groups * state) * 2;
	const recurrent = width * state * 4;
	const stateBytesPerRequest = counts.mamba * (history + recurrent);
	return {
		...shape,
		layers: counts.layers,
		linear: { stateBytesPerRequest, stateHeads: groups },
	};
}

function liquidLayout(config: Config, shape: RecipeLayout): RecipeLayout | undefined {
	// Dense LFM2 passes conv_dim to vLLM; VL and MoE pass the decoder hidden size.
	const {
		hidden_size: width,
		conv_dim: channels = config.model_type === 'lfm2_moe' ? width : undefined,
		conv_L_cache: kernel,
		layer_types: types,
	} = config;
	if (
		!dimension(width, 131_072) ||
		width !== shape.heads * shape.headDim ||
		channels !== width ||
		!matchesIfSet(config.conv_dim_out, width) ||
		!matchesIfSet(config.num_heads, shape.heads) ||
		!dimension(kernel, 128) ||
		kernel < 2 ||
		!Array.isArray(types) ||
		types.length !== shape.layers ||
		config.layers_block_type !== undefined ||
		config.hybrid_override_pattern !== undefined ||
		config.full_attn_idxs !== undefined
	) {
		return;
	}
	let layers = 0;
	for (const type of types) {
		if (type === 'full_attention') {
			layers += 1;
		} else if (type !== 'conv') {
			return;
		}
	}
	if (!layers || layers === shape.layers) {
		return;
	}
	// vLLM short_conv_state_shape shards channels, retaining only the previous
	// kernel - 1 BF16 activations per channel, with no recurrent matrix.
	const stateBytesPerRequest = (shape.layers - layers) * (kernel - 1) * width * 2;
	return {
		...shape,
		layers,
		linear: { stateBytesPerRequest, stateHeads: width, convolutionOnly: true },
	};
}

export function stateLayout(config: Config, shape: RecipeLayout): RecipeLayout | undefined {
	if (!matchesIfSet(config.mamba_cache_dtype, 'bfloat16')) {
		return;
	}
	if (config.model_type === 'nemotron_h') {
		return nemotronLayout(config, shape);
	}
	if (config.model_type === 'lfm2' || config.model_type === 'lfm2_moe') {
		return liquidLayout(config, shape);
	}
}
