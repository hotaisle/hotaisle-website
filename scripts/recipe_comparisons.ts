import { nightly, profiles } from '@/data/recipes/comparison-profiles.json';
import images from '@/data/recipes/images.json';
import { LIVE_VLLM_RECIPES } from '@/lib/vllm-catalog.ts';
import { pinnedImage, pinnedRevision } from '@/worker/recipe-commands.ts';
import { buildRecipe } from '@/worker/vllm-recipes.ts';
import { vllmSetup } from '@/worker/vllm-setup.ts';
import type {
	HistoryIndex,
	RecipeComparison,
	RecipeRevision,
	RecipeRun,
} from './recipe_history_store.ts';
import { comparisonKey, fingerprint } from './recipe_history_store.ts';

const THROUGHPUT = {
	workloadId: 'random-512-in-128-out-v1',
	concurrencies: [1, 16, 64],
	metric: { name: 'outputThroughput', unit: 'tokens/s', direction: 'higher' },
	minLeadPercent: 2,
} satisfies Omit<RecipeComparison, 'id' | 'revisionIds'>;
const STABLE = { image: images.vllm, version: images.vllmVersion };
const PROFILES = new Map(profiles.map((profile) => [profile.source, profile]));

// Never fetch live commands during discovery. Freeze the reviewed arguments
// against a known build, without promoting the experiment to the website.
function liveRevision({
	url,
	model,
	checkpoint,
}: (typeof LIVE_VLLM_RECIPES)[number]): RecipeRevision | undefined {
	const profile = PROFILES.get(url);
	if (profile?.checkpoint !== checkpoint) {
		return;
	}
	const { args, env, precision, upstreamImage } = profile;
	const build = upstreamImage.endsWith(':nightly') ? nightly : STABLE;
	const revision = pinnedRevision(checkpoint);
	const recipe = buildRecipe(
		{
			deploy_type: 'single_node',
			node_count: 1,
			docker_image: pinnedImage(build.image),
			argv: ['vllm', 'serve', checkpoint, '--revision', revision, ...args],
			env,
		},
		url,
		{ hostIpc: true, setup: vllmSetup(args, false) }
	);
	if (!recipe.gpus) {
		throw new Error(`Unknown GPU count for ${url}`);
	}
	const config = {
		recipeId: `wif:${model}`,
		kind: 'experiment' as const,
		source: url,
		model: { checkpoint, revision, precision },
		engine: { id: recipe.engine, ...build },
		accelerator: { model: 'MI300X', count: recipe.gpus },
		launch: {
			runtime: recipe.runtime,
			commands: recipe.commands,
			settings: { port: recipe.port, upstreamImage, trustRemoteCode: recipe.trustRemoteCode },
		},
	};
	return { ...config, id: `experiment:${fingerprint(config)}` };
}

function describeRevision({ id, recipeId, model, accelerator, engine }: RecipeRevision) {
	return {
		revisionId: id,
		recipeId,
		model,
		accelerator,
		engine: engine.id,
		version: engine.version,
	};
}

function definition(members: RecipeRevision[]) {
	const revisionIds = members.map(({ id }) => id).sort();
	const config = { ...THROUGHPUT, revisionIds };
	return { ...config, id: `comparison:${fingerprint(config)}` };
}

// If different precisions are explicitly declared for one checkpoint, never
// guess which of them an unspecified launch is using.
function splitPrecision(members: RecipeRevision[]) {
	const groups = Map.groupBy(members, ({ model }) => model.precision?.toUpperCase());
	if (groups.size - Number(groups.has(undefined)) <= 1) {
		return [members];
	}
	return Array.from(groups.values());
}

function candidateLaunches(history: HistoryIndex) {
	const launches = Array.from(history.current.values());
	const needsPin: { checkpoint: string; recipeId: string; url: string }[] = [];
	for (const live of LIVE_VLLM_RECIPES) {
		const recipeId = `wif:${live.model}`;
		if (history.current.has(recipeId)) {
			continue;
		}
		const revision = liveRevision(live);
		if (revision) {
			launches.push(revision);
		} else {
			needsPin.push({ checkpoint: live.checkpoint, recipeId, url: live.url });
		}
	}
	return { launches, needsPin };
}

type Member = ReturnType<typeof describeRevision>;

export function comparisonDraft(history: HistoryIndex) {
	const { launches, needsPin } = candidateLaunches(history);
	const groups: { comparison: RecipeComparison; members: Member[] }[] = [];
	const unmatched: Member[] = [];
	for (const [key, members] of Map.groupBy(launches, comparisonKey)) {
		for (const candidates of splitPrecision(members)) {
			const [first] = candidates;
			if (!key || candidates.length < 2 || (first.accelerator?.count ?? 0) > 8) {
				unmatched.push(...candidates.map(describeRevision));
				continue;
			}
			const comparison = definition(candidates);
			groups.push({ comparison, members: candidates.map(describeRevision) });
		}
	}
	const comparisons = groups
		.map(({ comparison }) => comparison)
		.filter(({ id }) => !history.comparisons.has(id));
	const requested = new Set(comparisons.flatMap(({ revisionIds }) => revisionIds));
	const revisions = launches.filter(({ id }) => requested.has(id) && !history.revisions.has(id));
	const record = comparisons.length ? { comparisons, revisions } : null;
	return { groups, record, needsPin, unmatched };
}

function environment({ system, comparison }: RecipeRun) {
	const { hardware, software, nodes, bareMetal } = system;
	if (
		comparison?.inputSha256 &&
		nodes &&
		bareMetal !== undefined &&
		typeof hardware?.hostId === 'string' &&
		hardware.hostId.trim() &&
		typeof hardware.partition === 'string' &&
		hardware.partition.trim() &&
		software?.driver &&
		software.client
	) {
		return fingerprint([system, comparison.inputSha256]);
	}
}

export function sampleMedian({ statistic, samples }: RecipeRun['metrics'][number], count: number) {
	if (
		statistic !== 'median' ||
		!samples?.length ||
		samples.length !== count ||
		samples.some((value) => value <= 0)
	) {
		return;
	}
	const sorted = samples.toSorted((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Do not use a published/rounded summary or pick the best of multiple attempts.
function measuredMedian(
	run: RecipeRun,
	metric: RecipeComparison['metric'],
	concurrency: number,
	count: number
) {
	const matches = run.metrics.filter(
		(entry) => entry.concurrency === concurrency && entry.name === metric.name
	);
	const [point] = matches;
	if (matches.length !== 1 || point.unit !== metric.unit) {
		return;
	}
	return sampleMedian(point, count);
}

function rankPoint(
	history: HistoryIndex,
	group: RecipeComparison,
	runs: RecipeRun[],
	concurrency: number
) {
	const count = history.workloads.get(group.workloadId)?.parameters.measuredBatches;
	const ranked: {
		recipeId: string;
		revisionId: string;
		runId: string;
		testedAt: string;
		median: number;
	}[] = [];
	for (const run of runs) {
		const median = measuredMedian(run, group.metric, concurrency, Number(count));
		const { id: runId, revisionId, testedAt } = run;
		const recipeId = history.revisions.get(revisionId)?.recipeId;
		if (median === undefined || !recipeId) {
			return { concurrency, status: 'incomplete' } as const;
		}
		ranked.push({ recipeId, revisionId, runId, testedAt, median });
	}
	const order = group.metric.direction === 'higher' ? -1 : 1;
	ranked.sort((a, b) => order * (a.median - b.median));
	const [best, second] = ranked;
	const leadPercent = (100 * Math.abs(best.median - second.median)) / second.median;
	if (!leadPercent || leadPercent < group.minLeadPercent) {
		return { concurrency, status: 'tie', ranked, leadPercent } as const;
	}
	return {
		concurrency,
		status: 'winner',
		ranked,
		leadPercent,
		fastestRevisionId: best.revisionId,
	} as const;
}

function rankRound(history: HistoryIndex, group: RecipeComparison, runs: RecipeRun[]) {
	const ids = new Set(runs.map(({ revisionId }) => revisionId));
	if (
		ids.size !== group.revisionIds.length ||
		runs.length !== ids.size ||
		runs.some(({ status, supplemental }) => status !== 'passed' || supplemental)
	) {
		return { status: 'incomplete', points: [] };
	}
	const system = environment(runs[0]);
	const gpu = history.revisions.get(runs[0].revisionId)?.accelerator;
	if (
		!(system && gpu) ||
		runs.some(
			(run) =>
				run.system.accelerator?.model !== gpu.model ||
				run.system.accelerator.count !== gpu.count ||
				environment(run) !== system
		)
	) {
		return { status: 'incompatible', points: [] };
	}
	const points = group.concurrencies.map((concurrency) =>
		rankPoint(history, group, runs, concurrency)
	);
	return {
		status: points.some((point) => point.status === 'incomplete') ? 'incomplete' : 'complete',
		points,
	};
}

export function comparisonReport(history: HistoryIndex, comparisonId?: string) {
	if (comparisonId && !history.comparisons.has(comparisonId)) {
		throw new Error(`Unknown comparison: ${comparisonId}`);
	}
	const attempts = Map.groupBy(history.runs.values(), (run) => run.comparison?.id);
	return Array.from(history.comparisons.values())
		.filter(({ id }) => !comparisonId || id === comparisonId)
		.map((group) => {
			const byRound = Map.groupBy(
				attempts.get(group.id) ?? [],
				(run) => run.comparison?.round
			);
			const rounds = Array.from(byRound, ([round, runs]) => ({
				round,
				...rankRound(history, group, runs),
			}));
			return { comparison: group, rounds };
		});
}
