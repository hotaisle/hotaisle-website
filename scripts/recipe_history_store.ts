import { createHash } from 'node:crypto';
import type { FileHandle } from 'node:fs/promises';
import { link, mkdir, open, readdir, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'astro/zod';

const WRITE_TIMEOUT_MS = 5000;
const LOCK_INTERVAL_MS = 50;
const text = z.string().trim().min(1);
const utc = z.iso.datetime();
const properties = z.record(text, z.json());
const versions = z.record(text, text);
const accelerator = z.strictObject({ model: text, count: z.int().positive() });
const launch = z.strictObject({
	runtime: text,
	commands: z.array(z.string().min(1)).nonempty().optional(),
	argv: z.array(z.string()).nonempty().optional(),
	environment: z.record(text, z.string()).optional(),
	settings: properties.optional(),
	setup: z.string().optional(),
});

// A recipe is a stable lineage, not a URL, engine version or checkpoint. Only
// catalog revisions change the default. Experiments can precede promotion.
const revision = z
	.strictObject({
		id: text,
		recipeId: text,
		kind: z.enum(['catalog', 'experiment', 'historical']),
		source: z.url().optional(),
		model: z.strictObject({
			checkpoint: text,
			revision: text,
			format: text.optional(),
			precision: text.optional(),
			artifacts: versions.optional(),
		}),
		engine: z.strictObject({
			id: text,
			version: text.optional(),
			commit: text.optional(),
			image: text.optional(),
			patches: z.array(text).optional(),
			libraries: versions.optional(),
		}),
		accelerator: accelerator.optional(),
		launch: launch.optional(),
	})
	.refine(({ kind, launch: spec }) => kind === 'historical' || spec?.commands || spec?.argv, {
		message: 'Record the actual launch commands or argv for a new revision',
	});

const workload = z.strictObject({ id: text, task: text, parameters: properties });
const comparison = z.strictObject({
	id: text,
	revisionIds: z.array(text).min(2),
	workloadId: text,
	concurrencies: z.array(z.int().positive()).nonempty(),
	metric: z.strictObject({ name: text, unit: text, direction: z.enum(['higher', 'lower']) }),
	minLeadPercent: z.number().min(0).lt(100),
});
const metric = z.strictObject({
	name: text,
	unit: text,
	value: z.number(),
	concurrency: z.int().positive().optional(),
	statistic: text.optional(),
	samples: z.array(z.number()).nonempty().optional(),
});
const run = z
	.strictObject({
		id: text,
		revisionId: text,
		workloadId: text,
		comparison: z
			.strictObject({ id: text, round: text, inputSha256: z.hash('sha256').optional() })
			.optional(),
		testedAt: utc,
		timeSource: text,
		system: z.strictObject({
			accelerator: accelerator.optional(),
			nodes: z.int().positive().optional(),
			bareMetal: z.boolean().optional(),
			hostMemoryGiB: z.number().positive().optional(),
			software: versions.optional(),
			hardware: properties.optional(),
		}),
		status: z.enum(['passed', 'failed', 'skipped']),
		reason: text.optional(),
		supplemental: z.boolean().optional(),
		metrics: z.array(metric),
		evidence: properties.optional(),
	})
	.refine(({ status, reason }) => status === 'passed' || reason, {
		message: 'Record why the attempt failed or was skipped',
	});

const batch = z.strictObject({
	schemaVersion: z.literal(1),
	recordedAt: z.iso.datetime({ precision: 3 }),
	workloads: z.array(workload).default([]),
	// Absent on earlier batches: defaulting to [] would change their hashes.
	comparisons: z.array(comparison).nonempty().optional(),
	revisions: z.array(revision).default([]),
	retired: z.array(text).default([]),
	runs: z.array(run).default([]),
});

export const recordSchema = batch
	.omit({ schemaVersion: true, recordedAt: true })
	.refine(
		({ revisions }) =>
			revisions.every(({ engine }) => engine.version || engine.commit || engine.image),
		{
			message: 'Identify the engine build by version, commit or image',
		}
	)
	.refine(
		({ revisions, retired }) =>
			!(
				revisions.some(
					(item) => item.kind === 'catalog' && item.recipeId.startsWith('wif:')
				) || retired.some((id) => id.startsWith('wif:'))
			),
		{
			message:
				'Use snapshot to change the website catalog; use experiment for alternate builds',
		}
	)
	.refine(
		({ workloads, revisions, retired, runs, comparisons }) =>
			comparisons || workloads.length + revisions.length + retired.length + runs.length > 0,
		{
			message: 'Supply at least one workload, comparison, revision, retirement or run',
		}
	);
export type RecipeWorkload = z.infer<typeof workload>;
export type RecipeComparison = z.infer<typeof comparison>;
export type RecipeBatch = z.infer<typeof batch>;
export type RecipeRevision = z.infer<typeof revision>;
export type RecipeRun = z.infer<typeof run>;

// Hash JSON values, not formatting or object key order. Argument and command
// order, including whitespace inside commands, is significant.
export function fingerprint(value: unknown) {
	const json = JSON.stringify(value, (_, item: unknown) => {
		if (item && typeof item === 'object' && !Array.isArray(item)) {
			return Object.fromEntries(
				Object.keys(item)
					.sort()
					.map((key) => [key, Reflect.get(item, key)])
			);
		}
		return item;
	});
	return createHash('sha256').update(json).digest('hex');
}

function insert<T extends { id: string }>(records: Map<string, T>, record: T) {
	if (records.has(record.id)) {
		throw new Error(`Duplicate history ID: ${record.id}`);
	}
	records.set(record.id, record);
}

function applyCatalogChanges(entry: RecipeBatch, current: Map<string, RecipeRevision>) {
	const changed = new Set<string>();
	for (const id of entry.retired) {
		if (!current.delete(id)) {
			throw new Error(`Cannot retire inactive recipe: ${id}`);
		}
		changed.add(id);
	}
	for (const config of entry.revisions) {
		if (config.kind !== 'catalog') {
			continue;
		}
		if (changed.has(config.recipeId)) {
			throw new Error(`Conflicting catalog changes: ${config.recipeId}`);
		}
		changed.add(config.recipeId);
		current.set(config.recipeId, config);
	}
}

const IMAGE_DIGEST = /^(?:[^\s@]+@)?sha256:[\da-f]{64}$/u;
const COMMAND_DIGEST = /@sha256:[\da-f]{64}(?=$|[\s'";&|)])/u;
const FLOATING_REVISION = /^(?:main|master|latest|nightly|head)$/iu;

function fixedRevision(value: string | undefined) {
	return value !== undefined && !FLOATING_REVISION.test(value);
}

// Require the same weights and GPU budget. Engine, cache and launch options
// are the variables being compared, not part of the grouping key.
export function comparisonKey({
	model,
	accelerator: gpu,
	engine,
	launch: spec,
	kind,
}: RecipeRevision) {
	if (
		!(gpu && spec) ||
		kind === 'historical' ||
		!fixedRevision(model.revision) ||
		spec.settings?.syntheticAcceptanceLength !== undefined
	) {
		return;
	}
	const pinned = engine.image
		? IMAGE_DIGEST.test(engine.image)
		: fixedRevision(engine.commit) ||
			fixedRevision(engine.version) ||
			spec.commands?.some((line) => COMMAND_DIGEST.test(line));
	if (pinned) {
		return fingerprint([model.checkpoint, model.revision, model.format, model.artifacts, gpu]);
	}
}

function validateComparison(
	item: RecipeComparison,
	revisions: Map<string, RecipeRevision>,
	workloads: Map<string, RecipeWorkload>
) {
	const { id, workloadId, revisionIds, concurrencies } = item;
	const samples = workloads.get(workloadId)?.parameters.measuredBatches;
	if (
		typeof samples !== 'number' ||
		!Number.isSafeInteger(samples) ||
		samples < 3 ||
		new Set(revisionIds).size !== revisionIds.length ||
		new Set(concurrencies).size !== concurrencies.length
	) {
		throw new Error(`Invalid comparison workload, repetitions or duplicate entries: ${id}`);
	}
	const keys = new Set<string>();
	const precisions = new Set<string>();
	for (const revisionId of revisionIds) {
		const candidate = revisions.get(revisionId);
		const key = candidate && comparisonKey(candidate);
		if (!(key && candidate)) {
			throw new Error(`Missing or ineligible comparison revision: ${revisionId}`);
		}
		keys.add(key);
		if (candidate.model.precision) {
			precisions.add(candidate.model.precision.toUpperCase());
		}
	}
	if (keys.size !== 1 || precisions.size > 1) {
		throw new Error(`Mismatched weights or GPU budget in comparison: ${id}`);
	}
}

function validateAttempt(result: RecipeRun, comparisons: Map<string, RecipeComparison>) {
	if (!result.comparison) {
		return;
	}
	const group = comparisons.get(result.comparison.id);
	if (group?.workloadId !== result.workloadId || !group.revisionIds.includes(result.revisionId)) {
		throw new Error(`Run does not belong to comparison: ${result.id}`);
	}
}

export function indexHistory(batches: readonly RecipeBatch[]) {
	const revisions = new Map<string, RecipeRevision>();
	const current = new Map<string, RecipeRevision>();
	const workloads = new Map<string, z.infer<typeof workload>>();
	const comparisons = new Map<string, RecipeComparison>();
	const runs = new Map<string, RecipeRun>();
	let lastTime = '';
	for (const entry of batches) {
		if (entry.recordedAt <= lastTime) {
			throw new Error(`Ambiguous or backdated history batch: ${entry.recordedAt}`);
		}
		lastTime = entry.recordedAt;
		for (const test of entry.workloads) {
			insert(workloads, test);
		}
		applyCatalogChanges(entry, current);
		for (const config of entry.revisions) {
			insert(revisions, config);
		}
		for (const item of entry.comparisons ?? []) {
			validateComparison(item, revisions, workloads);
			insert(comparisons, item);
		}
		for (const result of entry.runs) {
			if (!(revisions.has(result.revisionId) && workloads.has(result.workloadId))) {
				throw new Error(`Unknown revision or workload for run: ${result.id}`);
			}
			validateAttempt(result, comparisons);
			insert(runs, result);
		}
	}
	return { current, revisions, workloads, runs, comparisons };
}

export type HistoryIndex = ReturnType<typeof indexHistory>;

function filename(entry: RecipeBatch) {
	return `${entry.recordedAt.replaceAll(':', '-')}-${fingerprint(entry)}.json`;
}

export async function readBatches(directory: string) {
	const names = (await readdir(directory)).filter((name) => name.endsWith('.json')).sort();
	return await Promise.all(
		names.map(async (name) => {
			const entry = batch.parse(JSON.parse(await readFile(join(directory, name), 'utf8')));
			if (filename(entry) !== name) {
				throw new Error(`Changed recipe history: ${name}. Append a new batch instead.`);
			}
			return entry;
		})
	);
}

// A check and a sweep can finish together. Take the lock before reading history
// so the second writer sees the first writer's run IDs and catalog revisions.
async function acquireWriter(
	path: string,
	deadline = performance.now() + WRITE_TIMEOUT_MS
): Promise<FileHandle> {
	try {
		return await open(path, 'wx');
	} catch (error) {
		if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
			throw error;
		}
		if (performance.now() >= deadline) {
			throw new Error(`Recipe history busy: ${path}. Remove it only if the writer stopped.`, {
				cause: error,
			});
		}
		await delay(LOCK_INTERVAL_MS);
		return await acquireWriter(path, deadline);
	}
}

export async function appendBatch(
	directory: string,
	prepare: (history: HistoryIndex) => RecipeBatch
) {
	await mkdir(directory, { recursive: true });
	const pending = join(directory, '.pending');
	const writer = await acquireWriter(pending);
	try {
		const previous = await readBatches(directory);
		const history = indexHistory(previous);
		const entry = batch.parse(prepare(history));
		const { workloads, revisions, retired, runs, comparisons } = entry;
		if (
			!(workloads.length || revisions.length || retired.length || runs.length || comparisons)
		) {
			return { current: history.current.size, runs: history.runs.size };
		}
		indexHistory([...previous, entry]);
		const name = filename(entry);
		const json = Buffer.from(JSON.stringify(entry, null, '\t'));
		// Only the CLI writer needs Bun. Astro reads the archive under Node.
		const formatted = await globalThis.Bun
			.$`bun run biome format --stdin-file-path=${name} < ${json}`
			.cwd(join(import.meta.dirname, '..'))
			.text();
		await writer.writeFile(formatted);
		// Readers see only complete JSON. link, unlike rename, cannot replace a batch.
		await link(pending, join(directory, name));
		return name;
	} finally {
		await writer.close();
		await unlink(pending);
	}
}
