export const LLAMA_COMMIT = '96585a55b40f7262bffabb0093e13ed3de24f4e7';
export const STEP_FLASH = 'stepfun-ai/Step-3.5-Flash';
export const GGUF_UNAVAILABLE =
	'This checkpoint contains GGUF weights, not the safetensors files expected by the vLLM recipe. No vLLM server was started. Choose llama.cpp for these weights.';

function stepVariant(variant: string, precision: string, shards: number, gpus: number) {
	const repository = `${STEP_FLASH}-GGUF-${precision}`;
	const checkpoint = `${STEP_FLASH}-${variant.toUpperCase()}`;
	return {
		checkpoint,
		gpus,
		id: `llama-cpp-step-3-5-flash-${variant}`,
		precision,
		repository,
		shards,
		source: `https://huggingface.co/${repository}`,
		variant,
	};
}

export const STEP_GGUF = [stepVariant('int4', 'Q4_K_S', 12, 1), stepVariant('int8', 'Q8_0', 22, 2)];

// This repository contains three complete text models alongside separate MTP
// and vision files. Only the named model files can be selected independently.
export const QWEN_GGUF_REPO = 'OpenUncensored/Qwen4-35B-A3B-Uncensored-GGUF';
export const QWEN_GGUF = ['Q4_K_M', 'Q6_K', 'Q8_0'].map((precision) => {
	const revision = '81a0b3d826fcfb27cdc3a04ee91df94218a451d7';
	const file = `Qwen4-35B-A3B-Uncensored-${precision}.gguf`;
	return {
		checkpoint: `${QWEN_GGUF_REPO}-${precision}`,
		file,
		gpus: 1,
		id: `llama-cpp-openuncensored-qwen4-35b-a3b-${precision.toLowerCase().replaceAll('_', '-')}`,
		precision,
		repository: QWEN_GGUF_REPO,
		revision,
		source: `https://huggingface.co/${QWEN_GGUF_REPO}/blob/${revision}/${file}`,
	};
});

export const GGUF_EXAMPLES = [...STEP_GGUF, ...QWEN_GGUF] as const;
export type GgufVariant = (typeof GGUF_EXAMPLES)[number];

const BY_CHECKPOINT = new Map<string, GgufVariant>();
for (const spec of GGUF_EXAMPLES) {
	BY_CHECKPOINT.set(spec.checkpoint.toLowerCase(), spec);
	if ('file' in spec) {
		BY_CHECKPOINT.set(spec.source, spec);
	} else {
		BY_CHECKPOINT.set(spec.repository.toLowerCase(), spec);
	}
}

export function ggufVariant(checkpoint: string) {
	return BY_CHECKPOINT.get(
		checkpoint.startsWith('https:') ? checkpoint : checkpoint.toLowerCase()
	);
}

// A per-file catalog key isn't itself a Hub repository ID.
export function checkpointLabel(checkpoint: string) {
	const variant = ggufVariant(checkpoint);
	return variant && 'file' in variant
		? `${variant.repository} · ${variant.precision}`
		: checkpoint;
}
