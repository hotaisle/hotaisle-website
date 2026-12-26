import glm from '@/data/recipes/glm.json';
import type { FitModel } from '@/lib/fit-models.ts';
import { MI300X_BARE_METAL_CENTS, MI300X_MINIMUM_HOURS, MI300X_VM_CENTS } from '@/lib/pricing.ts';

const GPU_COUNTS = [1, 2, 4, 8] as const;
const GPU_GB = 192;
export const GB = 1_000_000_000;
const VLLM_UTILIZATION = 0.9;
const WORKSPACE_GB = 8;
const SGLANG_STATIC_FRACTION = 0.85;
const BF16_BYTES = 2;
const KV_PAIR = 2;
export const MAX_SEQUENCES = 128;
export const DEFAULT_CONTEXT = 8192;
export const DEFAULT_SEQUENCES = 4;
export const DEFAULT_FIT_SETTINGS = {
	engine: 'vllm',
	precision: 'bf16',
	context: DEFAULT_CONTEXT,
	sequences: DEFAULT_SEQUENCES,
} as const;
export const ENGINES = {
	vllm: {
		name: 'vLLM',
		port: 8000,
		reserve: GPU_GB * (1 - VLLM_UTILIZATION) + WORKSPACE_GB,
		note: `On each GPU we reserve 10% of memory plus ${WORKSPACE_GB} GB for vLLM.`,
		fp8: 'Use a vLLM build with fp8_per_tensor support.',
	},
	sglang: {
		name: 'SGLang',
		port: 30_000,
		reserve: GPU_GB * (1 - SGLANG_STATIC_FRACTION),
		note: 'SGLang allocates 85% of each GPU to weights and KV cache, leaving 15% for other work.',
		fp8: 'Use a ROCm build of SGLang with online FP8 support.',
	},
} as const;

export interface FitSettings {
	context: number;
	engine: keyof typeof ENGINES;
	precision: 'bf16' | 'fp8';
	sequences: number;
}

export function contextOptions(model: FitModel) {
	const options = [
		512, 1024, 2048, 4096, 8192, 16_384, 32_768, 65_536, 131_072, 262_144, 524_288,
	];
	return [...options.filter((size) => size < model.maxContext), model.maxContext];
}

export function parseSettings(
	model: FitModel,
	values: Record<string, unknown>
): FitSettings | null {
	const { context, sequences, precision, engine = 'vllm' } = values;
	if (
		(engine !== 'vllm' && engine !== 'sglang') ||
		typeof context !== 'number' ||
		!contextOptions(model).includes(context) ||
		typeof sequences !== 'number' ||
		!Number.isInteger(sequences) ||
		sequences < 1 ||
		sequences > MAX_SEQUENCES ||
		(precision !== 'bf16' && precision !== 'fp8')
	) {
		return null;
	}
	return { context, sequences, precision, engine };
}

function weightGB(model: FitModel, precision: FitSettings['precision']) {
	if (model.checkpoint) {
		return model.checkpoint.bytes / GB;
	}
	if (precision === 'bf16') {
		return (model.parameters * BF16_BYTES) / GB;
	}
	// Online FP8 quantizes linear weights but keeps embeddings and the output head at BF16.
	const unquantized = model.vocab * model.hidden * (model.tied ? 1 : 2);
	return (model.parameters + unquantized) / GB;
}

function cacheBytesPerRequest(model: FitModel, context: number, gpus: number) {
	const hybrid = model.checkpoint?.hybrid;
	const mlaBytesPerTokenPerGpu = model.checkpoint?.mlaBytesPerTokenPerGpu;
	if (mlaBytesPerTokenPerGpu) {
		return mlaBytesPerTokenPerGpu * context * gpus;
	}
	if (hybrid) {
		// Single-head sparse attention is replicated; recurrent state is split by head.
		return hybrid.bytesPerTokenPerGpu * context * gpus + hybrid.stateBytesPerRequest;
	}
	// Tensor parallelism replicates KV heads when there are fewer of them than GPUs.
	const kvHeads = Math.max(model.kvHeads, gpus);
	return KV_PAIR * BF16_BYTES * model.layers * kvHeads * model.headDim * context;
}

function memoryFor(model: FitModel, settings: FitSettings, gpus: number) {
	const cache = (cacheBytesPerRequest(model, settings.context, gpus) * settings.sequences) / GB;
	const weights = weightGB(model, settings.precision);
	const capacity = gpus * GPU_GB;
	const reserve = gpus * ENGINES[settings.engine].reserve;
	const remaining = capacity - reserve - weights - cache;
	return { weights, cache, capacity, reserve, remaining, gpus };
}

function canShard(model: FitModel, count: number) {
	const hybrid = model.checkpoint?.hybrid;
	return (
		model.heads % count === 0 &&
		(!hybrid || hybrid.stateHeads % count === 0) &&
		(model.kvHeads % count === 0 || count % model.kvHeads === 0)
	);
}

function sglangArgs(model: FitModel, settings: FitSettings, gpus: number) {
	const recipe = model.checkpoint?.sglang;
	const profile = recipe ? glm.profiles[recipe] : undefined;
	return [
		...(profile?.env ?? []),
		'python3 -m sglang.launch_server',
		`--model-path ${model.id}`,
		`--tp-size ${gpus}`,
		`--context-length ${settings.context}`,
		`--max-running-requests ${settings.sequences}`,
		`--mem-fraction-static ${SGLANG_STATIC_FRACTION}`,
		'--kv-cache-dtype bfloat16',
		!recipe && settings.precision === 'fp8' && '--quantization fp8',
		...(profile ? glm.flags : []),
		...(profile?.flags ?? []),
	];
}

function launchCommand(model: FitModel, settings: FitSettings, gpus: number) {
	const { engine, precision } = settings;
	if (
		model.checkpoint &&
		!(model.checkpoint.sglang && engine === 'sglang' && precision === 'fp8' && gpus === 8)
	) {
		return '';
	}
	const args =
		engine === 'sglang'
			? sglangArgs(model, settings, gpus)
			: [
					`vllm serve ${model.id}`,
					precision === 'fp8' && '--quantization fp8_per_tensor',
					`--tensor-parallel-size ${gpus}`,
					`--max-model-len ${settings.context}`,
					`--max-num-seqs ${settings.sequences}`,
					`--gpu-memory-utilization ${VLLM_UTILIZATION.toFixed(2)}`,
				];
	return [
		...args,
		`--revision ${model.revision}`,
		'--load-format safetensors',
		'--dtype bfloat16',
		`--host 127.0.0.1 --port ${ENGINES[engine].port}`,
	]
		.filter(Boolean)
		.join(' \\\n  ');
}

function launchNote(model: FitModel, settings: FitSettings) {
	if (model.checkpoint?.sglang) {
		return glm.note;
	}
	if (settings.precision === 'fp8') {
		return `${ENGINES[settings.engine].fp8} Loading and quantizing the original weights may require extra memory.`;
	}
	return '';
}

export function mi300xRental(gpus: number | null) {
	if (!(GPU_COUNTS.some((size) => size === gpus) && gpus)) {
		return null;
	}
	const bareMetal = gpus === 8;
	const hourly = gpus * (bareMetal ? MI300X_BARE_METAL_CENTS : MI300X_VM_CENTS);
	const terms = bareMetal
		? `Bare metal · ${MI300X_MINIMUM_HOURS}-hour minimum ($${((hourly * MI300X_MINIMUM_HOURS) / 100).toFixed(2)})`
		: 'Virtual machine · Billed by the minute';
	return { rate: `$${(hourly / 100).toFixed(2)}/hr`, terms };
}

// Match the server's IPv4 bind and keep the local check out of HTTP proxies.
export function checkModels(port: number) {
	return `curl --fail --ipv4 --noproxy '*' --connect-timeout 5 --max-time 15 localhost:${port}/v1/models`;
}

export function estimateFit(model: FitModel, settings: FitSettings) {
	const options = GPU_COUNTS.filter((count) => canShard(model, count)).map((count) =>
		memoryFor(model, settings, count)
	);
	// A single GPU is always a valid layout, even when it has insufficient memory.
	const fit = options.find((option) => option.remaining >= 0);
	const memory = fit ?? options.at(-1) ?? memoryFor(model, settings, 1);
	const { gpus } = memory;
	const { name, note, port } = ENGINES[settings.engine];
	const command = fit ? launchCommand(model, settings, gpus) : '';
	return {
		...memory,
		title: fit
			? { label: 'Memory estimate:', gpus }
			: { label: 'No single machine fits', gpus: null },
		...(mi300xRental(fit?.gpus ?? null) ?? {
			rate: '',
			terms: `Largest compatible layout is ${gpus} × MI300X. Try fewer requests or a shorter context.`,
		}),
		engineName: name,
		estimateNote: `This estimates memory, not whether ${name} can run this model on MI300X. We use decimal GB and assume every request fills its context, including output tokens. ${note} Actual usage varies with the workload.`,
		instructions: `Run these over SSH in a ROCm environment with ${name} installed and port ${port} free. Review the model and its license first.`,
		launchNote: launchNote(model, settings),
		command,
		checkCommand: command ? checkModels(port) : '',
	};
}

export type FitEstimate = ReturnType<typeof estimateFit>;

export function formatGB(amount: number) {
	const value = Math.abs(amount);
	return `${value > 0 && value < 0.05 ? '<0.1' : value.toFixed(1)} GB`;
}
