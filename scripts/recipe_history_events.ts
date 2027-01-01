import { z } from 'astro/zod';
import type { FitHistory, HistoryEvent, StreamingPoint } from '@/lib/fit-history.ts';
import { historyDate, requestContext } from '@/lib/fit-history.ts';
import { formatThroughput } from '@/lib/serving-recipes.ts';
import { sampleMedian } from './recipe_comparisons.ts';
import { measuredEnergy } from './recipe_history_energy.ts';
import { selectMeasurements } from './recipe_history_measurements.ts';
import { attachSample } from './recipe_history_samples.ts';
import type {
	HistoryIndex,
	RecipeBatch,
	RecipeRevision,
	RecipeRun,
	RecipeWorkload,
} from './recipe_history_store.ts';
import { fingerprint } from './recipe_history_store.ts';
import { validationResult } from './recipe_validation.ts';

// The archive accepts arbitrary strings and JSON. Only publish known display fields, never
// reason text, launch fragments, source links, evidence, or identifiers from the test harness.
const ENGINES = ['vLLM', 'SGLang', 'PyTorch', 'llama.cpp', 'zml'];
const CHECKPOINT = /^[\w-]+\/[\w-][\w.-]*$/u;
const COMMIT = /^[\da-f]{7,64}$/iu;
const DIGEST = /@sha256:(?<short>[\da-f]{12})[\da-f]{52}\b/u;
const VERSION =
	/^(?:b\d+|v?\d+(?:\.\d+){0,2}(?:rc\d+)?(?:\.post\d+)?(?:\.dev\d+)?(?:\+(?:g[\da-f]+(?:\.rocm\d+)?|rocm\d+))?)$/iu;
const LLAMA_BUILD = /^\d+\.\d+\.\d+-dev \(b\d+, [a-f0-9]{9}\)$/u;
const PATCHED = ' (patched)';
const INDEX_TESTS = new Map([
	['vllm-70294', { component: 'key indexer', project: 'vllm-project/vllm', pr: 70_294 }],
	['vllm-76830', { component: 'cache compression', project: 'vllm-project/vllm', pr: 76_830 }],
	['sglang-61546', { component: 'FP8 index cache', project: 'sgl-project/sglang', pr: 61_546 }],
]);
const AITER_TESTS = new Map([
	['8424', 'unified attention'],
	['9383', 'fused MoE'],
	['9687', 'unified attention'],
	['10225', 'GEMM tuning'],
]);
const PRECISION =
	/^(?:(?:BF|FP|INT|MXFP)\d{1,2}|FP8 \+ BF16 LoRA|NVFP4 \/ MXFP8|Q6_K|Q\d(?:_K_[SML]|_[01]))$/iu;
const ACCELERATOR = /^MI\d{3}X$/u;
const TRITON_MOUNT_FAILURE = 'Triton temporary mount was not executable';
const TRITON_CAPACITY_FAILURE = 'Temporary storage exhausted during kernel compilation';
const INFERENCEX_CACHE_FAILURE =
	'The offline model cache directory was inaccessible to a container with all capabilities dropped. Retried with the same files individually mounted read-only.';
const ENGINE_BLOCKERS = new Map([
	[
		'FASTVIDEO_VSA unavailable on ROCm',
		'FastPAN2 requires a sparse attention backend that vLLM-Omni does not support on ROCm.',
	],
	[
		'FastPAN2 FASTVIDEO_VSA has no ROCm backend (requires CUDA fastvideo-kernel or XPU block_sparse_sdpa)',
		'The required FastVideo sparse attention kernel is unavailable on ROCm.',
	],
	[
		'No registered Omni pipeline for Sophon-Realtime',
		'This vLLM-Omni build does not include the Sophon Realtime pipeline. The upstream recipe requires a separate plugin.',
	],
	['Unregistered Omni pipeline', 'The engine did not register the required Omni pipeline.'],
]);
const TASKS: Record<string, string> = {
	'agentic-coding': 'Agentic coding',
	chat: 'Chat',
	classification: 'Classification',
	completion: 'Completion',
	embedding: 'Embedding',
	'engine readiness': 'Engine readiness',
	'fixed-seq-len': 'Fixed sequence length',
	'image editing': 'Image editing',
	OCR: 'OCR',
	'realtime transcription': 'Real-time transcription',
	rerank: 'Reranking',
	'safety classification': 'Safety classification',
	'speaker diarization': 'Speaker diarization',
	'text-to-audio': 'Text to audio',
	'text-to-image': 'Text to image',
	'text-to-video': 'Text to video',
	'text-to-video with audio': 'Text to video with audio',
	transcription: 'Transcription',
	translation: 'Translation',
	'Checkpoint acquisition': 'Checkpoint acquisition',
	'Required auxiliary checkpoint acquisition': 'Auxiliary checkpoint acquisition',
	'Single-node eligibility': 'Single-node eligibility',
};
const METRICS: Record<string, { label: string; unit: string }> = {
	outputThroughput: { label: 'Output throughput', unit: 'tokens/s' },
	ttft: { label: 'Time to first token', unit: 'ms' },
	renderIncludingLoad: { label: 'Render including load', unit: 's' },
	sampledGpuMemory: { label: 'Sampled GPU memory', unit: 'GiB' },
};
const FLAG = /(?:^|\s)--(?<name>[a-z][a-z-]+)\b(?:[= ](?<value>[\w.][\w.-]*)(?=\s|$))?/gu;
const FLAGS: Record<string, string> = {
	tp: 'tensor parallelism',
	'tp-size': 'tensor parallelism',
	'tensor-parallel-size': 'tensor parallelism',
	ep: 'expert parallelism',
	'ep-size': 'expert parallelism',
	'enable-expert-parallel': 'expert parallelism',
	'chunked-prefill-size': 'chunked prefill',
	'max-prefill-tokens': 'prefill token limit',
	'max-running-requests': 'request limit',
	quantization: 'weight quantization',
	'attention-backend': 'attention backend',
	'moe-backend': 'MoE backend',
	'block-size': 'cache block size',
	'max-model-len': 'context limit',
	'context-length': 'context limit',
	'ctx-size': 'context limit',
	parallel: 'parallel slots',
	'kv-unified': 'unified KV cache',
	'max-num-seqs': 'sequence limit',
	'max-num-batched-tokens': 'batch token limit',
	'enforce-eager': 'eager execution',
	'kv-cache-dtype': 'KV cache precision',
	'enable-prefix-caching': 'prefix caching',
	'gpu-memory-utilization': 'GPU memory target',
	'mem-fraction-static': 'static memory fraction',
	'compilation-config': 'compilation settings',
	'stage-init-timeout': 'stage startup timeout (seconds)',
	'reasoning-parser': 'reasoning parser',
	'reasoning-parser-plugin': 'reasoning parser plugin',
	'tool-call-parser': 'tool call parser',
	'tool-parser-plugin': 'tool parser plugin',
	'load-format': 'weight loading format',
	'disable-cascade-attn': 'cascade attention override',
	'trust-remote-code': 'remote model code',
	'model-loader-extra-config': 'weight loading options',
};
const ENVIRONMENT: Record<string, string> = {
	VLLM_ENGINE_READY_TIMEOUT_S: 'engine startup timeout (seconds)',
	VLLM_ROCM_USE_AITER: 'AITER kernels',
	SGLANG_USE_AITER_UNIFIED_ATTN: 'unified AITER attention',
	VLLM_USE_FASTOKENS: 'Fastokens tokenizer',
	VLLM_ROCM_SHUFFLE_KV_CACHE_LAYOUT: 'KV cache shuffling',
};
const NUMERIC_LIMIT = /^(?:auto|0(?:\.\d{1,4})?|[1-9]\d{0,7})$/u;
const BACKENDS = new Set([
	'aiter',
	'aiter_triton_mxfp4_bf16',
	'dsa',
	'dsv4',
	'flashinfer_cutlass',
	'rocm_aiter_fa',
	'ROCM_AITER_FA',
	'ROCM_AITER_MLA_SPARSE',
	'ROCM_AITER_UNIFIED_ATTN',
	'triton',
	'TRITON_ATTN',
	'TRITON_MLA',
]);
const PRECISIONS = new Set([
	'awq',
	'bfloat16',
	'fp8',
	'fp8_e4m3',
	'fp8_per_channel',
	'int8',
	'mxfp8',
]);
const TOGGLES = new Set([
	FLAGS['enable-expert-parallel'],
	FLAGS['enforce-eager'],
	FLAGS['enable-prefix-caching'],
	FLAGS['kv-unified'],
]);
const ROUTER_FAILURE = 'Missing corrected router overlay or strict checkpoint weight tracking';
const SCHEDULER_TIMEOUT =
	'The test client timed out waiting eight seconds for SGLang scheduler information after the model list responded. Chat and throughput were not tested.';
const REPLAY_FAILURE =
	'Omni replay rejected a changed prechecks.py checksum before container launch';
// These two immutable launchers differ in how vLLM sums partial LoRA results.
// Their arguments live inside the downloaded script, not in the Docker command.
const ATOMIC_LORA = '368be6768c2ef2dc56bbce01da8177e4b0300347b9f44beb180e38e8b135f13a';
const FIXED_ORDER_LORA = 'c9a77e2b952900f6d0fbbb7a6946efa4f29f45f5169719084051a254b1b0b452';
const AUTO_CONTEXT = /(?:^|\s)--max-model-len[= ]auto(?:\s|$)/u;
const list = new Intl.ListFormat('en');

// Only the v1 streaming pass has these sample counts and latency definitions. Zod objects
// strip all undeclared keys, including nested evidence and the server's model identifier.
const STREAM_LOADS = [1, 16, 64];
const STREAM_BATCHES = 3;
const STREAM_OUTPUT = 128;
const gauge = z.int().nonnegative();
const distribution = (sample: z.ZodType<number>) =>
	z
		.object({ count: z.int().positive(), p50: sample, p95: sample, p99: sample })
		.refine(
			({ count, p50, p95, p99 }) =>
				p50 <= p95 &&
				p95 <= p99 &&
				(count > 1 || p50 === p95) &&
				(count >= 20 || p95 === p99)
		);
const latency = distribution(z.number().nonnegative());
const requests = distribution(gauge).nullable();
const share = distribution(z.number().min(0).max(100)).nullable();
const scheduler = z
	.object({
		status: z.enum(['sampled', 'partial', 'unavailable', 'no active requests observed']),
		scrapes: gauge,
		schedulerSlots: z.int().positive().nullable(),
		running: requests,
		peakRunning: gauge.nullable(),
		queued: requests,
		peakQueued: gauge.nullable(),
		activeSharePct: share,
		batchSlotUtilizationPct: share,
	})
	.refine(validScheduler);
const streamingPoint = z
	.object({
		concurrency: z.int().positive(),
		ttftMs: latency.nullable(),
		firstTextMs: latency.nullable(),
		tpotMs: latency.nullable(),
		endToEndMs: latency,
		interTokenMs: latency.nullable(),
		interChunkMs: latency.nullable(),
		tokenResolvedRequests: gauge,
		scheduler,
	})
	.refine(validTimings);
const streamingPass = z.object({
	testedAt: z.iso.datetime().max(30),
	workload: z.literal('streaming-512-in-128-out-v1'),
	seed: z.literal(48),
	inputTokens: z.literal(512),
	outputTokens: z.literal(STREAM_OUTPUT),
	warmupBatches: z.literal(1),
	measuredBatches: z.literal(STREAM_BATCHES),
	percentiles: z.literal('nearest-rank'),
	schedulerPollMs: z.literal(100),
	points: z.array(streamingPoint).length(STREAM_LOADS.length),
});

function validScheduler(sample: StreamingPoint['scheduler']) {
	const { status, scrapes, running, queued, peakRunning, peakQueued, schedulerSlots } = sample;
	const { activeSharePct, batchSlotUtilizationPct: use } = sample;
	if (!running) {
		return (
			status === (scrapes ? 'no active requests observed' : 'unavailable') &&
			peakRunning === null &&
			peakQueued === null &&
			!queued &&
			!activeSharePct &&
			!use
		);
	}
	const { count } = running;
	if (
		!queued ||
		peakRunning === null ||
		peakQueued === null ||
		peakRunning < running.p99 ||
		peakQueued < queued.p99 ||
		count > scrapes ||
		queued.count !== count ||
		activeSharePct?.count !== count ||
		status === 'unavailable' ||
		(status === 'no active requests observed') !== (peakRunning === 0)
	) {
		return false;
	}
	// A busy sample can be queue-only. Never substitute offered concurrency for capacity.
	if (!schedulerSlots || peakRunning > schedulerSlots) {
		return !use;
	}
	return (
		use?.count === count &&
		use.p50 === (100 * running.p50) / schedulerSlots &&
		use.p95 === (100 * running.p95) / schedulerSlots &&
		use.p99 === (100 * running.p99) / schedulerSlots
	);
}

function validTimings(point: StreamingPoint) {
	const total = point.concurrency * STREAM_BATCHES;
	const timed = point.ttftMs?.count ?? 0;
	const decoded = point.tpotMs?.count ?? 0;
	const resolved = point.tokenResolvedRequests;
	const gaps = point.interChunkMs?.count ?? 0;
	const tokenGaps = resolved * (STREAM_OUTPUT - 1);
	// A text-only stream offers no guarantee about chunks per token.
	if (!point.firstTextMs && gaps > total * (STREAM_OUTPUT - 1)) {
		return false;
	}
	return (
		point.endToEndMs.count === total &&
		timed + (point.firstTextMs?.count ?? 0) === total &&
		resolved <= decoded &&
		decoded <= timed &&
		(point.interTokenMs?.count ?? 0) === tokenGaps &&
		tokenGaps + (decoded - resolved) <= gaps
	);
}

function addStreaming(event: HistoryEvent, evidence: RecipeRun['evidence']) {
	const { throughput } = event;
	if (!(throughput && evidence?.streaming)) {
		return;
	}
	const { data } = streamingPass.safeParse(evidence.streaming);
	if (!data) {
		return;
	}
	const { testedAt, schedulerPollMs, points } = data;
	if (
		STREAM_LOADS.every(
			(load) =>
				points.some(({ concurrency }) => concurrency === load) &&
				throughput.some(([count]) => count === load)
		)
	) {
		event.streaming = { testedAt, schedulerPollMs, points };
	}
}

function buildLabel({ engine, launch }: RecipeRevision) {
	const { version, commit, image, patches } = engine;
	const patched = version?.endsWith(PATCHED);
	const build = patched ? version?.slice(0, -PATCHED.length) : version;
	let label: string | undefined;
	if (build && (VERSION.test(build) || LLAMA_BUILD.test(build))) {
		label = build;
	} else if (build && COMMIT.test(build)) {
		label = build.slice(0, 12);
	} else if (commit && COMMIT.test(commit)) {
		label = commit.slice(0, 12);
	} else {
		const source = image ?? launch?.commands?.find((command) => DIGEST.test(command));
		label = source?.match(DIGEST)?.groups?.short;
	}
	return patched || patches?.length ? `${label ?? 'Custom build'}${PATCHED}` : label;
}

function gpuLabel(gpu: RecipeRevision['accelerator']) {
	if (gpu && ACCELERATOR.test(gpu.model)) {
		return `${gpu.count} × ${gpu.model}`;
	}
}

export function publicConfiguration(config: RecipeRevision) {
	const { engine, model, accelerator, kind } = config;
	const cache = config.launch?.settings?.cache;
	const modelScope =
		cache &&
		typeof cache === 'object' &&
		!Array.isArray(cache) &&
		cache.provider === 'modelscope' &&
		cache.checkpoint === model.checkpoint &&
		cache.revision === model.revision;
	const precision =
		model.precision && PRECISION.test(model.precision) ? model.precision : undefined;
	const format =
		model.format === 'GGUF' || model.format === 'safetensors' ? model.format : undefined;
	return {
		kind,
		engine: ENGINES.includes(engine.id) ? engine.id : 'Other engine',
		build: buildLabel(config),
		checkpoint: CHECKPOINT.test(model.checkpoint) ? model.checkpoint : 'Unknown checkpoint',
		revision: COMMIT.test(model.revision) ? model.revision : 'Unpinned',
		modelScope: modelScope ? (true as const) : undefined,
		precision: format && precision ? `${format} ${precision}` : (format ?? precision),
		gpu: gpuLabel(accelerator),
	};
}

function launchFlags({ launch }: RecipeRevision) {
	const flags = new Map<string, string>();
	const text = launch?.argv?.join(' ') ?? launch?.commands?.join('\n') ?? '';
	for (const { groups } of text.matchAll(FLAG)) {
		if (groups && Object.hasOwn(FLAGS, groups.name)) {
			flags.set(FLAGS[groups.name], groups.value || 'enabled');
		}
	}
	for (const [key, label] of Object.entries(ENVIRONMENT)) {
		const value = launch?.environment?.[key];
		if (value !== undefined) {
			flags.set(label, value);
		}
	}
	return flags;
}

function flagChange(label: string, from?: string, to?: string) {
	if (to === undefined) {
		return `${label} (removed)`;
	}
	if (!NUMERIC_LIMIT.test(to)) {
		return label;
	}
	const before = from && NUMERIC_LIMIT.test(from) ? `${from} → ` : '';
	return `${label} (${before}${to})`;
}

function configurationChange(previous: RecipeRevision, next: RecipeRevision) {
	const before = publicConfiguration(previous);
	const after = publicConfiguration(next);
	const changes: string[] = [];
	for (const field of ['engine', 'gpu', 'build', 'checkpoint', 'precision'] as const) {
		if (before[field] !== after[field]) {
			changes.push(`${before[field] ?? 'unspecified'} → ${after[field] ?? 'unspecified'}`);
		}
	}
	const { checkpoint, revision, modelScope } = before;
	const previousWeights =
		revision === after.revision ? undefined : { checkpoint, revision, modelScope };
	if (previousWeights) {
		changes.push('Changed the model weights');
	}
	if (
		before.build === after.build &&
		(previous.engine.patches || next.engine.patches) &&
		fingerprint(previous.engine.patches ?? []) !== fingerprint(next.engine.patches ?? [])
	) {
		changes.push('Changed the engine patches');
	}
	const oldFlags = launchFlags(previous);
	const newFlags = launchFlags(next);
	const changed: string[] = [];
	for (const label of new Set([...oldFlags.keys(), ...newFlags.keys()])) {
		const from = oldFlags.get(label);
		const to = newFlags.get(label);
		if (from !== to) {
			changed.push(flagChange(label, from, to));
		}
	}
	if (changed.length) {
		changes.push(`Updated ${list.format(changed)}`);
	}
	return changes.length ? { detail: `${changes.join('. ')}.`, previousWeights } : undefined;
}

function positiveInteger(value: unknown): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function workloadLabel({ task, parameters }: RecipeWorkload) {
	const parts = [Object.hasOwn(TASKS, task) ? TASKS[task] : 'Custom workload'];
	const { inputTokens, inputTokensMin, inputTokensMax, outputTokens, measuredBatches } =
		parameters;
	const min = inputTokens ?? inputTokensMin;
	const max = inputTokens ?? inputTokensMax;
	if (positiveInteger(min) && positiveInteger(max) && min <= max) {
		if (positiveInteger(outputTokens)) {
			parts.push(requestContext(min, outputTokens, max));
		} else {
			const range = min === max ? min : `${min}–${max}`;
			parts.push(`${range} input tokens`);
		}
	} else if (positiveInteger(outputTokens)) {
		parts.push(`${outputTokens} output tokens`);
	}
	if (parameters.statistic === 'median' && positiveInteger(measuredBatches)) {
		parts.push(`median of ${measuredBatches} batches`);
	}
	return parts.join(' · ');
}

export function metricLabel({ name, unit }: { name: string; unit: string }) {
	const metric = METRICS[name];
	return metric?.unit === unit ? metric.label : undefined;
}

function addMeasurements(event: HistoryEvent, run: RecipeRun, count: number) {
	let metricIndex = 0;
	for (const point of run.metrics) {
		const label = metricLabel(point);
		if (!label) {
			continue;
		}
		const { name, unit, value, concurrency } = point;
		const formatted = formatThroughput(sampleMedian(point, count) ?? value);
		if (name === 'outputThroughput' && concurrency !== undefined) {
			event.throughput ??= [];
			event.throughput.push([concurrency, formatted]);
			continue;
		}
		const load = concurrency ? ` at concurrency ${concurrency}` : '';
		if (event.validation) {
			event.validation.facts.splice(metricIndex, 0, [
				`${label}${load}`,
				`${formatted} ${unit}`,
			]);
			metricIndex += 1;
			continue;
		}
		event.metrics ??= [];
		event.metrics.push(`${label}: ${formatted} ${unit}${load}`);
	}
}

// Classify only recorded blockers. A load error alone doesn't establish incompatibility.
function blocker(run: RecipeRun, workload: RecipeWorkload, model: RecipeRevision['model']) {
	const { evidence, reason } = run;
	const phase = evidence?.phase ?? workload.parameters.phase;
	if (phase === 'single-node-policy') {
		return 'multiNode';
	}
	if (phase === 'checkpoint-prefetch' || phase === 'auxiliary-prefetch') {
		if (model.format === 'GGUF' && evidence?.gguf) {
			return 'unsupported';
		}
		if (evidence?.httpStatus === 401 || evidence?.httpStatus === 403) {
			return 'access';
		}
		if (evidence?.httpStatus === 404) {
			return 'missing';
		}
	}
	if (reason && ENGINE_BLOCKERS.has(reason)) {
		return 'unsupported';
	}
}

function failureDetail({ reason, evidence }: RecipeRun) {
	const unsupported = reason && ENGINE_BLOCKERS.get(reason);
	if (unsupported) {
		return unsupported;
	}
	switch (reason) {
		case TRITON_CAPACITY_FAILURE:
			return 'Triton loaded its kernel after we enabled execution in /tmp, but the 1 GiB temporary volume filled up on the next token.';
		case TRITON_MOUNT_FAILURE:
			return 'All eight GPUs loaded their layers, but Docker blocked Triton from loading its compiled kernel in /tmp.';
		case INFERENCEX_CACHE_FAILURE:
			return 'The container could not read the model cache. The engine did not start.';
		case 'Out of memory':
			return 'Ran out of memory.';
		case 'Insufficient KV cache capacity':
			return 'Not enough memory for the KV cache.';
		case 'GPU kernel launch exceeded device resources':
			return evidence?.phase === 'loading'
				? 'A GPU kernel exceeded the device’s resource limit while loading the model. No throughput was measured.'
				: 'A GPU kernel exceeded the device’s resource limit.';
		case 'Timed out':
			return 'The test timed out.';
		case SCHEDULER_TIMEOUT:
			return 'SGLang listed the model, but the scheduler check timed out after 8 seconds. No prompts were sent.';
		case 'Engine rejected launch arguments':
			return 'The engine rejected the launch options.';
		case ROUTER_FAILURE:
			return 'The test could not verify the router fix and checkpoint weights.';
		default:
			break;
	}
	switch (evidence?.phase) {
		case 'checking-aiter':
			return 'The additional AITER validation failed.';
		case 'launching':
			return 'The container could not start.';
		case 'loading':
			return 'The engine failed while loading the model.';
		case 'startup-timeout':
			if (evidence.deadlineSeconds === 600) {
				return 'The engine did not register with the vLLM frontend within 10 minutes. No prompts were sent.';
			}
			return 'The model loaded, but its API was not ready within one hour. No prompts were sent.';
		case 'activation':
			return 'The adapter failed activation checks. No throughput was measured.';
		case 'readiness-probe':
			return 'The test client tried to connect before the model API was ready. No prompts were sent.';
		case 'inference':
			return 'The inference check failed.';
		case 'audio-probe':
			return 'The model loaded, but the benchmark could not read the audio file. No transcription was verified.';
		case 'stream-accounting':
			return 'Throughput was measured, but the streamed token count did not match the final usage report. Timing results are incomplete.';
		case 'offload-validation':
			return 'The model loaded, but the log did not confirm GPU layer placement. No prompts were sent.';
		default:
			return 'The test did not pass.';
	}
}

function downloadFailure({ evidence, reason }: RecipeRun, auxiliary: boolean) {
	const code = evidence?.httpStatus;
	if (code === 404) {
		return 'Hugging Face could not find the repository with the supplied access (HTTP 404). No launch was attempted.';
	}
	if (code === 403 && evidence?.authenticated && reason === 'GatedRepo') {
		const checkpoint = evidenceField(evidence.auxiliary, 'checkpoint');
		const dependency =
			checkpoint === 'nvidia/Cosmos-1.0-Guardrail'
				? `the required ${checkpoint} model`
				: 'the checkpoint';
		return `Hugging Face requires approval for ${dependency} (HTTP 403). No launch was attempted.`;
	}
	const denied = code === 401 || code === 403 ? ` (access denied, HTTP ${code})` : '';
	const subject = auxiliary ? 'A required auxiliary model' : 'The checkpoint';
	return `${subject} could not be downloaded${denied}. No launch was attempted.`;
}

function preflight(run: RecipeRun, workload: RecipeWorkload, model: RecipeRevision['model']) {
	const { evidence } = run;
	const phase = evidence?.phase ?? workload.parameters.phase;
	if (phase === 'single-node-policy') {
		const nodes = evidence?.plannedNodes;
		const required = positiveInteger(nodes) ? `${nodes} nodes` : 'multiple nodes';
		return `Requires ${required}. The test was limited to one node, so no launch was attempted.`;
	}
	if (phase === 'checkpoint-prefetch' || phase === 'auxiliary-prefetch') {
		if (model.format === 'GGUF' && evidence?.gguf) {
			return 'The reviewed recipe does not support these GGUF weights. No launch was attempted.';
		}
		return downloadFailure(run, phase === 'auxiliary-prefetch');
	}
	if (
		evidence?.prelaunch ||
		evidence?.launched === false ||
		workload.parameters.launch === false
	) {
		switch (phase) {
			case 'auxiliary-inventory':
				return 'The benchmark tool expected a file count but received a list of files. The model did not start.';
			case 'view-identity':
				return 'The benchmark tool rejected a different temporary path for the media files. The model did not start.';
			case 'processor-view':
				return 'The benchmark tool rejected a different temporary directory for the model’s visual processor. The model did not start.';
			case 'legacy-binding':
				return 'The benchmark tool rejected changes to the network port and model cache path. The model did not start.';
			default:
				return 'A prerequisite was not met. No launch was attempted.';
		}
	}
	if (run.status === 'skipped') {
		return 'Skipped without a test result.';
	}
}

function addContext(event: HistoryEvent, config: RecipeRevision, evidence: RecipeRun['evidence']) {
	const init = evidence?.engineInitialization;
	if (
		init &&
		typeof init === 'object' &&
		!Array.isArray(init) &&
		positiveInteger(init.resolvedMaxModelLen)
	) {
		const limit = init.resolvedMaxModelLen;
		if (event.engine === 'llama.cpp') {
			// llama-server reports a total pool, not a per-request window.
			const slots = Number(launchFlags(config).get('parallel slots'));
			if (Number.isSafeInteger(slots) && slots > 1) {
				event.detail = `${limit.toLocaleString('en-US')} context tokens shared across ${slots} slots.`;
				return;
			}
		}
		event.context = limit;
		return;
	}
	const { argv, commands } = config.launch ?? {};
	if (
		AUTO_CONTEXT.test(argv?.join(' ') ?? '') ||
		commands?.some((line) => AUTO_CONTEXT.test(line))
	) {
		event.detail = 'Automatic context; the resolved limit was not recorded.';
	}
}

function runEvent(config: RecipeRevision, run: RecipeRun, workload: RecipeWorkload): HistoryEvent {
	const { status } = run;
	const event: HistoryEvent = {
		...publicConfiguration(config),
		at: run.testedAt,
		gpu: gpuLabel(run.system.accelerator),
		status,
		workload: workloadLabel(workload),
		supplemental: run.supplemental,
	};
	if (status !== 'passed') {
		const detail = preflight(run, workload, config.model);
		event.blocker = blocker(run, workload, config.model);
		if (detail && status === 'failed') {
			event.status = 'unavailable';
		}
		if (run.reason === SCHEDULER_TIMEOUT) {
			event.workload = 'Scheduler readiness';
		}
		event.detail = detail || failureDetail(run);
		return event;
	}
	addContext(event, config, run.evidence);
	event.validation = validationResult(run.evidence, TASKS);
	addMeasurements(event, run, Number(workload.parameters.measuredBatches));
	if (event.throughput) {
		event.bareMetal = run.system.bareMetal;
		event.energy = measuredEnergy(run, workload);
	}
	addStreaming(event, run.evidence);
	return event;
}

// A display label can hide a different tuning arm or workload. Compare the actual launch
// privately, allowing the pinned weights and container build to change across measurements.
function measurementConfiguration({ engine, launch, model }: RecipeRevision, run: RecipeRun) {
	const unpin = (arg: string) =>
		arg
			.replace(/(?::[\w.-]+)?@sha256:[\da-f]{64}\b/gu, '@build')
			.replaceAll(model.revision, '@revision');
	const cache = launch?.settings?.cache;
	const modelCache =
		cache &&
		typeof cache === 'object' &&
		!Array.isArray(cache) &&
		cache.checkpoint === model.checkpoint &&
		cache.revision === model.revision;
	return fingerprint({
		workload: run.workloadId,
		nodes: run.system.nodes,
		host: run.system.hardware?.hostId,
		memory: run.system.hostMemoryGiB,
		artifacts: model.artifacts,
		format: model.format,
		precision: model.precision,
		patches: engine.patches,
		launch: launch && {
			...launch,
			argv: launch.argv?.map(unpin),
			commands: launch.commands?.map(unpin),
			settings: modelCache ? { ...launch.settings, cache: cache.provider } : launch.settings,
		},
	});
}

// Only the exact promoted launch can inherit a precision absent from its archived metadata.
function promotedPrecision(history: HistoryIndex, config: RecipeRevision, current?: RecipeRun) {
	if (config.model.precision || config.id !== current?.revisionId) {
		return;
	}
	const catalog = history.current.get(config.recipeId);
	return catalog && publicConfiguration(catalog).precision;
}

function evidenceField(value: unknown, key: string): unknown {
	if (value && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, key)) {
		return Reflect.get(value, key);
	}
}

// Publish reviewed descriptions only, never raw experiment names, paths or flags.
function indexTest(pins: unknown) {
	const index = evidenceField(pins, 'indexOverlay');
	const profile = evidenceField(index, 'profile');
	const patch = typeof profile === 'string' && INDEX_TESTS.get(profile);
	const arm = evidenceField(index, 'arm');
	if (!patch || (arm !== 'control' && arm !== profile)) {
		return;
	}
	return { patch, control: arm === 'control' };
}

function patchAgainstOriginal(config: RecipeRevision, current?: RecipeRevision) {
	const test = indexTest(config.launch?.settings?.pins);
	const { image, patches } = config.engine;
	// Only describe the published implementation as original for the same unpatched image.
	if (
		test &&
		!test.control &&
		patches?.length &&
		image &&
		!current?.engine.patches?.length &&
		current?.launch?.commands?.some((command) => command.includes(image))
	) {
		return test.patch;
	}
}

function experimentLabel(pins: unknown) {
	const test = indexTest(pins);
	if (test) {
		const { component } = test.patch;
		return test.control ? `Control: original ${component}` : `Patched ${component}`;
	}
	const pair = evidenceField(pins, 'aiterPair');
	const pr = evidenceField(pair, 'pr');
	const operation = typeof pr === 'string' && AITER_TESTS.get(pr);
	if (operation) {
		const arm = evidenceField(pair, 'arm');
		if (arm === 'control' || arm === 'treatment') {
			const version = arm === 'control' ? 'Control' : 'Patch';
			return `${version}: AITER ${operation} (#${pr})`;
		}
	}
}

// Project only reviewed names and values, never the original command or arbitrary arguments.
function configurationSettings(config: RecipeRevision, event: HistoryEvent) {
	const settings = [event.engine];
	if (event.gpu) {
		settings.push(event.gpu);
	}
	if (event.bareMetal !== undefined) {
		settings.push(event.bareMetal ? 'Bare metal' : 'VM');
	}
	const pins = config.launch?.settings?.pins;
	const index = indexTest(pins);
	if (index?.control === false) {
		settings.push(`${event.engine} PR #${index.patch.pr}`);
	}
	if (evidenceField(evidenceField(pins, 'tuning'), 'pr') === '9534') {
		settings.push('AITER PR #9534');
	}
	for (const [label, value] of launchFlags(config)) {
		const setting = publicLaunchValue(label, value);
		if (setting) {
			const name = `${label[0].toUpperCase()}${label.slice(1)}`;
			settings.push(`${name}: ${setting}`);
		}
	}
	return settings;
}

function publicLaunchValue(label: string, value: string) {
	if (label === ENVIRONMENT.VLLM_ENGINE_READY_TIMEOUT_S) {
		return;
	}
	if (label === ENVIRONMENT.VLLM_ROCM_USE_AITER && (value === '1' || value === '0')) {
		return value === '1' ? 'enabled' : 'disabled';
	}
	const backend = label === FLAGS['attention-backend'] || label === FLAGS['moe-backend'];
	const precision = label === FLAGS.quantization || label === FLAGS['kv-cache-dtype'];
	if (
		NUMERIC_LIMIT.test(value) ||
		(backend && BACKENDS.has(value)) ||
		(precision && PRECISIONS.has(value)) ||
		(value === 'enabled' && TOGGLES.has(label))
	) {
		return value;
	}
}

function configurationLabel({ launch }: RecipeRevision) {
	const pins = launch?.settings?.pins;
	const experiment = experimentLabel(pins);
	if (experiment) {
		return experiment;
	}
	if (evidenceField(pins, 'portable')) {
		return 'Portable launcher';
	}
	if (evidenceField(pins, 'groupedTopk')) {
		return 'Patched grouped top-k routing';
	}
	if (evidenceField(pins, 'tuning')) {
		return 'Tuned MoE kernels';
	}
	if (launch?.environment?.SGLANG_ENABLE_WAR_BARRIER === '1') {
		return 'Write-after-read barrier enabled';
	}
	const argv = launch?.argv;
	const backend = argv?.indexOf('--attention-backend') ?? -1;
	if (argv && backend >= 0) {
		switch (argv[backend + 1]) {
			case 'aiter':
				return 'AITER attention';
			case 'triton':
				return 'Triton attention';
			default:
				return;
		}
	}
}

function startupRetry(before: unknown, after: unknown) {
	if (positiveInteger(before) && positiveInteger(after) && after > before) {
		const minutes = before % 60 === 0 && after % 60 === 0;
		const limit = minutes
			? `${before / 60} to ${after / 60} minutes`
			: `${before} to ${after} seconds`;
		return `After startup timed out, we raised the time limit from ${limit}. The API was ready on retry.`;
	}
}

function retryDetail(
	failed: RecipeRun,
	run: RecipeRun,
	config: RecipeRevision,
	event: HistoryEvent
) {
	const { evidence } = run;
	const phase = failed.evidence?.phase;
	if (
		failed.reason === SCHEDULER_TIMEOUT &&
		evidence?.retryOf === failed.id &&
		evidence.schedulerAfterChat === true
	) {
		return 'We waited for a chat response before checking the scheduler. The same launch then passed.';
	}
	if (
		phase === 'activation' &&
		failed.evidence?.launcherSha256 === ATOMIC_LORA &&
		evidence?.launcherSha256 === FIXED_ORDER_LORA
	) {
		return 'Identical requests gave different token probabilities. We changed vLLM to sum LoRA results in a fixed order. The probabilities then matched across repeated requests.';
	}
	if (phase === 'readiness-probe' && evidence?.readinessAfterWarmup === true) {
		return 'We waited for SGLang to finish warming up before checking the API. The same launch then passed.';
	}
	if (phase === 'startup-timeout') {
		return startupRetry(failed.evidence?.deadlineSeconds, evidence?.readinessTimeoutSeconds);
	}
	if (
		phase === 'legacy-binding' &&
		evidenceField(evidence?.launch, 'legacyBindingNormalized') === true
	) {
		return 'We adjusted the replay check to allow a different network port and model cache path. The same recipe then passed.';
	}
	if (phase === 'offload-validation') {
		const layers = evidenceField(evidence?.engineInitialization, 'offloadedLayers');
		if (
			positiveInteger(layers) &&
			layers === evidenceField(evidence?.engineInitialization, 'totalLayers')
		) {
			return `We verified that all ${layers} layers were on the GPUs before testing inference. The earlier run did not report layer placement.`;
		}
	}
	if (phase === 'stream-accounting' && event.streaming && failed.revisionId === config.id) {
		return 'We repeated the streaming test without changing the recipe. The streamed token counts matched the final usage report this time.';
	}
	return modelRetryDetail(failed, evidence, config);
}

function modelRetryDetail(
	failed: RecipeRun,
	evidence: RecipeRun['evidence'],
	config: RecipeRevision
) {
	if (failed.reason === REPLAY_FAILURE && evidenceField(evidence?.probe, 'validated') === true) {
		return 'The first replay stopped because a preflight script had changed. The retry passed the preflight checks and verified the model’s output.';
	}
	if (
		failed.reason === 'Qwen4 tokenizer requires native chat encoding' &&
		evidence?.nativeTokenizer
	) {
		return 'We used Qwen4’s native tokenizer to encode chat messages and verified the responses.';
	}
	if (failed.reason === INFERENCEX_CACHE_FAILURE) {
		return 'The retry mounted the weight files individually, read-only, instead of mounting the cache directory.';
	}
	if (failed.reason === TRITON_CAPACITY_FAILURE && evidence?.fullSnapshot === false) {
		return 'We raised the temporary storage limit to 32 GiB. Eight GPUs generated one token with the required weights loaded on demand, without a full download.';
	}
	const argv = config.launch?.argv;
	if (failed.reason === 'Missing Nemotron parser' && argv?.includes('nemotron_v3')) {
		return 'We replaced the missing reasoning parser plugin with the built-in Nemotron V3 parser.';
	}
	if (
		(failed.reason === ROUTER_FAILURE ||
			failed.reason === 'Router correction bias was not initialized from the checkpoint') &&
		config.engine.patches?.some((patch) => patch.startsWith('router_laguna.py ')) &&
		argv?.includes('{"enable_weights_track":true}')
	) {
		return 'We patched the router to load its correction bias from the checkpoint and enabled tracking to verify that the weights loaded.';
	}
}

function precedingFailure(
	failed: RecipeRun | undefined,
	run: RecipeRun,
	config: RecipeRevision,
	history: HistoryIndex
) {
	if (
		!failed ||
		Date.parse(failed.testedAt) >= Date.parse(run.testedAt) ||
		(run.evidence?.retryOf !== undefined && run.evidence.retryOf !== failed.id)
	) {
		return;
	}
	const previous = history.revisions.get(failed.revisionId);
	if (
		previous?.model.checkpoint !== config.model.checkpoint ||
		previous.engine.id !== config.engine.id
	) {
		return;
	}
	// A successful benchmark also demonstrates startup, but doesn't prove that an
	// unrelated task (e.g. transcription instead of chat) was fixed.
	const task = history.workloads.get(failed.workloadId)?.task;
	if (
		failed.workloadId === run.workloadId ||
		task === 'engine readiness' ||
		failed.evidence?.phase === 'offload-validation'
	) {
		return previous;
	}
	if (
		task === 'chat' &&
		(evidenceField(run.evidence?.probe, 'task') === task ||
			evidenceField(run.evidence?.validation, 'kind') === task)
	) {
		return previous;
	}
}

interface Promotion {
	event: HistoryEvent;
	recovered: boolean;
}

function addRecovery(
	attempts: Map<string, RecipeRun>,
	history: HistoryIndex,
	config: RecipeRevision,
	run: RecipeRun,
	event: HistoryEvent
) {
	if (run.supplemental || run.comparison || run.status === 'skipped') {
		return;
	}
	const { recipeId } = config;
	if (run.status === 'failed') {
		attempts.set(recipeId, run);
		return;
	}
	const failed = attempts.get(recipeId);
	attempts.delete(recipeId);
	const previous = precedingFailure(failed, run, config, history);
	if (!(failed && previous)) {
		return;
	}
	let detail = retryDetail(failed, run, config, event);
	if (!detail) {
		const changes = configurationChange(previous, config);
		if (changes) {
			detail = `Changes since the failed run: ${changes.detail}`;
			event.previousWeights = changes.previousWeights;
		} else if (previous.id === config.id) {
			detail = 'The same recipe passed on retry. No launch settings changed.';
		} else {
			detail = 'The next run passed. No specific fix was recorded.';
		}
	}
	event.detail = event.detail ? `${detail} ${event.detail}` : detail;
	return true;
}

type ReviewedExperiments = ReadonlyMap<string, { run: RecipeRun }>;

function assignConfiguration(
	configurations: Map<FitHistory, Map<string, number>>,
	entry: FitHistory,
	config: RecipeRevision,
	run: RecipeRun,
	event: HistoryEvent
) {
	const labels = configurations.get(entry) ?? new Map<string, number>();
	const key = measurementConfiguration(config, run);
	let number = labels.get(key);
	if (!number) {
		number = labels.size + 1;
		labels.set(key, number);
		configurations.set(entry, labels);
		entry.configurations ??= {};
		entry.configurations[number] = configurationSettings(config, event);
	}
	event.configuration = number;
	event.configurationLabel = configurationLabel(config);
}

function launchEvent(
	launches: Map<string, HistoryEvent>,
	history: HistoryIndex,
	config: RecipeRevision,
	run: RecipeRun,
	workload: RecipeWorkload,
	workloadIds: Map<string, string>
) {
	if (attachSample(launches, history, run, workload)) {
		return;
	}
	const event = runEvent(config, run, workload);
	if (run.status === 'passed') {
		const id = workloadIds.get(workload.id) ?? fingerprint(workload.id).slice(0, 16);
		workloadIds.set(workload.id, id);
		event.workloadId = id;
	}
	if (!run.supplemental && event.validation) {
		launches.set(run.id, event);
	}
	return event;
}

function runContext(
	history: HistoryIndex,
	output: Map<string, FitHistory>,
	run: RecipeRun
): { config: RecipeRevision; workload: RecipeWorkload; entry: FitHistory } | undefined {
	const config = history.revisions.get(run.revisionId);
	const workload = history.workloads.get(run.workloadId);
	if (config && workload) {
		const entry = output.get(config.recipeId);
		if (entry) {
			return { config, workload, entry };
		}
	}
}

function addRuns(
	output: Map<string, FitHistory>,
	history: HistoryIndex,
	eligible: Set<string>,
	experiments: ReviewedExperiments
) {
	const tested = new Set<string>();
	const measurements = selectMeasurements(history, eligible);
	const workloadIds = new Map<string, string>();
	const current = new Map<string, Promotion>();
	const attempts = new Map<string, RecipeRun>();
	const recovered = new Set<string>();
	const configurations = new Map<FitHistory, Map<string, number>>();
	const launches = new Map<string, HistoryEvent>();
	// Backfilled attempts can arrive after the successful measurement.
	const runs = Array.from(history.runs.values()).sort(
		(a, b) => Date.parse(a.testedAt) - Date.parse(b.testedAt)
	);
	for (const run of runs) {
		const context = runContext(history, output, run);
		if (!context) {
			continue;
		}
		const { config, workload, entry } = context;
		tested.add(config.id);
		const event = launchEvent(launches, history, config, run, workload, workloadIds);
		if (!event) {
			continue;
		}
		if (addRecovery(attempts, history, config, run, event)) {
			recovered.add(config.id);
		}
		const promoted = experiments.get(entry.selection);
		const selected = promoted ? undefined : measurements.get(config.recipeId);
		if (run === promoted?.run) {
			event.status = 'current';
			event.measuredAt = event.at;
		}
		if (event.throughput && !run.supplemental) {
			event.precision ??= promotedPrecision(history, config, selected?.current);
			assignConfiguration(configurations, entry, config, run, event);
		}
		if (run === selected?.current) {
			current.set(config.recipeId, { event, recovered: recovered.has(config.id) });
			continue;
		}
		if (run === selected?.latest) {
			event.latestExperiment = true;
			event.indexPatch = patchAgainstOriginal(config, history.current.get(config.recipeId));
		}
		entry.events.push(event);
	}
	return { tested, current };
}

function catalogEvent(
	config: RecipeRevision,
	at: string,
	active: Map<string, RecipeRevision>,
	history: HistoryIndex,
	replaced: boolean,
	measurement?: Promotion
): HistoryEvent {
	const previous = active.get(config.recipeId);
	active.set(config.recipeId, config);
	const current = !replaced && history.current.get(config.recipeId)?.id === config.id;
	const result = current ? measurement?.event : undefined;
	// Use one baseline: the failed run for a retry, otherwise the last published recipe.
	const change =
		previous && !(current && measurement?.recovered)
			? configurationChange(previous, config)
			: undefined;
	return {
		...publicConfiguration(config),
		at,
		status: current ? 'current' : 'previous',
		measuredAt: result?.at,
		configuration: result?.configuration,
		configurationLabel: result?.configurationLabel,
		bareMetal: result?.bareMetal,
		energy: result?.energy,
		throughput: result?.throughput,
		streaming: result?.streaming,
		workload: result?.workload,
		workloadId: result?.workloadId,
		context: result?.context,
		metrics: result?.metrics,
		validation: result?.validation,
		sample: result?.sample,
		previousWeights: change?.previousWeights ?? result?.previousWeights,
		detail: [change?.detail, result?.detail].filter(Boolean).join(' ') || undefined,
	};
}

export function addHistoryEvents(
	output: Map<string, FitHistory>,
	batches: readonly RecipeBatch[],
	history: HistoryIndex,
	eligible: Set<string>,
	experiments: ReviewedExperiments = new Map()
) {
	const active = new Map<string, RecipeRevision>();
	const { tested, current } = addRuns(output, history, eligible, experiments);
	for (const { recordedAt: at, retired, revisions } of batches) {
		for (const id of retired) {
			const config = active.get(id);
			if (config) {
				output
					.get(id)
					?.events.push({ ...publicConfiguration(config), at, status: 'retired' });
				active.delete(id);
			}
		}
		for (const config of revisions) {
			const entry = output.get(config.recipeId);
			if (!entry) {
				continue;
			}
			const { events, selection } = entry;
			if (config.kind === 'catalog') {
				const event = catalogEvent(
					config,
					at,
					active,
					history,
					experiments.has(selection),
					current.get(config.recipeId)
				);
				events.push(event);
			} else if (
				!tested.has(config.id) &&
				config.launch?.settings?.syntheticAcceptanceLength === undefined
			) {
				// An unrun synthetic benchmark profile is a plan, not another recipe.
				events.push({ ...publicConfiguration(config), at, status: 'untested' });
			}
		}
	}
	for (const { events } of output.values()) {
		events.sort((a, b) => Date.parse(historyDate(b)) - Date.parse(historyDate(a)));
	}
}
