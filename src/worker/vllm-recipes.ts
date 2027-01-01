import { repositoryId } from '@/lib/fit-models.ts';
import { checkModels, ENGINES } from '@/lib/model-fit.ts';
import type { RecipeLink, ServingRecipe } from '@/lib/serving-recipes.ts';
import { VLLM_ORIGIN } from '@/lib/serving-recipes.ts';
import { isRecord, readBoundedJson } from '@/worker/form-request.ts';
import type { HubFetch } from '@/worker/hugging-face.ts';
import { ModelLookupError, requireAvailableModel } from '@/worker/hugging-face.ts';
import type { ContainerOptions } from '@/worker/recipe-commands.ts';
import { dockerPrefix, LINE, singleQuote } from '@/worker/recipe-commands.ts';

const UNSUPPORTED =
	'Use the original vLLM guide for this configuration. We can’t generate its launch commands here.';
const WRONG_GPU =
	'This recipe doesn’t offer the selected configuration on MI300X. Choose MI300X on vLLM Recipes and copy the new link.';
const IMAGE = /^(?:docker\.io\/)?vllm\/vllm-openai-rocm(?::[\w.-]+|@sha256:[0-9a-f]{64})$/u;
const ENV_NAME =
	/^(?:GPU_MAX_HW_QUEUES|(?:VLLM|HSA|ROCR|HIP|AITER|NCCL|GLOO|TORCH|PYTORCH|AMDGCN|INKLING|SAFETENSORS)_[A-Z0-9_]+)$/u;
const PLAIN = /^[\w./,:=+@-]+$/u;
const PRINTABLE = /^[ -~]+$/u;
const CONTINUATION = /\\\n/gu;
const SPACES = /\s+/u;
const MAX_BYTES = 131_072;
const MAX_NODES = 64;
const SERVED_NAMES = new Map([
	['nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16', 'nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B'],
	['inclusionAI/Ring-1T-FP8', 'Ring-1T-FP8'],
]);
const SERVED_MODEL = '--served-model-name';
const INSPECTED_OPTIONS = [
	SERVED_MODEL,
	'--trust-remote-code',
	'--tensor-parallel-size',
	'--pipeline-parallel-size',
	'--num-gpus',
	'--data-parallel-size',
	'--port',
	'--host',
	'--headless',
	'--config',
	'--model-tag',
] as const;
const { port: DEFAULT_PORT } = ENGINES.vllm;

function requireRecipe(condition: unknown, message = UNSUPPORTED): asserts condition {
	if (!condition) {
		throw new ModelLookupError(message);
	}
}

function serveArgs(value: unknown): string[] {
	requireRecipe(Array.isArray(value) && value[0] === 'vllm' && value[1] === 'serve');
	const id = repositoryId(value[2]);
	requireRecipe(id && id === value[2]);
	requireAvailableModel(id);
	requireRecipe(value.every((arg) => typeof arg === 'string' && PRINTABLE.test(arg)));
	for (const arg of value.slice(3)) {
		const name = optionName(arg);
		if (name.startsWith(SERVED_MODEL)) {
			requireRecipe(arg === SERVED_MODEL);
		}
		// A config file or second model argument can override the inspected checkpoint.
		requireRecipe(name !== '--config' && name !== '--model' && name !== '--model-tag');
		// argparse accepts long-option abbreviations. Only full spellings can
		// be checked consistently here as vLLM adds and changes other options.
		if (name.startsWith('--')) {
			requireRecipe(
				!INSPECTED_OPTIONS.some((option) => option !== name && option.startsWith(name))
			);
		}
	}
	return value;
}

// Omni publishes shell text, not argv. Accept only plain words or single-quoted
// JSON objects, then quote the parsed arguments ourselves when rendering.
function omniArgument(arg: string) {
	if (PLAIN.test(arg)) {
		return arg;
	}
	const json = arg.slice(1, -1);
	requireRecipe(arg.startsWith("'{") && arg.endsWith("}'") && !json.includes("'"));
	try {
		requireRecipe(isRecord(JSON.parse(json)));
	} catch (cause) {
		throw new ModelLookupError(UNSUPPORTED, { cause });
	}
	return json;
}

// Omni leaves the task null for models without a task selector.
function isOmni(
	data: Record<string, unknown>
): data is Record<string, unknown> & { command: string } {
	return (
		data.deploy_type === undefined &&
		(data.task === null || typeof data.task === 'string') &&
		typeof data.command === 'string'
	);
}

function nodeCommands(data: Record<string, unknown>): { nodes: string[][]; directory?: string } {
	if (data.deploy_type === 'single_node' && data.node_count === 1) {
		return { nodes: [serveArgs(data.argv)] };
	}
	if (data.deploy_type === 'multi_node') {
		const workers = data.worker_argvs;
		requireRecipe(Array.isArray(workers) && workers.length > 0 && workers.length < MAX_NODES);
		requireRecipe(workers.length + 1 === data.node_count);
		return { nodes: [serveArgs(data.head_argv), ...workers.map(serveArgs)] };
	}
	requireRecipe(isOmni(data));
	const args = data.command.replaceAll(CONTINUATION, ' ').trim().split(SPACES).map(omniArgument);
	requireRecipe(args.includes('--omni'));
	// Some Omni recipes require a local download. Only substitute the documented
	// placeholder for this repository, never a path supplied by a remote command.
	const id = repositoryId(data.hf_id);
	const directory = id?.split('/')[1];
	if (id && directory && args[2] === `/path/to/${directory}`) {
		requireRecipe(!data.docker_image);
		args[2] = id;
		return { nodes: [serveArgs(args)], directory };
	}
	return { nodes: [serveArgs(args)] };
}

function optionName(arg: string) {
	const [name] = arg.split('=', 1);
	// vLLM's FlexibleArgumentParser accepts underscores in long option names.
	return name.startsWith('--') ? name.replaceAll('_', '-') : name;
}

function numericFlag(args: string[], names: string[], fallback: number) {
	// Match argparse's final occurrence, including mixed short and long aliases.
	const index = args.findLastIndex((arg) => names.includes(optionName(arg)));
	if (index < 0) {
		return fallback;
	}
	const equals = args[index].indexOf('=');
	const value = Number(equals < 0 ? args[index + 1] : args[index].slice(equals + 1));
	requireRecipe(Number.isSafeInteger(value) && value > 0 && value <= 65_535);
	return value;
}

function gpuCount(args: string[]) {
	if (args.includes('--omni')) {
		return numericFlag(args, ['--num-gpus'], 0) || null;
	}
	const tensor = numericFlag(args, ['--tensor-parallel-size', '-tp'], 1);
	const pipeline = numericFlag(args, ['--pipeline-parallel-size', '-pp'], 1);
	const data = numericFlag(args, ['--data-parallel-size', '-dp'], 1);
	return tensor * pipeline * data;
}

function quote(value: string) {
	return PLAIN.test(value) ? value : singleQuote(value);
}

function environment(env: unknown, docker: boolean, reviewed: boolean) {
	requireRecipe(isRecord(env));
	return Object.entries(env).map(([key, value]) => {
		const threads = reviewed && key === 'OMP_NUM_THREADS' && value === '4';
		requireRecipe(
			(threads || ENV_NAME.test(key)) && typeof value === 'string' && PRINTABLE.test(value)
		);
		if (!docker && value === '$IFACE_NAME') {
			return `${key}="\${IFACE_NAME:?Set IFACE_NAME}"`;
		}
		return `${docker ? '-e ' : ''}${key}=${quote(value)}`;
	});
}

// Rebuild from argv rather than trusting shell text or the privileged, publicly
// published ports in the upstream Docker examples. Bind only on host loopback.
function launch(args: string[], env: string[], docker: string, directory?: string) {
	const model = directory ? `./${directory}` : args[2];
	const parts = docker ? [`${docker} serve ${model}`] : [...env, `vllm serve ${model}`];
	for (let i = 3; i < args.length; i += 1) {
		const arg = args[i];
		if (arg === '--host' || arg.startsWith('--host=')) {
			if (arg === '--host') {
				i += 1;
			}
			continue;
		}
		if (arg.startsWith('-')) {
			parts.push(quote(arg));
		} else {
			const value = !docker && arg === '$HEAD_IP' ? `"\${HEAD_IP:?Set HEAD_IP}"` : quote(arg);
			parts[parts.length - 1] += ` ${value}`;
		}
	}
	if (!args.includes('--headless')) {
		parts.push(`--host ${docker ? '0.0.0.0' : '127.0.0.1'}`);
	}
	return parts.join(LINE);
}

// The router is a second process, not a flag on vllm serve. Its upstream
// command is free-form shell, so derive its local endpoints from the engine.
function routerCommand(companions: unknown, head: string[], port: number) {
	if (companions === undefined || (Array.isArray(companions) && !companions.length)) {
		return;
	}
	requireRecipe(
		Array.isArray(companions) &&
			companions.length === 1 &&
			isRecord(companions[0]) &&
			companions[0].feature === 'strategy:single_node_dep' &&
			companions[0].label === 'vLLM Router' &&
			companions[0].after === true,
		'This configuration needs additional services. Follow the full setup on vLLM Recipes.'
	);
	const ranks = numericFlag(head, ['--data-parallel-size', '-dp'], 1);
	requireRecipe(ranks > 1 && port !== DEFAULT_PORT);
	return [
		'vllm-router',
		`--host 127.0.0.1 --port ${DEFAULT_PORT}`,
		'--policy consistent_hash',
		`--intra-node-data-parallel-size ${ranks}`,
		`--worker-urls http://127.0.0.1:${port}`,
		'--worker-startup-timeout-secs 1800',
	].join(LINE);
}

function launchNote(checkpoint: string, servedModelName?: string, directory?: string) {
	if (servedModelName) {
		return `Use ${servedModelName} as the model ID in API requests. Keep ${checkpoint} in the launch command.`;
	}
	if (directory) {
		return `Download the model with \`hf download ${checkpoint} --local-dir ./${directory}\`. Start the server from the same working directory. See the original recipe for the ROCm setup.`;
	}
}

export function buildRecipe(
	data: Record<string, unknown>,
	source: string,
	container?: ContainerOptions
): ServingRecipe {
	const { nodes, directory } = nodeCommands(data);
	const [head] = nodes;
	// The public launch policy checks the resolved checkpoint for the entire recipe.
	requireRecipe(nodes.every((args) => args[2] === head[2]));
	const port = numericFlag(head, ['--port', '-p'], DEFAULT_PORT);
	const router = routerCommand(data.companions, head, port);
	const checkPort = router ? DEFAULT_PORT : port;
	const image = nodes.length === 1 && data.docker_image ? data.docker_image : '';
	requireRecipe(typeof image === 'string' && (!image || IMAGE.test(image)));
	const gpus = gpuCount(head);
	const servedModelName = SERVED_NAMES.get(head[2]);
	if (servedModelName) {
		// vLLM accepts multiple names. Keep one reviewed ID, never an arbitrary alias.
		const index = head.indexOf(SERVED_MODEL);
		const next = head[index + 2];
		const page = new URL(source);
		page.searchParams.sort();
		requireRecipe(
			page.href === `${VLLM_ORIGIN}/${head[2]}?hardware=mi300x&variant=default` &&
				data.deploy_type === 'single_node' &&
				image &&
				!router &&
				!head.includes('--omni') &&
				gpus === 8 &&
				index >= 3 &&
				index === head.lastIndexOf(SERVED_MODEL) &&
				head[index + 1] === servedModelName &&
				(next === undefined || next.startsWith('--'))
		);
	} else {
		requireRecipe(nodes.every((args) => !args.includes(SERVED_MODEL)));
	}
	const env = environment(data.env, !!image, !!container);
	const docker = image ? dockerPrefix(image, port, env, 'vllm', container) : '';
	let runtime: ServingRecipe['runtime'] = 'vLLM';
	if (image) {
		runtime = 'Docker';
	} else if (head.includes('--omni')) {
		runtime = 'vLLM-Omni';
	}
	return {
		engine: 'vLLM',
		source,
		checkpoint: head[2],
		...(servedModelName && { servedModelName }),
		commands: nodes.map((args) => launch(args, env, docker, directory)),
		note: launchNote(head[2], servedModelName, directory),
		routerCommand: router,
		port: checkPort,
		checkCommand: checkModels(checkPort),
		gpus,
		runtime,
		trustRemoteCode: nodes.some((args) =>
			args.some((arg) => optionName(arg) === '--trust-remote-code')
		),
	};
}

export async function loadVllmRecipe(
	{ id, page }: RecipeLink,
	request: HubFetch
): Promise<ServingRecipe> {
	requireRecipe(page.searchParams.get('hardware') === 'mi300x', WRONG_GPU);
	requireAvailableModel(id);
	const endpoint = new URL(page);
	endpoint.pathname += '.json';
	const response = await request(endpoint.href, {
		redirect: 'manual',
		signal: AbortSignal.timeout(12_000),
	});
	if (response.status === 404) {
		throw new ModelLookupError('Recipe not found. Copy a model page link from vLLM Recipes.');
	}
	if (!response.ok) {
		throw new ModelLookupError('vLLM Recipes is unavailable. Try again later.', {
			status: 503,
		});
	}
	const data = await readBoundedJson(response, MAX_BYTES);
	requireRecipe(isRecord(data) && data.hf_id === id && isRecord(data.selection));
	// An unsupported query can return HTTP 200 with a different GPU or topology.
	const { selection } = data;
	requireRecipe(data.hardware === 'mi300x' && selection.hardware === 'mi300x', WRONG_GPU);
	const variant = page.searchParams.get('variant');
	requireRecipe(
		(!variant || selection.variant === variant) &&
			((selection.adjusted === undefined && isOmni(data)) ||
				(Array.isArray(selection.adjusted) && selection.adjusted.length === 0)),
		'vLLM substituted different settings. Check your MI300X configuration and copy the updated link.'
	);
	return buildRecipe(data, page.href);
}
