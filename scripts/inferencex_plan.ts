import { replayCommand } from '@/lib/serving-recipes.ts';
import type { InferenceXLaunch } from '@/worker/inferencex.ts';
import {
	INFERENCEX,
	inferenceXExample,
	inferenceXServer,
	publishedPoints,
} from '@/worker/inferencex.ts';
import type { HistoryIndex, RecipeRevision, RecipeWorkload } from './recipe_history_store.ts';
import { fingerprint } from './recipe_history_store.ts';

type CatalogRevision = Omit<RecipeRevision, 'id'>;

// Only the upstream throughput profile bypasses real speculative verification.
// Never project that profile into the serving catalog, cloud-init or badges.
function throughputProfile(item: InferenceXLaunch, acceptance: number, config: CatalogRevision) {
	const args: string[] = [];
	const env: Record<string, string | undefined> = { ...item.env };
	if (item.engine === 'SGLang') {
		env.SGLANG_SIMULATE_ACC_LEN = String(acceptance);
		env.SGLANG_SIMULATE_ACC_METHOD = 'match-expected';
		env.SGLANG_SIMULATE_ACC_TOKEN_MODE = 'real-draft-token';
	}
	for (let i = 0; i < item.args.length; i += 1) {
		const flag = item.args[i];
		if (flag === '--reasoning-parser' || flag === '--tool-call-parser') {
			i += 1;
		} else if (flag === '--speculative-config') {
			i += 1;
			const spec = JSON.parse(item.args[i]);
			spec.rejection_sample_method = 'synthetic';
			spec.synthetic_acceptance_length = acceptance;
			args.push(flag, JSON.stringify(spec));
		} else if (flag !== '--enable-auto-tool-choice') {
			args.push(flag);
		}
	}
	const { command } = inferenceXServer({ ...item, env, args });
	const experiment = {
		...config,
		kind: 'experiment' as const,
		launch: {
			runtime: 'Docker',
			commands: [command],
			settings: { ...config.launch?.settings, syntheticAcceptanceLength: acceptance },
		},
	};
	return { ...experiment, id: `${config.recipeId}:synthetic:${fingerprint(experiment)}` };
}

function prepare(config: CatalogRevision, item: InferenceXLaunch) {
	const { replay, checkCommand } = inferenceXExample(item);
	if (!replay) {
		throw new Error(`Missing workload for ${config.recipeId}`);
	}
	let experiment: RecipeRevision | undefined;
	const jobs = item.points.map(({ concurrency, override }, index) => {
		const publishedReference = publishedPoints.get(`${item.id}:${concurrency}`);
		if (!publishedReference) {
			throw new Error(`Missing reference for ${config.recipeId} at ${concurrency}`);
		}
		const { evidence } = publishedReference;
		const acceptance = evidence.syntheticAcceptanceLength;
		if (acceptance && !experiment) {
			experiment = throughputProfile(item, acceptance, config);
		}
		if (acceptance !== experiment?.launch?.settings?.syntheticAcceptanceLength) {
			throw new Error(`Inconsistent draft acceptance for ${item.id}`);
		}
		const clientCommand = replayCommand(replay, index);
		const workload = {
			task: replay.task,
			parameters: {
				config: item.config,
				override,
				concurrency,
				unit: replay.unit,
				dataset: evidence.dataset,
				freshServer: true,
				clientCommand,
				...(replay.task === 'agentic-coding'
					? { durationSeconds: 3600, warmupPerLane: 10, seed: 42 }
					: {
							input: 8192,
							output: 1024,
							rangeRatio: 0.8,
							prompts: 10 * concurrency,
							warmups: 2 * concurrency,
						}),
			},
		};
		return {
			workload: { ...workload, id: `inferencex:${fingerprint(workload)}` },
			checkCommand,
			publishedReference,
		};
	});
	return { experiment, jobs };
}

export function inferenceXHistory(history: HistoryIndex, catalog: CatalogRevision[]) {
	const revisions: RecipeRevision[] = [];
	const workloads: RecipeWorkload[] = [];
	for (const config of catalog) {
		const item = INFERENCEX.get(config.recipeId.slice('wif:'.length));
		if (!item) {
			continue;
		}
		const { experiment, jobs } = prepare(config, item);
		if (experiment && !history.revisions.has(experiment.id)) {
			revisions.push(experiment);
		}
		for (const { workload } of jobs) {
			if (!history.workloads.has(workload.id)) {
				workloads.push(workload);
			}
		}
	}
	return { revisions, workloads };
}

// A plan is inert data, never a queue. Use the exact revision/workload IDs in
// `record` after a run, even if the catalog changes while the machine is busy.
export function inferenceXPlan(history: HistoryIndex, catalog: CatalogRevision[]) {
	const configs = new Map(catalog.map((config) => [config.recipeId, config]));
	return Array.from(INFERENCEX.values()).flatMap((item) => {
		const recipeId = `wif:${item.id}`;
		const config = configs.get(recipeId);
		const current = history.current.get(recipeId);
		if (
			!(
				config &&
				current &&
				fingerprint({ ...current, id: undefined }) === fingerprint(config)
			)
		) {
			throw new Error(`Missing or outdated snapshot: ${recipeId}`);
		}
		const { experiment, jobs } = prepare(config, item);
		const revision = experiment ?? current;
		if (!history.revisions.has(revision.id)) {
			throw new Error(`Missing throughput snapshot: ${recipeId}`);
		}
		return jobs.map(({ workload, checkCommand, publishedReference }) => {
			if (!history.workloads.has(workload.id)) {
				throw new Error(`Missing workload: ${workload.id}`);
			}
			return {
				recipeId,
				revisionId: revision.id,
				workloadId: workload.id,
				host: { model: 'MI300X', count: 8, nodes: 1 },
				gpus: item.gpus,
				concurrency: workload.parameters.concurrency,
				acceptance: experiment ? 'synthetic (benchmark only)' : 'none',
				serverCommand: revision.launch?.commands?.[0],
				checkCommand,
				clientCommand: workload.parameters.clientCommand,
				publishedReference,
			};
		});
	});
}
