import releases from '@/data/recipes/model-releases.json';
import type { ModelPage } from '@/lib/fit-catalog.ts';
import { fitSelectionId, MODEL_LOOKUPS, MODEL_PAGES, modelLabel } from '@/lib/fit-catalog.ts';
import type { BenchmarkUpdates, ValidationResult } from '@/lib/fit-history.ts';
import { launchBlocked, recipeBlocked } from '@/lib/fit-launch.ts';
import { modelFamily } from '@/lib/fit-search.ts';
import type { ToolCalling } from '@/lib/fit-tools.ts';
import { presetTools, recipeTools } from '@/lib/fit-tools.ts';
import { PENANCE_BASE, PENANCE_MODEL } from '@/lib/penance.ts';
import { recipesSelection } from '@/lib/recipes.ts';
import { recipeName } from '@/lib/serving-recipes.ts';
import { SGLANG_EXAMPLES } from '@/lib/sglang-examples.ts';
import { GGUF_UNAVAILABLE, ggufVariant } from '@/lib/step-gguf.ts';
import { LIVE_VLLM_RECIPES } from '@/lib/vllm-catalog.ts';

const FEATURED_COUNT = 6;
const RELEASES: Record<string, string> = releases;
const BY_NAME = new Intl.Collator('en', { numeric: true });
const SGLANG_LABELS = new Map(SGLANG_EXAMPLES.map(({ url, label }) => [url, label]));
const VLLM_DETAIL = 'vLLM';

interface ModelDirectoryEntry {
	checkpoint: string;
	choices: readonly ModelChoice[];
	featured: boolean;
	live: boolean;
	name: string;
	released: string;
	url: string;
}

export interface ModelChoice {
	benchmarks?: BenchmarkUpdates;
	blocked?: true;
	blockedReason?: string;
	checkpoint: string;
	detail: string;
	experimental?: true;
	id: string;
	label: string;
	live?: boolean;
	lookup?: true;
	manualOnly?: boolean;
	repository?: string;
	testedAt?: string;
	testedVersion?: string;
	tools?: ToolCalling;
	validation?: ValidationResult & { at: string };
	value: string;
}

function recipeChoice(
	checkpoint: string,
	name: string,
	{ recipe, selection }: ModelPage['recipes'][number]
): ModelChoice {
	const blocked = recipeBlocked(recipe);
	const engine = recipeName(recipe);
	const alias = SGLANG_LABELS.get(selection);
	const label = alias && !checkpoint.endsWith(`/${alias.replaceAll(' ', '-')}`) ? alias : name;
	const qualifier =
		recipe.task ??
		recipe.precision ??
		new URL(selection).searchParams.get('variant')?.toUpperCase();
	const detail =
		qualifier && !name.toUpperCase().includes(qualifier) && !engine.includes(qualifier)
			? `${engine} · ${qualifier}`
			: engine;
	return {
		checkpoint,
		detail: blocked ? `${detail} · Launch unavailable` : detail,
		blocked: blocked || undefined,
		id: fitSelectionId(selection),
		label:
			recipe.engine === 'vLLM' && recipe.variant && !recipe.replay
				? `${name} · ${recipe.variant}`
				: label,
		manualOnly: recipe.manualOnly,
		repository:
			checkpoint === PENANCE_MODEL ? PENANCE_BASE : ggufVariant(checkpoint)?.repository,
		testedAt: recipe.testedAt,
		testedVersion: recipe.testedVersion,
		tools: recipeTools(recipe),
		value: selection,
	};
}

function liveChoice({
	checkpoint,
	label,
	model,
	tools,
	url,
}: (typeof LIVE_VLLM_RECIPES)[number]): ModelChoice {
	const gguf = ggufVariant(checkpoint);
	const blocked = !!gguf || launchBlocked(checkpoint, 'vLLM');
	return {
		checkpoint,
		blocked: blocked || undefined,
		blockedReason: gguf ? GGUF_UNAVAILABLE : undefined,
		detail: blocked ? 'vLLM · Launch unavailable' : VLLM_DETAIL,
		id: model,
		label: modelLabel(checkpoint, label),
		live: true,
		tools: blocked ? undefined : tools,
		value: url,
	};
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
		for (const entry of recipes) {
			choices.push(recipeChoice(checkpoint, name, entry));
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
	for (const { checkpoint, detail, id, blockedReason, url } of MODEL_LOOKUPS) {
		const name = modelLabel(checkpoint);
		entries.push({
			checkpoint,
			choices: [
				{
					blocked: blockedReason ? true : undefined,
					blockedReason,
					checkpoint,
					detail,
					id,
					label: name,
					lookup: true,
					repository: ggufVariant(checkpoint)?.repository,
					value: checkpoint,
				},
			],
			featured: false,
			live: false,
			name,
			released: RELEASES[checkpoint] ?? '',
			url,
		});
	}
	for (const entry of LIVE_VLLM_RECIPES) {
		const choice = liveChoice(entry);
		entries.push({
			checkpoint: choice.checkpoint,
			choices: [choice],
			featured: false,
			live: true,
			name: choice.label,
			released: RELEASES[choice.checkpoint] ?? '',
			url: recipesSelection(choice.id),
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

function groupDirectory(entries: readonly ModelDirectoryEntry[]) {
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
