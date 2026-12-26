import releases from '@/data/recipes/model-releases.json';
import { fitSelectionId, MODEL_PAGES } from '@/lib/fit-catalog.ts';
import { SGLANG_EXAMPLES } from '@/lib/sglang-examples.ts';
import { LIVE_VLLM_RECIPES } from '@/lib/vllm-catalog.ts';

const FEATURED_COUNT = 6;
const RELEASES: Record<string, string> = releases;
const BY_NAME = new Intl.Collator('en', { numeric: true });
const SGLANG_LABELS = new Map(SGLANG_EXAMPLES.map(({ url, label }) => [url, label]));
const LIVE_DETAIL = 'vLLM · Live';
export const LIVE_RECIPE_HELP =
	'“Live” means we fetch the launch commands from vLLM when you select a recipe. It doesn’t mean the model is running or that we’ve tested it on MI300X.';

export interface ModelDirectoryEntry {
	checkpoint: string;
	detail: string;
	featured: boolean;
	live: boolean;
	name: string;
	released: string;
	url: string;
}

export interface ModelChoice {
	checkpoint: string;
	detail: string;
	id: string;
	label: string;
	live?: boolean;
	value: string;
}

function buildDirectory() {
	const entries: (ModelDirectoryEntry & { choices: ModelChoice[] })[] = [];
	for (const { name, checkpoint, estimate, recipes, url } of MODEL_PAGES) {
		const choices: ModelChoice[] = [];
		if (estimate) {
			choices.push({
				checkpoint,
				detail: 'Memory estimate',
				id: fitSelectionId(checkpoint),
				label: name,
				value: checkpoint,
			});
		}
		for (const { recipe, selection } of recipes) {
			const variant = new URL(selection).searchParams.get('variant')?.toUpperCase();
			const detail =
				variant && !name.toUpperCase().includes(variant)
					? `${recipe.engine} · ${variant}`
					: recipe.engine;
			choices.push({
				checkpoint,
				detail,
				id: fitSelectionId(selection),
				label: SGLANG_LABELS.get(selection) ?? name,
				value: selection,
			});
		}
		entries.push({
			checkpoint,
			choices,
			detail: choices.map((choice) => choice.detail).join(' · '),
			featured: false,
			live: false,
			name,
			released: RELEASES[checkpoint] ?? '',
			url,
		});
	}
	for (const { checkpoint, label, model, url } of LIVE_VLLM_RECIPES) {
		entries.push({
			checkpoint,
			choices: [
				{ checkpoint, detail: LIVE_DETAIL, id: model, label, live: true, value: url },
			],
			detail: LIVE_DETAIL,
			featured: false,
			live: true,
			name: label,
			released: RELEASES[checkpoint] ?? '',
			url: `/will-it-fit?model=${model}`,
		});
	}
	entries.sort(
		(a, b) =>
			b.released.localeCompare(a.released) ||
			Number(a.live) - Number(b.live) ||
			BY_NAME.compare(a.name, b.name)
	);
	// Surface a checkpoint once before listing alternative engines and live variants.
	const recent = new Set<string>();
	for (const entry of entries) {
		if (recent.size === FEATURED_COUNT || !entry.released) {
			break;
		}
		if (!recent.has(entry.checkpoint)) {
			entry.featured = true;
			recent.add(entry.checkpoint);
		}
	}
	return entries;
}

const entries = buildDirectory();
export const MODEL_DIRECTORY: readonly ModelDirectoryEntry[] = entries;
export const MODEL_CHOICES = entries.flatMap(({ choices }) => choices);
