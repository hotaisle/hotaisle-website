import { readFileSync } from 'node:fs';
import { z } from 'astro/zod';
import published from '@/data/recipes/test-runs.json';
import vllm from '@/data/recipes/vllm.json';
import { fitSelectionId, MODEL_PAGES } from '@/lib/fit-catalog.ts';
import { PENANCE_BASE, PENANCE_MODEL, PENANCE_SHA256 } from '@/lib/penance.ts';
import { RIVER_MODEL, WORLDFLOW_MODEL } from '@/lib/serving-recipes.ts';
import { LLAMA_COMMIT } from '@/lib/step-gguf.ts';
import { INFERENCEX } from '@/worker/inferencex.ts';
import { LLAMA_IMAGE } from '@/worker/llama-cpp.ts';
import { pinnedRevision } from '@/worker/recipe-commands.ts';
import { RIVER_IMAGE } from '@/worker/river.ts';
import { inferenceXHistory } from './inferencex_plan.ts';
import type {
	HistoryIndex,
	RecipeBatch,
	RecipeRevision,
	RecipeRun,
} from './recipe_history_store.ts';
import { fingerprint } from './recipe_history_store.ts';

const CATALOG_PREFIX = 'wif:';
const WORLD_SETUP = new URL('../src/data/recipes/worldflow.yaml', import.meta.url);

function recipeSetup(checkpoint: string, checkCommand: string) {
	if (checkpoint === WORLDFLOW_MODEL) {
		return readFileSync(WORLD_SETUP, 'utf8');
	}
	if (checkpoint === RIVER_MODEL) {
		// The second command performs the actual inference, not a health check.
		return checkCommand;
	}
}

function engineArtifacts(id: string, checkpoint: string, gguf: boolean) {
	if (checkpoint === RIVER_MODEL) {
		return { image: RIVER_IMAGE };
	}
	if (gguf) {
		return { image: LLAMA_IMAGE, commit: LLAMA_COMMIT };
	}
	if (checkpoint === PENANCE_MODEL) {
		return {
			image: vllm.recipes[PENANCE_MODEL].image,
			patches: [
				`penance.py@sha256:${PENANCE_SHA256}`,
				'vl_model.py@sha256:baaa1ecc87004cf29d85cbc8591e800b8b093d9c103b1204cb753f07217399d8',
				'model_manager.py@sha256:7c46417fcb90673e1a01db83ab831c46a5ae81f019296be00adb3707c9d8d541',
			],
		};
	}
	return { image: INFERENCEX.get(id)?.image };
}

// Only this adapter needs to know about the website's engines and launch UX.
// Snapshot the rendered commands, including build steps, images and patches,
// but never let a new benchmark, display name or explanatory note create a revision.
export function catalogRevisions() {
	const recipes: Omit<RecipeRevision, 'id'>[] = [];
	for (const page of MODEL_PAGES) {
		for (const { recipe, selection } of page.recipes) {
			const {
				checkpoint,
				engine,
				launchVersion,
				precision,
				source,
				gpus,
				runtime,
				commands,
			} = recipe;
			const id = fitSelectionId(selection);
			const recipeId = `${CATALOG_PREFIX}${id}`;
			const gguf = engine === 'llama.cpp';
			const config = {
				recipeId,
				kind: 'catalog' as const,
				source,
				model: {
					checkpoint,
					revision: pinnedRevision(checkpoint),
					artifacts:
						checkpoint === PENANCE_MODEL
							? { base: PENANCE_BASE, baseRevision: pinnedRevision(PENANCE_BASE) }
							: undefined,
					precision,
					format: gguf ? 'GGUF' : undefined,
				},
				engine: {
					id: engine,
					version: launchVersion,
					...engineArtifacts(id, checkpoint, gguf),
				},
				accelerator: gpus === null ? undefined : { model: 'MI300X', count: gpus },
				launch: {
					runtime,
					commands,
					setup: recipeSetup(checkpoint, recipe.checkCommand),
					settings: {
						port: recipe.port,
						spx: recipe.spx ?? false,
						trustRemoteCode: recipe.trustRemoteCode,
						routerCommand: recipe.routerCommand ?? null,
					},
				},
			};
			recipes.push(config);
		}
	}
	return recipes;
}

// Reject unrecognized sweep fields rather than silently dropping new evidence.
const sweep = z.strictObject({
	source: z.url(),
	engine: z.string(),
	checkpoint: z.string(),
	command: z.string().optional(),
	precision: z.string().optional(),
	revision: z.string(),
	gpu: z.string(),
	gpus: z.int().positive(),
	testedAt: z.iso.datetime(),
	timeSource: z.string(),
	testedVersion: z.string(),
	workload: z.string(),
	supplemental: z.boolean().optional(),
	benchmark: z
		.strictObject({
			bareMetal: z.boolean(),
			hostMemoryGiB: z.number().optional(),
			method: z.string().optional(),
			outputTokensPerSecond: z.record(z.string().regex(/^[1-9]\d*$/u), z.number().positive()),
		})
		.optional(),
	render: z
		.strictObject({
			bareMetal: z.boolean(),
			secondsIncludingLoad: z.number().positive(),
			sampledGpuMemoryGiB: z.number().positive(),
			rocmVersion: z.string(),
		})
		.optional(),
});

function importResult(row: z.infer<typeof sweep>, id: string, recipeId: string) {
	const { benchmark, render, checkpoint, revision, engine, testedVersion, source, command } = row;
	const accelerator = { model: row.gpu, count: row.gpus };
	// The old publication feed identifies the tested build, not necessarily the
	// launch served today. Never backfill missing arguments from the live recipe.
	const config: RecipeRevision = {
		id: `observed:${id}`,
		recipeId,
		kind: 'historical',
		source,
		model: { checkpoint, revision, precision: row.precision },
		engine: { id: engine, version: testedVersion },
		accelerator,
		launch: command === undefined ? undefined : { runtime: 'unknown', commands: [command] },
	};
	const metrics: RecipeRun['metrics'] = [];
	if (benchmark) {
		for (const [concurrency, value] of Object.entries(benchmark.outputTokensPerSecond)) {
			metrics.push({
				name: 'outputThroughput',
				unit: 'tokens/s',
				value,
				concurrency: Number(concurrency),
			});
		}
	}
	if (render) {
		metrics.push(
			{ name: 'renderIncludingLoad', unit: 's', value: render.secondsIncludingLoad },
			{ name: 'sampledGpuMemory', unit: 'GiB', value: render.sampledGpuMemoryGiB }
		);
	}
	const run: RecipeRun = {
		id,
		revisionId: config.id,
		workloadId: row.workload,
		testedAt: row.testedAt,
		timeSource: row.timeSource,
		status: 'passed',
		supplemental: row.supplemental,
		system: {
			accelerator,
			bareMetal: benchmark?.bareMetal ?? render?.bareMetal,
			hostMemoryGiB: benchmark?.hostMemoryGiB,
			software: render ? { rocm: render.rocmVersion } : undefined,
		},
		evidence: benchmark?.method ? { method: benchmark.method } : undefined,
		metrics,
	};
	return { config, run };
}

function sourceKey(engine: string, checkpoint: string, source: string) {
	return JSON.stringify([engine, checkpoint, source]);
}

// A late measurement may still refer to a retired recipe or an older source URL.
function priorSources(history: HistoryIndex) {
	const sources = new Map<string, string>();
	for (const config of history.revisions.values()) {
		if (config.kind === 'catalog' && config.source) {
			sources.set(
				sourceKey(config.engine.id, config.model.checkpoint, config.source),
				config.recipeId
			);
		}
	}
	return sources;
}

interface SnapshotInputs {
	catalog?: ReturnType<typeof catalogRevisions>;
	record?: Omit<RecipeBatch, 'schemaVersion' | 'recordedAt'>;
	results?: readonly unknown[];
}

export function pendingSnapshot(
	history: HistoryIndex,
	{ catalog = catalogRevisions(), results = published, record }: SnapshotInputs = {}
): RecipeBatch {
	const recordedAt = new Date().toISOString();
	const { revisions, workloads } = inferenceXHistory(history, catalog);
	if (record) {
		revisions.push(...record.revisions);
		workloads.push(...record.workloads);
	}
	const runs = record?.runs.slice() ?? [];
	// A detailed measurement may arrive with its public summary in the same import.
	const recordedIds = new Set(runs.map(({ id }) => id));
	const currentIds = new Set<string>();
	const bySource = priorSources(history);
	for (const recipe of catalog) {
		const { source, recipeId } = recipe;
		if (!source || currentIds.has(recipeId)) {
			throw new Error(`Ambiguous catalog recipe: ${recipeId}`);
		}
		currentIds.add(recipeId);
		bySource.set(sourceKey(recipe.engine.id, recipe.model.checkpoint, source), recipeId);
		const previous = history.current.get(recipeId);
		if (!previous || fingerprint({ ...previous, id: undefined }) !== fingerprint(recipe)) {
			revisions.push({ ...recipe, id: `${recipeId}@${recordedAt}` });
		}
	}
	const retired = Array.from(history.current.keys()).filter(
		(key) => key.startsWith(CATALOG_PREFIX) && !currentIds.has(key)
	);
	for (const result of results) {
		const id = `sweep:${fingerprint(result)}`;
		if (history.runs.has(id) || recordedIds.has(id)) {
			continue;
		}
		const row = sweep.parse(result);
		const recipeId = bySource.get(sourceKey(row.engine, row.checkpoint, row.source));
		if (!recipeId) {
			throw new Error(`Missing recipe for test result: ${row.source}`);
		}
		const { config, run } = importResult(row, id, recipeId);
		recordedIds.add(id);
		revisions.push(config);
		runs.push(run);
	}
	if (record) {
		retired.push(...record.retired);
	}
	return {
		schemaVersion: 1,
		recordedAt,
		workloads,
		comparisons: record?.comparisons,
		revisions,
		retired,
		runs,
	};
}
