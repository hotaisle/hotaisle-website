import type { ValidationResult } from '@/lib/fit-history.ts';
import type { RecipeRun } from './recipe_history_store.ts';

const ENDPOINTS = new Set([
	'/v1/chat/completions',
	'/v1/completions',
	'/v1/audio/speech',
	'/v1/audio/transcriptions',
	'/v1/embeddings',
	'/v1/rerank',
	'/v1/images/edits',
	'/v1/images/generations',
	'/v1/realtime',
	'/v1/systemone',
	'/v1/videos/sync',
]);
const CODECS = new Map([
	['png', 'PNG'],
	['h264', 'H.264'],
	['aac', 'AAC'],
	['pcm_s16le', 'PCM 16-bit'],
]);
const CHAT_CHECKS = new Map([
	['arithmetic', 'Arithmetic'],
	['geography', 'Geography'],
]);
const CHAT_TASKS = new Map([
	['chat', 'Chat'],
	['lora-and-chat', 'LoRA activation and chat'],
	['glm-prefix-and-chat', 'Prefix caching and chat'],
]);
const NUMERIC_CONTROLS = new Map([
	['num_inference_steps', 'Steps'],
	['guidance_scale', 'Guidance'],
	['true_cfg_scale', 'True CFG'],
	['seed', 'Seed'],
	['flow_shift', 'Flow shift'],
	['duration_seconds', 'Requested seconds'],
]);
const FORMAT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });
const RATE = /^\d{4,6}$/u;
const VOICES = new Set(['Base', 'CustomVoice', 'VoiceDesign']);
type Fields = Record<string, unknown>;
type Facts = ValidationResult['facts'];

function record(value: unknown): value is Fields {
	return !!value && typeof value === 'object' && !Array.isArray(value);
}

function numeric(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function measure(facts: Facts, name: string, value: unknown, unit = '') {
	if (numeric(value)) {
		facts.push([name, `${FORMAT.format(value)}${unit}`]);
	}
}

function usage(facts: Facts, counts: unknown) {
	if (!record(counts)) {
		return;
	}
	measure(facts, 'Input tokens', counts.prompt_tokens ?? counts.input_tokens);
	measure(facts, 'Output tokens', counts.completion_tokens ?? counts.output_tokens);
	measure(facts, 'Reasoning tokens', counts.reasoning_tokens);
	measure(facts, 'Input audio', counts.seconds, ' s');
}

function media(facts: Facts, probe: Fields) {
	const streams = Array.isArray(probe.streams) ? probe.streams.filter(record) : [];
	const video = streams.find((s) => s.codec_type === 'video');
	const audio = streams.find((s) => s.codec_type === 'audio');
	const width = probe.width ?? video?.width;
	const height = probe.height ?? video?.height;
	if (numeric(width) && numeric(height)) {
		facts.push(['Resolution', `${width} × ${height}`]);
	}
	if (probe.decoded_frames !== 1) {
		measure(facts, 'Frames', probe.decoded_frames);
	}
	if (record(probe.controls)) {
		measure(facts, 'Frame rate', probe.controls.fps, ' fps');
	}
	measure(facts, 'Output audio', probe.audio_seconds, ' s');
	const rate = audio?.sample_rate;
	measure(
		facts,
		'Sample rate',
		probe.sampleRate ??
			(typeof rate === 'string' && RATE.test(rate) ? Number(rate) : undefined),
		' Hz'
	);
	measure(facts, 'Channels', probe.channels ?? audio?.channels);
	measure(facts, 'PCM peak', probe.pcm16_peak);
	const codecs = streams
		.map(({ codec_name }) => typeof codec_name === 'string' && CODECS.get(codec_name))
		.filter(Boolean);
	if (codecs.length) {
		facts.push(['Format', codecs.join(' + ')]);
	}
	measure(facts, 'File size', probe.bytes, ' bytes');
}

function predictions(facts: Facts, probe: Fields) {
	measure(facts, 'Dimensions', probe.dimensions);
	if (probe.distinct === true) {
		facts.push(['Vectors', 'Distinct']);
	}
	for (const [label, values] of [
		['Vector norms', probe.norms],
		['Scores', probe.scores],
	] as const) {
		if (Array.isArray(values) && values.length && values.every(numeric)) {
			facts.push([label, values.map((value) => FORMAT.format(value)).join(', ')]);
		}
	}
	if (Array.isArray(probe.order) && probe.order.length && probe.order.every(numeric)) {
		facts.push(['Document order', probe.order.map((index) => index + 1).join(' → ')]);
	}
	if (probe.choice === 'math' && record(probe.probabilities)) {
		facts.push(['Selected class', 'Math']);
		for (const key of ['math', 'weather']) {
			const probability = probe.probabilities[key];
			if (numeric(probability) && probability <= 1) {
				facts.push([
					key === 'math' ? 'Math' : 'Weather',
					`${FORMAT.format(probability * 100)}%`,
				]);
			}
		}
	}
	if (Array.isArray(probe.matched)) {
		measure(facts, 'Words matched', probe.matched.length);
	}
	measure(facts, 'Timed segments', probe.timedSegments);
}

function controls(probe: Fields) {
	if (!record(probe.controls)) {
		return;
	}
	const settings: Facts = [];
	for (const [key, label] of NUMERIC_CONTROLS) {
		measure(settings, label, probe.controls[key]);
	}
	const { language, task_type: voice, extra } = probe.controls;
	if (language === 'English') {
		settings.push(['Language', language]);
	}
	if (typeof voice === 'string' && VOICES.has(voice)) {
		settings.push(['Voice mode', voice]);
	}
	if (record(extra)) {
		measure(settings, 'Requested seconds', extra.duration);
		measure(settings, 'Audio flow shift', extra.audio_flow_shift);
		measure(settings, 'Minimum area', extra.min_generation_area, ' px');
	}
	return settings.length ? settings : undefined;
}

function checkTokens(facts: Facts, title: string, check: Fields) {
	const status = check.ok === true ? 'Passed' : 'Failed';
	const tokens = record(check.usage) ? check.usage : check;
	const input = tokens.prompt_tokens ?? tokens.promptTokens;
	const output = tokens.completion_tokens ?? tokens.completionTokens;
	const parts: string[] = [];
	if (typeof check.ok === 'boolean') {
		parts.push(status);
	}
	if (numeric(input) && numeric(output)) {
		parts.push(`${FORMAT.format(input)} in / ${FORMAT.format(output)} out`);
	}
	if (numeric(tokens.reasoning_tokens) && tokens.reasoning_tokens > 0) {
		parts.push(`${FORMAT.format(tokens.reasoning_tokens)} reasoning`);
	}
	if (parts.length) {
		facts.push([title, parts.join(' · ')]);
	}
}

function chat(facts: Facts, probe: Fields) {
	if (Array.isArray(probe.replies)) {
		for (const reply of probe.replies.filter(record)) {
			const label = typeof reply.type === 'string' && CHAT_CHECKS.get(reply.type);
			if (label) {
				checkTokens(facts, label, reply);
			}
		}
	}
	for (const [key, title] of [
		['image', 'Image'],
		['video', 'Video'],
		['tool', 'Tool call'],
	]) {
		const result = probe[key];
		if (record(result)) {
			checkTokens(facts, title, result);
		}
	}
	if (Array.isArray(probe.usage)) {
		for (const [index, sample] of probe.usage.filter(record).entries()) {
			checkTokens(facts, `Prompt ${index + 1}`, sample);
		}
	}
	measure(facts, 'GPU layers', probe.offloadedLayers);
	if (record(probe.cache)) {
		measure(facts, 'Cache hits', probe.cache.verifiedHits);
		measure(facts, 'Cached tokens', probe.cache.cachedTokens);
	}
	if (record(probe.activation) && record(probe.activation.controls)) {
		const {
			promptTokens,
			maxLogprobDifference,
			maxWithinGroupProbabilitySpread,
			separatedProbabilityGap,
		} = probe.activation.controls;
		measure(facts, 'Prompt tokens', promptTokens);
		measure(facts, 'Max log probability change', maxLogprobDifference);
		measure(facts, 'Within-group spread', maxWithinGroupProbabilitySpread);
		measure(facts, 'Probability gap', separatedProbabilityGap);
	}
}

function videoResult(validation: Fields): ValidationResult {
	const facts: Facts = [];
	const { width, height, frames, uniqueFrames, fps, codec } = validation;
	media(facts, { width, height, decoded_frames: frames });
	measure(facts, 'Distinct frames', uniqueFrames);
	measure(facts, 'Frame rate', typeof fps === 'string' && fps ? Number(fps) : fps, ' fps');
	const format = typeof codec === 'string' && CODECS.get(codec);
	if (format) {
		facts.push(['Format', format]);
	}
	const settings: Facts = [];
	measure(settings, 'Seed', validation.seed);
	measure(settings, 'GPU memory samples', validation.memorySamples);
	measure(settings, 'Sample interval', validation.sampleIntervalMs, ' ms');
	return { task: 'Text to video', facts, settings: settings.length ? settings : undefined };
}

// Never serialize prompts, model responses, filenames, request bodies or raw
// diagnostics. Chat checks and generated media are not throughput benchmarks.
export function validationResult(
	evidence: RecipeRun['evidence'],
	tasks: Record<string, string>
): ValidationResult | undefined {
	const { probe, validation, readySeconds } = evidence ?? {};
	const facts: Facts = [];
	if (
		record(probe) &&
		probe.validated === true &&
		typeof probe.task === 'string' &&
		Object.hasOwn(tasks, probe.task)
	) {
		const { endpoint, finish } = probe;
		measure(facts, 'Request time', probe.elapsedSeconds, ' s');
		usage(facts, probe.usage);
		if (probe.task === 'chat') {
			chat(facts, probe);
		}
		media(facts, probe);
		predictions(facts, probe);
		if (finish === 'length' || finish === 'stop') {
			facts.push(['Finish reason', finish === 'length' ? 'Token limit' : 'Stop']);
		}
		measure(facts, 'Server startup', readySeconds, ' s');
		return {
			task: tasks[probe.task],
			endpoint:
				typeof endpoint === 'string' && ENDPOINTS.has(endpoint) ? endpoint : undefined,
			facts,
			settings: controls(probe),
		};
	}
	if (!record(validation) || typeof validation.kind !== 'string') {
		return;
	}
	if (validation.kind === 'text-to-video' && numeric(validation.frames)) {
		return videoResult(validation);
	}
	const task = CHAT_TASKS.get(validation.kind);
	if (task) {
		chat(facts, validation);
		measure(facts, 'Server startup', readySeconds, ' s');
		return { task, facts };
	}
}
