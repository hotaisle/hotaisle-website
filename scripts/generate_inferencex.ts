import assert from 'node:assert/strict';
import { write, YAML } from 'bun';
import { isRecord } from '@/worker/form-request.ts';

const COMMIT = '3aaeaa10d71ebf308435013ee8a91caf0d02ff65';
const UPSTREAM = `https://raw.githubusercontent.com/SemiAnalysisAI/InferenceX/${COMMIT}`;
const ROOT = 'inferencex-e2e/benchmarks/single_node/srt-slurm-recipes';
const OUTPUT = new URL('../src/data/recipes/inferencex.json', import.meta.url);
const CONFIGS: Record<string, string> = {
	'dsr1-fp8-mi300x-sglang': 'dsr1',
	'glm5.3flash-fp8-mi300x-sglang-agentic-mtp': 'glm53flash',
	'dsv41flash-fp4-mi300x-vllm-agentic-dspark': 'dsv41flash',
};
const ZIP = 'zip_override_concurrency';
const IMAGE = /^[\w./-]+:[\w.-]+@sha256:[a-f0-9]{64}$/u;
const ENV_NAME = /^[A-Z_][A-Z0-9_]*$/u;
const OPTION = /^[a-z][a-z0-9-]*$/u;
const LOCAL_OPTIONS = ['host', 'port', 'model', 'model-path'];

type Fields = Record<string, unknown>;

interface Point {
	concurrency: number;
	hostCache?: string;
	override: string;
}

interface Launch {
	ep: number;
	gpus: number;
	patch?: { args: Fields; env: Fields };
	points: Point[];
}

function mapping(value: unknown) {
	assert(isRecord(value), 'Expected a YAML mapping');
	return value;
}

function text(value: unknown) {
	assert(typeof value === 'string' && value.length > 0, 'Expected a nonempty YAML string');
	return value;
}

async function load(path: string) {
	const response = await fetch(`${UPSTREAM}/${path}`, { signal: AbortSignal.timeout(30_000) });
	if (!response.ok) {
		throw new Error(`${path}: HTTP ${response.status}`);
	}
	return mapping(YAML.parse(await response.text()));
}

// Only the single aggregate server belongs in a launch, never benchmark env or setup scripts.
function server(roles: unknown) {
	const { agg, ...otherRoles } = mapping(roles);
	const { args, env = {}, nodes = 1, ...other } = mapping(agg);
	assert.deepEqual(otherRoles, {});
	assert.deepEqual(other, {});
	assert.equal(nodes, 1);
	return { args: mapping(args), env: mapping(env) };
}

function environment(fields: Fields) {
	const env: Record<string, string> = {};
	for (const [key, value] of Object.entries(fields)) {
		assert.match(key, ENV_NAME);
		env[key] = text(value);
	}
	return env;
}

function argv(fields: Fields, checkpoint: string) {
	// The local launcher supplies the checkpoint, tokenizer, revision and API name.
	const { 'served-model-name': name, 'tokenizer-path': tokenizer, revision, ...options } = fields;
	assert.equal(name, checkpoint);
	if (revision !== undefined || tokenizer !== undefined) {
		assert.equal(revision, '46a050bec13002ad29ee795c16e61cf4fa3c4a9c');
		assert(text(tokenizer).endsWith(`/snapshots/${revision}`));
	}
	const args: string[] = [];
	for (const [key, value] of Object.entries(options)) {
		assert(OPTION.test(key) && !LOCAL_OPTIONS.includes(key), `Unsupported option: ${key}`);
		if (value === false) {
			// SGLang's --enable-metrics is store_true, off by default, with no --no- form.
			assert.equal(key, 'enable-metrics');
			continue;
		}
		args.push(`--${key}`);
		if (value !== true) {
			assert(typeof value === 'string' || Number.isFinite(value), `Invalid --${key}`);
			args.push(String(value));
		}
	}
	return args;
}

function benchmark(block: Fields) {
	return mapping(mapping(block.benchmark ?? {}).env ?? {});
}

// R1 zips the benchmark concurrency alone. AgentX instead selects an explicit GLM
// override per point or matches V4.1 overrides by tensor parallelism and concurrency.
function points(space: Fields, overrides: Fields, file: string): Point[] {
	const [source, selector] = text(space['srt-recipe']).split(':');
	assert.equal(source, file);
	const list = space['conc-list'];
	if (!list) {
		const zip = mapping(overrides[ZIP]);
		const { CONC } = benchmark(zip);
		assert(Array.isArray(CONC) && !zip.roles && !selector);
		const values = CONC.map(Number);
		assert.equal(values[0], space['conc-start']);
		assert.equal(values.at(-1), space['conc-end']);
		return values.map((concurrency) => ({ concurrency, override: ZIP }));
	}
	assert(Array.isArray(list));
	return list.map((concurrency: number) => {
		const override = selector ?? `override_tp${space.tp}_c${concurrency}`;
		const env = benchmark(mapping(overrides[override]));
		if (!selector) {
			assert.equal(env.CONC, String(concurrency));
		}
		const point: Point = { concurrency, override };
		if (space['kv-offloading'] === 'dram') {
			assert.equal(env.KV_OFFLOADING, 'dram');
			point.hostCache = text(env.KV_OFFLOAD_DRAM_SIZE);
		}
		return point;
	});
}

function groupLaunches(slug: string, searches: Fields[], overrides: Fields, file: string) {
	const launches = new Map<string, Launch>();
	const used = new Set<string>();
	for (const space of searches) {
		const { 'gpus-per-worker': gpus, ep = 1 } = space;
		assert((gpus === 4 || gpus === 8) && space.tp === gpus && typeof ep === 'number');
		for (const point of points(space, overrides, file)) {
			const { concurrency, override } = point;
			assert(Number.isSafeInteger(concurrency) && concurrency > 0);
			used.add(override);
			const { roles } = mapping(overrides[override]);
			const patch = roles ? server(roles) : undefined;
			const suffix = slug === 'glm53flash' ? `-c${concurrency}` : '';
			const id: string = `inferencex-${slug}-tp${gpus}${suffix}`;
			const previous = launches.get(id);
			if (previous) {
				// New tuning differences need separate launches, never silently dropped flags.
				assert.deepEqual(previous.patch, patch, id);
				assert.equal(previous.ep, ep);
				assert(!previous.points.some((p) => p.concurrency === concurrency));
				previous.points.push(point);
			} else {
				launches.set(id, { gpus, ep, patch, points: [point] });
			}
		}
	}
	assert.deepEqual(used, new Set(Object.keys(overrides)), `Unmapped override in ${file}`);
	return launches;
}

async function importConfig([config, entry]: [string, Fields]) {
	const slug = CONFIGS[config];
	assert(slug && entry.multinode === false, `Unhandled MI300X config: ${config}`);
	const checkpoint = text(entry.model);
	const image = text(entry.image);
	assert.match(image, IMAGE);
	const { framework, precision } = entry;
	assert(framework === 'sglang' || framework === 'vllm');
	assert(precision === 'fp8' || precision === 'fp4');
	const scenarios = Object.values(mapping(entry.scenarios));
	assert(scenarios.length === 1 && Array.isArray(scenarios[0]) && scenarios[0].length === 1);
	const searches = mapping(scenarios[0][0])['search-space'];
	assert(Array.isArray(searches) && searches.length > 0);
	const [file] = text(mapping(searches[0])['srt-recipe']).split(':');
	const path = `${ROOT}/${text(entry['srt-recipe-dir'])}/${file}`;
	const { schema, base: raw, ...overrides } = await load(path);
	const base = mapping(raw);
	assert.equal(schema ?? base.schema, 2);
	assert.equal(mapping(base.resources).gpu_type, 'mi300x');
	assert.equal(isRecord(base.engine) ? base.engine.type : base.engine, framework);
	const defaults = server(base.roles);
	const launches = groupLaunches(slug, searches.map(mapping), overrides, file);
	return Array.from(launches, ([id, { gpus, ep, patch, points: selected }]) => {
		const flags = { ...defaults.args, ...patch?.args };
		assert.equal(flags['tensor-parallel-size'], gpus);
		assert.equal(flags['expert-parallel-size'] ?? 1, ep);
		assert.equal(flags['enable-hierarchical-cache'] ?? false, Boolean(selected[0].hostCache));
		return {
			id,
			config,
			path,
			checkpoint,
			engine: framework === 'sglang' ? 'SGLang' : 'vLLM',
			precision: precision.toUpperCase(),
			image,
			gpus,
			env: environment({ ...defaults.env, ...patch?.env }),
			args: argv(flags, checkpoint),
			points: selected,
		};
	});
}

const master = await load('inferencex-e2e/configs/amd-master.yaml');
const configs = Object.entries(master)
	.map(([key, entry]): [string, Fields] => [key, mapping(entry)])
	.filter(([key, entry]) => key.includes('mi300x') || text(entry.runner).includes('mi300x'));
assert.equal(configs.length, Object.keys(CONFIGS).length, 'MI300X config set changed');
const recipes = (await Promise.all(configs.map(importConfig))).flat();
const count = recipes.reduce((sum, recipe) => sum + recipe.points.length, 0);
assert.equal(recipes.length, 12, 'Unexpected number of MI300X server launches');
assert.equal(count, 29, 'Unexpected number of MI300X benchmark points');
await write(OUTPUT, `${JSON.stringify({ commit: COMMIT, recipes }, null, '\t')}\n`);
console.log(`Imported ${recipes.length} InferenceX MI300X launches covering ${count} points.`);
