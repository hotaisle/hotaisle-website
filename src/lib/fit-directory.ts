import releases from '@/data/recipes/model-releases.json';
import { fitSelectionId, MODEL_PAGES } from '@/lib/fit-catalog.ts';
import { modelFamily } from '@/lib/fit-search.ts';
import type { ToolCalling } from '@/lib/fit-tools.ts';
import { presetTools, recipeTools } from '@/lib/fit-tools.ts';
import { recipeName } from '@/lib/serving-recipes.ts';
import { SGLANG_EXAMPLES } from '@/lib/sglang-examples.ts';
import { LIVE_VLLM_RECIPES } from '@/lib/vllm-catalog.ts';

const FEATURED_COUNT = 6;
const RELEASES: Record<string, string> = releases;
const BY_NAME = new Intl.Collator('en', { numeric: true });
const SGLANG_LABELS = new Map(SGLANG_EXAMPLES.map(({ url, label }) => [url, label]));
const VLLM_DETAIL = 'vLLM';

export interface ModelDirectoryEntry {
	checkpoint: string;
	choices: readonly ModelChoice[];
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
	testedAt?: string;
	testedVersion?: string;
	tools?: ToolCalling;
	value: string;
}

function buildDirectory() {
	const entries: ModelDirectoryEntry[] = [];
	for (const { name, checkpoint, estimate, recipes, url } of MODEL_PAGES) {
		const choices: ModelChoice[] = [];
		if (estimate) {
			choices.push({
				checkpoint,
				detail: 'Memory estimate',
				id: fitSelectionId(checkpoint),
				label: name,
				tools: presetTools(checkpoint, estimate),
				value: checkpoint,
			});
		}
		for (const { recipe, selection } of recipes) {
			const engine = recipeName(recipe);
			const qualifier =
				recipe.task ??
				recipe.precision ??
				new URL(selection).searchParams.get('variant')?.toUpperCase();
			const detail =
				qualifier && !name.toUpperCase().includes(qualifier)
					? `${engine} · ${qualifier}`
					: engine;
			choices.push({
				checkpoint,
				detail,
				id: fitSelectionId(selection),
				label: SGLANG_LABELS.get(selection) ?? name,
				testedAt: recipe.testedAt,
				testedVersion: recipe.testedVersion,
				tools: recipeTools(recipe),
				value: selection,
			});
		}
		entries.push({
			checkpoint,
			choices,
			featured: false,
			live: false,
			name,
			released: RELEASES[checkpoint] ?? '',
			url,
		});
	}
	for (const { checkpoint, label, model, tools, url } of LIVE_VLLM_RECIPES) {
		entries.push({
			checkpoint,
			choices: [
				{
					checkpoint,
					detail: VLLM_DETAIL,
					id: model,
					label,
					live: true,
					tools,
					value: url,
				},
			],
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

export function groupDirectory(entries: readonly ModelDirectoryEntry[]) {
	const groups = Map.groupBy(entries, modelFamily);
	for (const models of groups.values()) {
		models.sort(
			(a, b) => BY_NAME.compare(a.name, b.name) || BY_NAME.compare(a.checkpoint, b.checkpoint)
		);
	}
	const families = Array.from(groups).sort(([a], [b]) => BY_NAME.compare(a, b));
	return { entries, families };
}

export const MODEL_DIRECTORY = groupDirectory(buildDirectory());
export const MODEL_CHOICES: ModelChoice[] = [];
for (const [, models] of MODEL_DIRECTORY.families) {
	for (const { choices } of models) {
		MODEL_CHOICES.push(...choices);
	}
}
