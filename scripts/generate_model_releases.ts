import { file, write } from 'bun';
import { MODEL_PAGES } from '@/lib/fit-catalog.ts';
import { LIVE_VLLM_RECIPES } from '@/lib/vllm-catalog.ts';
import { isRecord } from '@/worker/form-request.ts';

const OUTPUT = file(new URL('../src/data/recipes/model-releases.json', import.meta.url));
const CONCURRENCY = 4;

async function releaseDate(checkpoint: string) {
	const url = `https://huggingface.co/api/models/${checkpoint}?expand=createdAt`;
	const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
	if (!response.ok) {
		const message = `${url}: HTTP ${response.status}`;
		if ([401, 403, 404].includes(response.status)) {
			console.warn(`No public release date for ${checkpoint}: ${message}`);
			return;
		}
		throw new Error(message);
	}
	const model: unknown = await response.json();
	if (!(isRecord(model) && typeof model.createdAt === 'string')) {
		throw new Error(`Missing createdAt for ${checkpoint}`);
	}
	return new Date(model.createdAt).toISOString().slice(0, 10);
}

// Repository creation dates are immutable. Only fetch new checkpoints, and
// drop dates that no longer belong to a reviewed guide or live variant.
const previous: Record<string, string> = (await OUTPUT.exists()) ? await OUTPUT.json() : {};
const checkpoints = new Set<string>();
for (const models of [MODEL_PAGES, LIVE_VLLM_RECIPES]) {
	for (const { checkpoint } of models) {
		checkpoints.add(checkpoint);
	}
}
const releases = new Map<string, string>();
const pending = checkpoints.values();
await Promise.all(
	Array.from({ length: CONCURRENCY }, async () => {
		for (const checkpoint of pending) {
			// biome-ignore lint/performance/noAwaitInLoops: Bound concurrent requests to the Hub API.
			const date = previous[checkpoint] ?? (await releaseDate(checkpoint));
			if (date) {
				releases.set(checkpoint, date);
			}
		}
	})
);
const ordered = Object.fromEntries([...releases].sort(([a], [b]) => a.localeCompare(b, 'en')));
await write(OUTPUT, `${JSON.stringify(ordered, null, '\t')}\n`);
console.log(
	`Indexed Hugging Face release dates for ${releases.size}/${checkpoints.size} checkpoints.`
);
