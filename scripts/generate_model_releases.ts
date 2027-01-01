import type { BunFile } from 'bun';
import { file, write } from 'bun';
import revisions from '@/data/recipes/revisions.json';
import { MODEL_PAGES } from '@/lib/fit-catalog.ts';
import { FIT_MODELS, MODEL_REVISION, repositoryId } from '@/lib/fit-models.ts';
import { OPEN_UNCENSORED, openUncensoredModel } from '@/lib/open-uncensored.ts';
import { PENANCE_BASE, PENANCE_MODEL, penanceSnapshot } from '@/lib/penance.ts';
import { extraRecipeLayout } from '@/lib/recipe-cache.ts';
import type { RecipeLayout, RecipeSnapshot } from '@/lib/recipe-memory.ts';
import { ggufVariant } from '@/lib/step-gguf.ts';
import { LIVE_VLLM_RECIPES } from '@/lib/vllm-catalog.ts';
import { isRecord } from '@/worker/form-request.ts';
import type { HubFetch, HubRevision } from '@/worker/hugging-face.ts';
import {
	checkpointBytes,
	hubJson,
	ModelLookupError,
	modelConfig,
	modelFiles,
	modelLayout,
	parseModelRevision,
	safetensorBytes,
} from '@/worker/hugging-face.ts';

const RELEASES = file(new URL('../src/data/recipes/model-releases.json', import.meta.url));
const MEMORY = file(new URL('../src/data/recipes/model-memory.json', import.meta.url));
const PINS: Record<string, string> = revisions;
const PRESETS = new Map(FIT_MODELS.map((model) => [model.id, model]));
const CONCURRENCY = 4;
// Large quantization configs and shard listings can exceed the interactive lookup limit.
const MAX_METADATA_BYTES = 1024 * 1024;
const GGUF = /^(?<prefix>[\w.-]+?)(?:-(?<index>\d{5})-of-(?<total>\d{5}))?\.gguf$/u;

interface Entry {
	date?: string;
	snapshot?: RecipeSnapshot;
}

async function metadata(
	checkpoint: string,
	pin: string | undefined,
	signal: AbortSignal,
	request: HubFetch
) {
	const revisionPath = pin ? `/revision/${pin}` : '';
	const suffix = `${revisionPath}?expand=safetensors&expand=sha&expand=createdAt`;
	let expected = checkpoint;
	const resolveAlias: HubFetch = async (url, options) => {
		const response = await request(url, options);
		// Accept only a Hub rename at the same endpoint, never a different revision or host.
		const location = response.headers.get('location');
		const prefix = '/api/models/';
		if (
			response.status !== 307 ||
			!location?.startsWith(prefix) ||
			!location.endsWith(suffix)
		) {
			return response;
		}
		const id = location.slice(prefix.length, -suffix.length);
		if (repositoryId(id) !== id) {
			return response;
		}
		expected = id;
		return request(`https://huggingface.co/api/models/${id}${suffix}`, options);
	};
	const meta = await hubJson(`api/models/${checkpoint}${suffix}`, signal, resolveAlias);
	const model = parseModelRevision(expected, meta);
	if (pin && model.revision !== pin) {
		throw new Error(`Hub returned ${model.revision} instead of ${pin}`);
	}
	const created = typeof meta?.createdAt === 'string' ? Date.parse(meta.createdAt) : Number.NaN;
	const date = Number.isFinite(created)
		? new Date(created).toISOString().slice(0, 10)
		: undefined;
	return { ...model, date };
}

async function publishedWeights(
	{ id, revision, safetensors }: HubRevision,
	signal: AbortSignal,
	request: HubFetch,
	ggufFile?: string
) {
	// Some publishers also include edits and draft weights in the repository.
	// Count only the complete model or consolidated set, not those sidecars.
	if (ggufFile || openUncensoredModel(id)) {
		const files = await modelFiles(id, revision, signal, request, MAX_METADATA_BYTES);
		if (ggufFile && Array.isArray(files)) {
			const selected = files.filter(
				(entry) => isRecord(entry) && entry.rfilename === ggufFile
			);
			return { weightBytes: checkpointBytes(selected, undefined, GGUF), gguf: true };
		}
		return { weightBytes: checkpointBytes(files), gguf: false };
	}
	const total = safetensorBytes(safetensors);
	if (total) {
		return { weightBytes: total, gguf: false };
	}
	const files = await modelFiles(id, revision, signal, request, MAX_METADATA_BYTES);
	let gguf = false;
	let safetensor = false;
	if (Array.isArray(files)) {
		for (const entry of files) {
			if (isRecord(entry) && typeof entry.rfilename === 'string') {
				gguf ||= GGUF.test(entry.rfilename);
				safetensor ||= entry.rfilename.endsWith('.safetensors');
			}
		}
	}
	if (gguf && safetensor) {
		throw new Error('The repository contains multiple weight formats.');
	}
	// Only accept one complete root checkpoint; don't add subdirectories or alternate copies.
	const weightBytes = checkpointBytes(files, undefined, gguf ? GGUF : undefined);
	return { weightBytes, gguf };
}

function dimensions({ heads, kvHeads, headDim, layers, maxContext }: RecipeLayout): RecipeLayout {
	return { heads, kvHeads, headDim, layers, maxContext };
}

function recipeLayout(config: Record<string, unknown>, native: boolean) {
	try {
		const layout = modelLayout(config, native);
		if (layout) {
			const { shape, hybrid, mlaBytesPerTokenPerGpu } = layout;
			return { ...dimensions(shape), hybrid, mlaBytesPerTokenPerGpu };
		}
	} catch (error) {
		if (!(error instanceof ModelLookupError)) {
			throw error;
		}
	}
	return extraRecipeLayout(config);
}

function checkpointSource(checkpoint: string) {
	const preset = PRESETS.get(checkpoint);
	const gguf = ggufVariant(checkpoint);
	const single = gguf && 'file' in gguf ? gguf : undefined;
	const pin = single?.revision ?? PINS[checkpoint] ?? preset?.revision;
	if (repositoryId(checkpoint) !== checkpoint || (pin && !MODEL_REVISION.test(pin))) {
		throw new Error(`Invalid checkpoint or revision: ${checkpoint}`);
	}
	return { preset, single, pin };
}

export async function refreshCheckpoint(
	checkpoint: string,
	previous: Entry,
	request: HubFetch,
	rebuildLayouts = false
): Promise<Entry> {
	if (checkpoint === PENANCE_MODEL) {
		return {
			date: '2026-12-16',
			snapshot: penanceSnapshot(PINS[PENANCE_MODEL], PINS[PENANCE_BASE]),
		};
	}
	const { preset, single, pin } = checkpointSource(checkpoint);
	const existing = previous.snapshot;
	if (!rebuildLayouts && pin && existing?.revision === pin && previous.date) {
		return previous;
	}
	function unavailable(error: unknown) {
		// Stop the refresh without replacing either file if the Hub asks us to slow down.
		if (error instanceof ModelLookupError && error.status === 429) {
			throw error;
		}
		console.warn(`${checkpoint}: ${error instanceof Error ? error.message : error}`);
	}
	const signal = AbortSignal.timeout(30_000);
	const model = await metadata(single?.repository ?? checkpoint, pin, signal, request).catch(
		unavailable
	);
	if (!model) {
		return pin && existing?.revision !== pin ? { date: previous.date } : previous;
	}
	// Creation dates are immutable, but unpinned repositories can publish new weights.
	const date = previous.date ?? model.date;
	if (openUncensoredModel(checkpoint)?.adapterBase) {
		return { date };
	}
	const { id, revision } = model;
	// A new decoder can cover an old revision. Recheck its format as well:
	// a GGUF snapshot must stay weights-only even if the repo has a config.
	const cached = existing?.revision === revision ? existing : undefined;
	if (cached && !rebuildLayouts) {
		return { date, snapshot: cached };
	}
	const weights = await publishedWeights(model, signal, request, single?.file).catch(unavailable);
	if (!weights) {
		return { date, snapshot: cached };
	}
	const snapshot: RecipeSnapshot = { revision, weightBytes: weights.weightBytes };
	if (preset?.revision === revision) {
		snapshot.layout = dimensions(preset);
	} else if (!weights.gguf) {
		const source = await modelConfig(
			`${id}/raw/${revision}`,
			signal,
			request,
			MAX_METADATA_BYTES
		).catch(unavailable);
		if (!source) {
			return { date, snapshot: cached ?? snapshot };
		}
		snapshot.layout = recipeLayout(source.config, source.native);
	}
	return { date, snapshot };
}

async function readPrevious<T>(source: BunFile): Promise<Record<string, T>> {
	return (await source.exists()) ? source.json() : {};
}

function save<T>(output: BunFile, entries: Map<string, T>) {
	const ordered = Object.fromEntries([...entries].sort(([a], [b]) => a.localeCompare(b, 'en')));
	return write(output, `${JSON.stringify(ordered, null, '\t')}\n`);
}

if (import.meta.main) {
	const rebuildLayouts = process.argv.includes('--rebuild-layouts');
	const [dates, snapshots] = await Promise.all([
		readPrevious<string>(RELEASES),
		readPrevious<RecipeSnapshot>(MEMORY),
	]);
	const checkpoints = new Set<string>();
	for (const models of [MODEL_PAGES, LIVE_VLLM_RECIPES, OPEN_UNCENSORED]) {
		for (const { checkpoint } of models) {
			checkpoints.add(checkpoint);
		}
	}
	const releases = new Map<string, string>();
	const memory = new Map<string, RecipeSnapshot>();
	let layouts = 0;
	const pending = checkpoints.values();
	await Promise.all(
		Array.from({ length: CONCURRENCY }, async () => {
			for (const checkpoint of pending) {
				const previous = { date: dates[checkpoint], snapshot: snapshots[checkpoint] };
				// biome-ignore lint/performance/noAwaitInLoops: Bound concurrent requests to the Hub.
				const { date, snapshot } = await refreshCheckpoint(
					checkpoint,
					previous,
					fetch,
					rebuildLayouts
				);
				if (date) {
					releases.set(checkpoint, date);
				}
				if (snapshot) {
					memory.set(checkpoint, snapshot);
					if (snapshot.layout) {
						layouts += 1;
					}
				}
			}
		})
	);
	await Promise.all([save(RELEASES, releases), save(MEMORY, memory)]);
	console.log(
		`Indexed ${releases.size} release dates, ${memory.size} weight snapshots and ${layouts} cache layouts for ${checkpoints.size} checkpoints.`
	);
}
