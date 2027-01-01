import { resolve } from 'node:path';
import type { ModelChoice } from '@/lib/fit-directory.ts';
import { groupDirectory, MODEL_CHOICES, MODEL_DIRECTORY } from '@/lib/fit-directory.ts';
import type { HistoryEvent } from '@/lib/fit-history.ts';
import { reviewedLaunches } from './experimental_recipes.ts';
import { projectHistories } from './recipe_history_public.ts';
import { indexHistory, readBatches } from './recipe_history_store.ts';

// This module runs at build time. The Worker and browser never load the archive.
const batches = await readBatches(resolve('src/data/recipes/history'));
const history = indexHistory(batches);
export const { experimentalRecipes, historicalRecipes } = reviewedLaunches(history, MODEL_CHOICES);

function publishedChoice(choice: ModelChoice): ModelChoice {
	const launch = experimentalRecipes.get(choice.id);
	if (!launch) {
		return choice;
	}
	const { recipe } = launch;
	const engine = recipe.variant ? `${recipe.engine} ${recipe.variant}` : recipe.engine;
	const variant = new URL(choice.value).searchParams.get('variant');
	const qualifier =
		variant && variant !== 'default' ? ` · ${variant.replaceAll('_', ' ').toUpperCase()}` : '';
	return {
		checkpoint: choice.checkpoint,
		detail: `${engine}${qualifier} · Experimental`,
		experimental: true,
		id: choice.id,
		label: choice.label,
		manualOnly: true,
		testedAt: recipe.testedAt,
		testedVersion: recipe.testedVersion,
		value: choice.value,
	};
}

const choices = MODEL_CHOICES.map(publishedChoice);
export const histories = projectHistories(batches, choices, history, experimentalRecipes);
const bySelection = new Map(histories.map(({ selection, events }) => [selection, events]));

function withResults(choice: ModelChoice): ModelChoice {
	if (!choice.testedAt) {
		return choice;
	}
	const events = bySelection.get(choice.id);
	const current = events?.find(({ status }) => status === 'current');
	const earlier = historicalRecipes.get(choice.id);
	if (earlier) {
		const { recipe, run } = earlier;
		const test = events?.find(
			(event) => event.kind === 'historical' && event.at === run.testedAt
		);
		if (!(test?.throughput && recipe.launcher) || current?.measuredAt) {
			throw new Error(`Review the tested build for ${choice.id}`);
		}
		const { at, throughput, energy, bareMetal } = test;
		return {
			...choice,
			benchmarks: {
				retest: { at, throughput, energy, bareMetal },
				testedLauncher: { command: recipe.commands[0], path: recipe.launcher },
			},
		};
	}
	if (!current?.measuredAt) {
		return choice;
	}
	const { measuredAt, throughput, energy, bareMetal, validation } = current;
	const published = Date.parse(choice.testedAt);
	const measured = Date.parse(measuredAt);
	if (!throughput && validation && measured >= published) {
		return { ...choice, validation: { at: measuredAt, ...validation } };
	}
	if (throughput && (measured > published || (energy && measured === published))) {
		return {
			...choice,
			benchmarks: { retest: { at: measuredAt, throughput, energy, bareMetal } },
		};
	}
	return choice;
}

export const calculatorChoices = choices.map(withResults);
const published = new Map(choices.map((choice) => [choice.id, choice]));
export const calculatorDirectory = groupDirectory(
	MODEL_DIRECTORY.entries.map((entry) => ({
		...entry,
		choices: entry.choices.map((choice) => published.get(choice.id) ?? choice),
	}))
);

// Count selections, not launches, benchmarks or streaming samples. Older runs can
// predate the command that is now the default for a selection.
function passes(events: HistoryEvent[]) {
	let count = 0;
	for (const event of events) {
		if (
			!event.supplemental &&
			(event.status === 'passed' || (event.status === 'current' && event.measuredAt))
		) {
			count += 1;
		}
	}
	return count;
}

function withoutPass(events: HistoryEvent[]) {
	// Events are newest first. Publishing a command isn't another attempt.
	const last = events.find(
		(event) =>
			!event.supplemental &&
			(event.status === 'failed' ||
				event.status === 'unavailable' ||
				event.status === 'skipped')
	);
	return last?.blocker ?? (last?.status === 'failed' ? 'failed' : 'untested');
}

export const coverage = {
	standard: 0,
	experimental: 0,
	historical: 0,
	single: 0,
	access: 0,
	missing: 0,
	multiNode: 0,
	unsupported: 0,
	failed: 0,
	untested: 0,
};
for (const { selection, events } of histories) {
	const count = passes(events);
	const choice = published.get(selection);
	if (count === 0) {
		coverage[withoutPass(events)] += 1;
	} else if (count === 1) {
		coverage.single += 1;
	} else if (choice?.experimental) {
		coverage.experimental += 1;
	} else if (choice?.testedAt && !historicalRecipes.has(selection)) {
		coverage.standard += 1;
	} else {
		coverage.historical += 1;
	}
}
