import glm from '@/data/recipes/glm.json';
import type { FitModel, HybridCache, LookupModel } from '@/lib/fit-models.ts';
import { MODEL_REVISION, presetModel, repositoryId } from '@/lib/fit-models.ts';
import { adapterNotice, openUncensoredModel } from '@/lib/open-uncensored.ts';
import { isPenance, PENANCE_MODEL } from '@/lib/penance.ts';
import { extraRecipeLayout } from '@/lib/recipe-cache.ts';
import { dimension } from '@/lib/recipe-dimension.ts';
import { pinnedWeights } from '@/lib/recipe-snapshots.ts';
import { QWEN_GGUF_REPO } from '@/lib/step-gguf.ts';
import { isRecord, readBoundedJson } from '@/worker/form-request.ts';
import { pinnedRevision } from '@/worker/recipe-commands.ts';

export type HubFetch = (url: string, options: RequestInit) => Promise<Response>;

export interface HubRevision {
	id: string;
	revision: string;
	safetensors: unknown;
}

const GLM_PROFILES = Object.keys(glm.profiles) as (keyof typeof glm.profiles)[];

const FLOAT_DTYPES = { BF16: true, F16: true, F32: true };
const GLM_DSA = 'GlmMoeDsaForCausalLM';
const ARCHITECTURES = {
	[GLM_DSA]: true,
	LlamaForCausalLM: true,
	MistralForCausalLM: true,
	MixtralForCausalLM: true,
	Qwen2ForCausalLM: true,
	Qwen2MoeForCausalLM: true,
	Qwen3ForCausalLM: true,
	Qwen3MoeForCausalLM: true,
};
const WEIGHT_FILE =
	/^(?<prefix>model|consolidated)(?:-(?<index>\d{5})-of-(?<total>\d{5}))?\.safetensors$/u;
const HYBRID_PATTERN = /^(?:[M*][E-]?)+$/u;
const MAX_METADATA_BYTES = 65_536;
const MAX_WEIGHT_BYTES = 40_000_000_000_000;
const UNAVAILABLE_MODEL =
	'Hugging Face couldn’t find a public model at this ID. Check the name or choose a public model.';
const MISSING_WEIGHTS =
	'We couldn’t find a complete set of safetensors weights with file sizes. Choose a model with all its weight files in the repository root.';
const UNSUPPORTED_CACHE =
	'We can’t estimate this model’s attention cache. Check the model card for memory requirements or try another checkpoint.';

// Only these application-authored messages can cross the Worker boundary.
export class ModelLookupError extends Error {
	readonly status: number;

	constructor(message: string, options?: ErrorOptions & { status?: number }) {
		super(message, options);
		this.status = options?.status ?? 422;
	}
}

// The publisher excludes US use without separate written authorization.
export function isRestrictedModel(id: string) {
	return id.toLowerCase() === 'genspi/vidu-s3';
}

export function requireAvailableModel(id: string) {
	const base = openUncensoredModel(id)?.adapterBase;
	if (base) {
		throw new ModelLookupError(adapterNotice(base));
	}
	if (id.toLowerCase() === QWEN_GGUF_REPO.toLowerCase()) {
		throw new ModelLookupError(
			'Choose Q4_K_M, Q6_K or Q8_0 from the model menu. Each is a separate GGUF model. The vision projector (mmproj) and multi-token prediction (mtp) files cannot run on their own.'
		);
	}
	if (isRestrictedModel(id)) {
		throw new ModelLookupError(
			'This model requires separate permission for US use and isn’t available in Will It Fit.'
		);
	}
}

function modelShape(config: Record<string, unknown>, native: boolean) {
	const heads = native ? config.n_heads : config.num_attention_heads;
	const kvHeads = (native ? config.n_kv_heads : config.num_key_value_heads) ?? heads;
	const hidden = native ? config.dim : config.hidden_size;
	const layers = native ? config.n_layers : config.num_hidden_layers;
	const maxContext = config.max_position_embeddings ?? config.max_seq_len;
	const vocab = config.vocab_size;
	if (!dimension(maxContext, 4_194_304) || maxContext < 512) {
		throw new ModelLookupError(
			'The configuration doesn’t specify a supported context length (512 to 4,194,304 tokens).'
		);
	}
	if (!(dimension(heads, 4096) && dimension(kvHeads, heads)) || heads % kvHeads !== 0) {
		throw new ModelLookupError(UNSUPPORTED_CACHE);
	}
	if (!(dimension(hidden, 131_072) && dimension(layers, 1024) && dimension(vocab, 2_000_000))) {
		throw new ModelLookupError(
			'The configuration has missing or invalid layer, hidden size or vocabulary dimensions. Try another checkpoint.'
		);
	}
	const headDim = config.head_dim ?? hidden / heads;
	if (!dimension(headDim, 1024)) {
		throw new ModelLookupError(UNSUPPORTED_CACHE);
	}
	return {
		heads,
		kvHeads,
		hidden,
		layers,
		maxContext,
		vocab,
		headDim,
		tied: (native ? config.tied_embeddings : config.tie_word_embeddings) === true,
	};
}

function hybridCache(
	config: Record<string, unknown>,
	shape: Pick<FitModel, 'layers' | 'headDim' | 'kvHeads'>
): HybridCache {
	const { hybrid_layer_pattern: pattern, dsa, gdp } = config;
	if (
		typeof pattern !== 'string' ||
		pattern.length !== shape.layers ||
		!HYBRID_PATTERN.test(pattern) ||
		shape.kvHeads !== 1 ||
		shape.headDim !== 256 ||
		!isRecord(dsa) ||
		dsa.head_dim !== 128 ||
		dsa.fp8_kv_cache !== true ||
		dsa.fp8_indexer !== true ||
		!isRecord(gdp)
	) {
		throw new ModelLookupError(UNSUPPORTED_CACHE);
	}
	const {
		n_v_heads: stateHeads,
		qk_head_dim: keyDim,
		v_head_dim: valueDim,
		num_householder: updates,
		conv_kernel_size: kernel,
	} = gdp;
	if (
		!dimension(stateHeads, 4096) ||
		gdp.n_qk_heads !== stateHeads ||
		!dimension(keyDim, 1024) ||
		!dimension(valueDim, 1024) ||
		!dimension(updates, 32) ||
		!dimension(kernel, 128)
	) {
		throw new ModelLookupError(UNSUPPORTED_CACHE);
	}
	let sparseLayers = 0;
	let recurrentLayers = 0;
	for (const layer of pattern) {
		if (layer === '*') {
			sparseLayers += 1;
		} else if (layer === 'M') {
			recurrentLayers += 1;
		}
	}
	if (!(sparseLayers && recurrentLayers)) {
		throw new ModelLookupError(UNSUPPORTED_CACHE);
	}
	// Mistral Large 5 sparse MQA: one FP32 scale per 128 FP8 values for K, V and index.
	const bytesPerRow = (2 * shape.headDim + dsa.head_dim) * (1 + 4 / 128);
	// GDP retains one FP32 state matrix and BF16 convolution history per head.
	const convolutionWidth = keyDim + updates * (keyDim + valueDim);
	const statePerHead = keyDim * valueDim * 4 + convolutionWidth * (kernel - 1) * 2;
	return {
		bytesPerTokenPerGpu: sparseLayers * bytesPerRow,
		stateBytesPerRequest: recurrentLayers * stateHeads * statePerHead,
		stateHeads,
	};
}

function glmCacheBytes(config: Record<string, unknown>, layers: number) {
	const {
		kv_lora_rank: rank,
		qk_rope_head_dim: rope,
		index_head_dim: indexDim,
		indexer_types: indexers,
	} = config;
	if (
		!(dimension(rank, 131_072) && dimension(rope, 1024)) ||
		indexDim !== 128 ||
		!Array.isArray(indexers) ||
		indexers.length !== layers ||
		indexers[0] !== 'full'
	) {
		throw new ModelLookupError(UNSUPPORTED_CACHE);
	}
	let indexLayers = 0;
	for (const type of indexers) {
		if (type === 'full') {
			indexLayers += 1;
		} else if (type !== 'shared') {
			throw new ModelLookupError(UNSUPPORTED_CACHE);
		}
	}
	// SGLang keeps one BF16 latent and rotary key per token per layer on each GPU.
	// Only full indexers store an FP8 key and its FP32 scale. Top-k limits reads, not storage.
	return layers * (rank + rope) * 2 + indexLayers * (indexDim + 4);
}

// Only use the published MI300X recipes for their matching checkpoints and weight formats.
function glmRecipe(id: string, architecture: unknown, quantization: unknown) {
	if (architecture !== GLM_DSA || !isRecord(quantization)) {
		return;
	}
	return GLM_PROFILES.find((key) => {
		const { checkpoint, quantization: method } = glm.profiles[key];
		return checkpoint === id && method === quantization.quant_method;
	});
}

function checkpointPrecision(config: Record<string, unknown>) {
	const quantization = config.quantization_config ?? config.quantization;
	if (!isRecord(quantization)) {
		return 'As published';
	}
	if (quantization.qformat_weight === 'fp8_e4m3') {
		return isRecord(config.converted) && config.converted.PackMxfp4RoutedExperts === true
			? 'MXFP4 experts · FP8 projections'
			: 'FP8';
	}
	const { quant_method: method, bits } = quantization;
	switch (method) {
		case 'awq':
		case 'gptq':
			return dimension(bits, 8)
				? `${method.toUpperCase()} · ${bits} bit`
				: method.toUpperCase();
		case 'w8a8_fp8':
			return 'FP8 · W8A8';
		case 'fp8':
		case 'mxfp4':
			return method.toUpperCase();
		default:
			return 'Quantized · As published';
	}
}

export function safetensorBytes(safetensors: unknown) {
	const total = isRecord(safetensors) ? safetensors.totalFileSize : undefined;
	return dimension(total, MAX_WEIGHT_BYTES) ? total : undefined;
}

export function checkpointBytes(
	files: unknown,
	prefix?: 'model' | 'consolidated',
	pattern = WEIGHT_FILE
) {
	if (!Array.isArray(files)) {
		throw new ModelLookupError(MISSING_WEIGHTS);
	}
	// Without a known format, require a single unambiguous set of root shards.
	let shardPrefix: string | undefined;
	const shards = new Set<number>();
	let count = 0;
	let bytes = 0;
	for (const file of files) {
		if (!isRecord(file) || typeof file.rfilename !== 'string') {
			continue;
		}
		const match = pattern.exec(file.rfilename)?.groups;
		if (!match || (prefix && match.prefix !== prefix)) {
			continue;
		}
		const index = Number(match.index ?? 1);
		const total = Number(match.total ?? 1);
		if (
			!dimension(file.size, MAX_WEIGHT_BYTES - bytes) ||
			index < 1 ||
			index > total ||
			shards.has(index) ||
			(count && (total !== count || match.prefix !== shardPrefix))
		) {
			throw new ModelLookupError(MISSING_WEIGHTS);
		}
		shards.add(index);
		shardPrefix = match.prefix;
		count = total;
		bytes += file.size;
	}
	if (!count || shards.size !== count) {
		throw new ModelLookupError(MISSING_WEIGHTS);
	}
	return bytes;
}

export async function hubJson(
	path: string,
	signal: AbortSignal,
	request: HubFetch,
	maxBytes = MAX_METADATA_BYTES
) {
	// Reject redirects rather than following a Location header outside the Hub.
	const response = await request(`https://huggingface.co/${path}`, {
		redirect: 'manual',
		signal,
	});
	if (response.status === 404) {
		return null;
	}
	if (response.status === 401 || response.status === 403) {
		throw new ModelLookupError(
			'Hugging Face denied access. Check the ID or choose a model that doesn’t require sign-in or approval.'
		);
	}
	if (response.status === 429) {
		throw new ModelLookupError('Hugging Face is limiting requests. Try again in a minute.', {
			status: 429,
		});
	}
	if (!response.ok) {
		throw new Error('Hugging Face unavailable');
	}
	try {
		const json = await readBoundedJson(response, maxBytes);
		if (!isRecord(json)) {
			throw new ModelLookupError(
				'The model metadata isn’t a JSON object. Try another checkpoint.'
			);
		}
		return json;
	} catch (error) {
		if (error instanceof RangeError) {
			throw new ModelLookupError(
				`This model’s metadata exceeds the ${maxBytes / 1024} KB lookup limit. Try a smaller repository or a preset.`,
				{ cause: error }
			);
		}
		if (error instanceof SyntaxError) {
			throw new ModelLookupError(
				'The model metadata isn’t valid JSON. Try another checkpoint.',
				{ cause: error }
			);
		}
		throw error;
	}
}

export function modelLayout(config: Record<string, unknown>, native: boolean) {
	if (config.vision_config || (config.vision_encoder && !config.hybrid_layer_pattern)) {
		return;
	}
	const architecture: unknown =
		!native && Array.isArray(config.architectures) ? config.architectures[0] : undefined;
	if (
		!native &&
		(typeof architecture !== 'string' || !Object.hasOwn(ARCHITECTURES, architecture))
	) {
		return;
	}
	if (
		(architecture === GLM_DSA ? config.hybrid_layer_pattern : config.kv_lora_rank) ||
		config.kv_sharing ||
		(!config.hybrid_layer_pattern && (config.dsa || config.gdp))
	) {
		return;
	}
	const shape = modelShape(config, native);
	const hybrid = config.hybrid_layer_pattern ? hybridCache(config, shape) : undefined;
	const mlaBytesPerTokenPerGpu =
		architecture === GLM_DSA ? glmCacheBytes(config, shape.layers) : undefined;
	return { architecture, shape, hybrid, mlaBytesPerTokenPerGpu };
}

function floatParameters(tensors: unknown) {
	if (
		!(
			isRecord(tensors) &&
			isRecord(tensors.parameters) &&
			dimension(tensors.total, 10_000_000_000_000)
		)
	) {
		return;
	}
	const dtypes = Object.keys(tensors.parameters);
	if (dtypes.length && dtypes.every((dtype) => Object.hasOwn(FLOAT_DTYPES, dtype))) {
		return tensors.total;
	}
}

export function parseModelRevision(
	requested: string,
	meta: Record<string, unknown> | null
): HubRevision {
	if (!meta) {
		throw new ModelLookupError(UNAVAILABLE_MODEL);
	}
	const { id, sha: revision, safetensors } = meta;
	if (
		typeof revision !== 'string' ||
		!MODEL_REVISION.test(revision) ||
		typeof id !== 'string' ||
		id.toLowerCase() !== requested.toLowerCase()
	) {
		throw new ModelLookupError(
			'Hugging Face didn’t return a matching model revision. Check the repository or try again later.'
		);
	}
	return { id, revision, safetensors };
}

export async function modelConfig(
	root: string,
	signal: AbortSignal,
	request: HubFetch,
	maxBytes?: number
) {
	const standard = await hubJson(`${root}/config.json`, signal, request, maxBytes);
	const config = standard ?? (await hubJson(`${root}/params.json`, signal, request, maxBytes));
	if (!config) {
		throw new ModelLookupError(
			'This repository has no config.json or params.json. Try the original model rather than an adapter or GGUF conversion.'
		);
	}
	return { config, native: !standard };
}

export async function modelFiles(
	id: string,
	revision: string,
	signal: AbortSignal,
	request: HubFetch,
	maxBytes?: number
) {
	const listing = await hubJson(
		`api/models/${id}/revision/${revision}?blobs=true&expand=siblings&expand=sha`,
		signal,
		request,
		maxBytes
	);
	if (listing?.sha !== revision || listing.id !== id) {
		throw new ModelLookupError(MISSING_WEIGHTS);
	}
	return listing.siblings;
}

// These decoders have a known cache layout, not a reviewed launch or a safe
// parameter conversion. Size their published checkpoint even for float weights.
function publishedModel(
	config: Record<string, unknown>,
	id: string,
	revision: string,
	bytes: number
): LookupModel {
	const layout = extraRecipeLayout(config);
	const text = isRecord(config.text_config) ? config.text_config : config;
	const { hidden_size: hidden, vocab_size: vocab } = text;
	if (!(layout && dimension(hidden, 131_072) && dimension(vocab, 2_000_000))) {
		return { id, revision, weightBytes: bytes };
	}
	const { heads, kvHeads, layers, headDim, maxContext, ...cache } = layout;
	return {
		id,
		revision,
		heads,
		kvHeads,
		layers,
		headDim,
		maxContext,
		hidden,
		vocab,
		tied: text.tie_word_embeddings === true,
		checkpoint: {
			bytes,
			...cache,
			precision: checkpointPrecision(config),
		},
	};
}

export async function loadFitModel(
	input: unknown,
	request: HubFetch = fetch
): Promise<LookupModel> {
	const requested = repositoryId(input);
	if (!requested) {
		throw new ModelLookupError(UNAVAILABLE_MODEL);
	}
	requireAvailableModel(requested);
	const checkpoint = isPenance(requested)
		? PENANCE_MODEL
		: openUncensoredModel(requested)?.checkpoint;
	if (checkpoint) {
		const weights = pinnedWeights(checkpoint, pinnedRevision(checkpoint));
		if (!weights) {
			throw new ModelLookupError(MISSING_WEIGHTS);
		}
		return weights;
	}
	const preset = presetModel(requested);
	if (preset) {
		return preset;
	}
	const signal = AbortSignal.timeout(8000);
	const meta = await hubJson(
		`api/models/${requested}?expand=safetensors&expand=sha`,
		signal,
		request
	);
	const { id, revision, safetensors } = parseModelRevision(requested, meta);
	const { config, native } = await modelConfig(`${id}/raw/${revision}`, signal, request);
	const layout = modelLayout(config, native);
	const quantized = config.quantization_config || config.quantization;
	const parameters = layout && floatParameters(safetensors);
	if (
		layout &&
		parameters &&
		!(native || layout.hybrid || layout.mlaBytesPerTokenPerGpu || quantized)
	) {
		const { shape } = layout;
		if (parameters < shape.vocab * shape.hidden * (shape.tied ? 1 : 2)) {
			throw new ModelLookupError(
				'The published parameter count is too small for this configuration. Try the full model rather than an adapter.'
			);
		}
		return { id, revision, parameters, ...shape };
	}
	// Packed elements aren't parameter counts. Native Mistral files also lack Hub totals.
	const total = native ? undefined : safetensorBytes(safetensors);
	const bytes =
		total ??
		checkpointBytes(
			await modelFiles(id, revision, signal, request),
			native ? 'consolidated' : 'model'
		);
	if (!layout) {
		return publishedModel(config, id, revision, bytes);
	}
	const { architecture, shape, hybrid, mlaBytesPerTokenPerGpu } = layout;
	return {
		id,
		revision,
		...shape,
		checkpoint: {
			bytes,
			hybrid,
			mlaBytesPerTokenPerGpu,
			precision: checkpointPrecision(config),
			sglang: glmRecipe(id, architecture, quantized),
		},
	};
}
