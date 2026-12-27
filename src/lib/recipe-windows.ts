import { dimension } from '@/lib/recipe-dimension.ts';
import type { RecipeLayout } from '@/lib/recipe-memory.ts';

type Config = Record<string, unknown>;

function gcd(a: number, b: number): number {
	return b === 0 ? a : gcd(b, a % b);
}

function queryHeads(config: Config, shape: RecipeLayout) {
	const perLayer = config.num_attention_heads_per_layer;
	if (perLayer === undefined || perLayer === null) {
		return shape.heads;
	}
	if (
		config.model_type !== 'laguna' ||
		!Array.isArray(perLayer) ||
		perLayer.length !== shape.layers
	) {
		return;
	}
	// A tensor-parallel rank count must divide every layer's Q heads, not just
	// Laguna's nominal count. Its KV heads and head width stay constant.
	let { heads } = shape;
	for (const count of perLayer) {
		if (!dimension(count, 4096) || count % shape.kvHeads !== 0) {
			return;
		}
		heads = gcd(heads, count);
	}
	return heads;
}

function fullLayers(config: Config, total: number, storing: number, gemma4: boolean) {
	const { layer_types: types, use_bidirectional_attention: bidirectional } = config;
	if (config.is_causal === false || (bidirectional && !(gemma4 && bidirectional === 'vision'))) {
		return;
	}
	if (config.model_type === 'laguna' && (types === undefined || types === null)) {
		return total;
	}
	if (!Array.isArray(types) || types.length !== total) {
		return;
	}
	// Transformers rewrites Gemma 4's final layer to full attention. Don't
	// count a schedule that would change when the checkpoint is loaded.
	if (gemma4 && types.at(-1) !== 'full_attention') {
		return;
	}
	let full = 0;
	for (let i = 0; i < total; i += 1) {
		const type = types[i];
		if (type !== 'full_attention' && type !== 'sliding_attention') {
			return;
		}
		if (i < storing && type === 'full_attention') {
			full += 1;
		}
	}
	return full;
}

export function windowLayout(config: Config, shape: RecipeLayout): RecipeLayout | undefined {
	const {
		model_type: model,
		num_kv_shared_layers: shared = 0,
		sliding_window: tokens,
		attention_k_eq_v: tied = false,
	} = config;
	const gemma4 = model === 'gemma4_text' || model === 'gemma4_unified_text';
	if (
		config.per_layer_config !== undefined ||
		(shared !== 0 && !dimension(shared, shape.layers - 1))
	) {
		return;
	}
	const heads = queryHeads(config, shape);
	const storing = shape.layers - shared;
	const layers = fullLayers(config, shape.layers, storing, gemma4);
	if (!(heads && layers)) {
		return;
	}
	// Laguna-M has no window or per-layer schedule and publishes sliding_window: 0.
	if (model === 'laguna' && layers === storing && (tokens ?? 0) === 0) {
		return heads === shape.heads ? shape : { ...shape, heads };
	}
	// Gemma 4's shared suffix reuses the last producer of each matching type.
	// Both cache groups must therefore exist before that suffix starts.
	if (
		layers === storing ||
		!dimension(tokens, shape.maxContext) ||
		config.use_sliding_window === false
	) {
		return;
	}
	// Gemma 4 always overrides the full-attention width. Tying K/V projections
	// selects the global KV head count, but both tensors are still cached.
	const headDim = gemma4 ? config.global_head_dim : shape.headDim;
	const kvHeads = gemma4 && tied ? config.num_global_key_value_heads : shape.kvHeads;
	if (
		typeof tied !== 'boolean' ||
		!dimension(headDim, 1024) ||
		!dimension(kvHeads, heads) ||
		heads % kvHeads !== 0
	) {
		return;
	}
	return {
		...shape,
		heads,
		layers,
		kvHeads,
		headDim,
		window: {
			layers: storing - layers,
			kvHeads: shape.kvHeads,
			headDim: shape.headDim,
			tokens,
		},
	};
}
