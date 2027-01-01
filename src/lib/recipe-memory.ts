import type { CacheLayout, FitModel } from '@/lib/fit-models.ts';
import type { FitSettings, MemoryEstimate } from '@/lib/model-fit.ts';
import {
	DEFAULT_CONTEXT,
	DEFAULT_SEQUENCES,
	ENGINES,
	estimateMemory,
	formatGB,
	GB,
} from '@/lib/model-fit.ts';
import { PENANCE_MODEL } from '@/lib/penance.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import { RIVER_MODEL } from '@/lib/serving-recipes.ts';
import { ggufVariant } from '@/lib/step-gguf.ts';

export type RecipeLayout = CacheLayout &
	Pick<FitModel, 'heads' | 'kvHeads' | 'headDim' | 'layers' | 'maxContext'>;

export function mixedCacheNote({ window, linear }: CacheLayout) {
	if (window) {
		const tokens = window.tokens.toLocaleString('en-US');
		return `Full attention keeps BF16 keys and values for the entire context. Sliding attention keeps up to ${tokens} tokens per request. We count shared caches once. The engine may reserve more space.`;
	}
	if (linear?.convolutionOnly) {
		return 'We count BF16 keys and values for full attention, plus a fixed amount of BF16 convolution history per request.';
	}
	return 'We count BF16 keys and values for full attention, plus FP32 recurrent state and BF16 convolution history per request.';
}

export interface RecipeSnapshot {
	layout?: RecipeLayout;
	revision: string;
	weightBytes: number;
}

export function recipeMemory(
	{ memory, engine }: ServingRecipe,
	context = DEFAULT_CONTEXT,
	sequences = DEFAULT_SEQUENCES
): MemoryEstimate | undefined {
	if (!memory?.layout) {
		return undefined;
	}
	const settings: Pick<FitSettings, 'context' | 'sequences' | 'engine'> = {
		context: Math.min(context, memory.layout.maxContext),
		sequences,
		engine: engine === 'SGLang' ? 'sglang' : 'vllm',
	};
	return estimateMemory(memory.layout, memory.weightBytes / GB, settings);
}

export function memorySummary({ memory }: ServingRecipe, fit?: MemoryEstimate) {
	if (fit) {
		return fit.remaining < 0
			? `Estimated demand exceeds ${fit.gpus} × MI300X`
			: `Estimated fit: ${fit.gpus} × MI300X`;
	}
	return memory
		? `Published weights: ${formatGB(memory.weightBytes / GB)}`
		: 'Weight size unavailable';
}

export function checkpointUrl(checkpoint: string) {
	return `https://huggingface.co/${ggufVariant(checkpoint)?.repository ?? checkpoint}`;
}

export function weightFiles(recipe?: ServingRecipe) {
	if (!recipe?.memory) {
		return;
	}
	const gguf = ggufVariant(recipe.checkpoint);
	return gguf && 'file' in gguf
		? gguf.source
		: `${checkpointUrl(recipe.checkpoint)}/tree/${recipe.memory.revision}`;
}

export function memoryExplanation({ checkpoint, memory }: ServingRecipe) {
	if (!memory) {
		return 'We couldn’t verify a complete set of weight files for this checkpoint, so we can’t estimate its GPU memory needs.';
	}
	if (checkpoint === RIVER_MODEL) {
		return 'The checkpoint exceeds the 1.54 TB of GPU memory on eight MI300Xs. Allow 5.4 TB of free NVMe space. Dense layers stay on the GPUs. Each token loads only the selected experts (about 50 GB) and Engram rows from memory-mapped files.';
	}
	if (checkpoint === PENANCE_MODEL) {
		return 'This includes the Blackfrost base and Penance adapter weights. It is not a VRAM estimate. Engram uses host RAM, and active requests need additional memory.';
	}
	if (!memory.layout) {
		return 'This is the file size, not GPU memory use. The model may need other components, and we can’t yet estimate memory for active requests.';
	}
	return 'This estimate assumes text requests and all weights on GPU. The recipe may use different settings or more GPUs for throughput.';
}

export function recipeAssumptions({ engine, memory }: ServingRecipe) {
	const layout = memory?.layout;
	let cache =
		'We count BF16 keys and values for the full context. Sliding windows can reduce usage.';
	if (layout?.linear || layout?.window) {
		cache = mixedCacheNote(layout);
	} else if (layout?.hybrid) {
		cache =
			'We count FP8 keys, values and index entries per token, plus recurrent state per request.';
	} else if (layout?.mlaBytesPerTokenPerGpu) {
		cache =
			'Each GPU holds a copy of the compressed BF16 cache, including index storage where applicable.';
	}
	const { note } = engine === 'SGLang' ? ENGINES.sglang : ENGINES.vllm;
	return `We use the published weight size in decimal GB and assume each request fills its context. ${cache} ${note} We show the smallest compatible tensor-parallel layout on one machine, or the largest if none fits. Unpacking weights, images and speculative decoding can require more memory.`;
}
