import type vllm from '@/data/recipes/vllm.json';
import { repositoryId } from '@/lib/fit-models.ts';
import { MACHINE_SETUP } from '@/lib/inference-recipes.ts';
import { mi300xRental } from '@/lib/model-fit.ts';
import { PENANCE_MODEL } from '@/lib/penance.ts';
import type { RecipeSnapshot } from '@/lib/recipe-memory.ts';
import { ggufVariant } from '@/lib/step-gguf.ts';

export const VLLM_ORIGIN = 'https://recipes.vllm.ai';
export const VLLM_BROWSE = `${VLLM_ORIGIN}/browse?q=mi300x`;
export const TEMPLATE_REVISION = 'f44867c7b64cbc803286ac9d83c5dc652b34d02c';
const TEMPLATE_ROOT = 'https://github.com/hotaisle/cloud-init-templates/tree/master';
export const HY41_MODEL = 'tencent/Hy4.1-flash';
export const HY41_TEMPLATE = `${TEMPLATE_ROOT}/hy4-flash-bf16`;
export const QWEN3_MODEL = 'Qwen/Qwen3-30B-A3B';
export const QWEN3_TEMPLATE = `${TEMPLATE_ROOT}/qwen3-30b-a3b-bf16`;
export const OPEN_QWEN4_MODEL = 'OpenUncensored/Qwen4-35B-A3B-Uncensored';
export const DEEPSEEK_MODEL = 'deepseek-ai/DeepSeek-R1-0528';
export const DEEPSEEK_TEMPLATE = `${TEMPLATE_ROOT}/deepseek-r1-fp8-sglang`;
export const RIVER_MODEL = 'riverai-org/River-1-Base';
export const RIVER_SOURCE = `https://huggingface.co/${RIVER_MODEL}`;
export const WORLDFLOW_MODEL = 'TianxingWu/WorldFlow';
export const WORLDFLOW_TEMPLATE = `${TEMPLATE_ROOT}/worldflow-bf16`;
export const WORLDFLOW_REPO = 'https://github.com/KlingAIResearch/WorldFlow';
export const WORLDFLOW_POSTER = '/assets/will-it-fit/worldflow.webp?v=d6abd6f79220';
export const WORLDFLOW_START =
	'The VM renders a sample on boot. Follow setup over SSH with `sudo journalctl -fu worldflow-setup`. When it finishes, the video is at `/opt/worldflow/outputs/demo/rgb.mp4`.';
const HUB_VLLM_MODELS = [
	'zai-org/GLM-5.4-FP8',
	'OpenUncensored/DeepSeek-V4.1-Flash-1017-Uncensored',
	'OpenUncensored/DeepSeek-V4.1-Flash-1214-Uncensored',
	'OpenUncensored/Ergo-Uncensored',
	'OpenUncensored/Inkling-2-Mini-Uncensored',
	'OpenUncensored/Inkling-2-Small-Uncensored',
	'OpenUncensored/Ling-3.2-flash-Uncensored',
	'OpenUncensored/Muse-Glimmer-1.5-30B-Uncensored',
	OPEN_QWEN4_MODEL,
	PENANCE_MODEL,
] satisfies (keyof typeof vllm.recipes)[];
const INFERENCEX_LINK =
	/^https:\/\/github\.com\/SemiAnalysisAI\/InferenceX\/blob\/[a-f0-9]{40}\/inferencex-e2e\/benchmarks\/single_node\/srt-slurm-recipes\/[\w.]+\/(?<engine>vllm|sglang)\/mi300x-[\w-]+\/(?:agentx\/)?[\w-]+\.yaml\?recipe=(?<id>inferencex-[\w-]+)$/u;
const TEMPLATES = [
	...HUB_VLLM_MODELS.map((id) => ({
		id,
		url: `https://huggingface.co/${id}`,
		engine: 'vLLM' as const,
	})),
	{ id: HY41_MODEL, url: HY41_TEMPLATE, engine: 'vLLM' },
	{ id: QWEN3_MODEL, url: QWEN3_TEMPLATE, engine: 'vLLM' },
	{ id: DEEPSEEK_MODEL, url: DEEPSEEK_TEMPLATE, engine: 'SGLang' },
	{ id: RIVER_MODEL, url: RIVER_SOURCE, engine: 'PyTorch' },
	{ id: WORLDFLOW_MODEL, url: WORLDFLOW_TEMPLATE, engine: 'PyTorch' },
] as const;
const SGLANG_ORIGIN = 'https://docs.sglang.io';
const COOKBOOK_PATH = '/cookbook/autoregressive/';
export const SGLANG_ROOT = `${SGLANG_ORIGIN}${COOKBOOK_PATH}`;
export const SGLANG_BROWSE = `${SGLANG_ORIGIN}/cookbook/browse/by-modality`;
export const RECIPE_URL_LIMIT = 1024;
const STANDARD_BENCHMARK_METHOD =
	'Each request used 512 random input tokens and generated 128 tokens. Rates include prompt processing and show the median of three runs after one warm-up at each concurrency level.';
// These wider configurations are separate runs, not benchmarks for the displayed command.
const MIMO_SOURCE = `${VLLM_ORIGIN}/XiaomiMiMo/MiMo-V2.6-Flash-RL?hardware=mi300x&variant=`;
const EAGER_LIMITS = 'remove --max-num-seqs, --max-num-batched-tokens and --enforce-eager';
const MIMO_WIDER = `For a 1,048,576-token context, set --tensor-parallel-size to 2 and ${EAGER_LIMITS}.`;
const WIDTH_NOTES = new Map([
	[
		`${VLLM_ORIGIN}/MiniMaxAI/MiniMax-M3?hardware=mi300x&variant=mxfp8`,
		{
			gpus: 4,
			testedAt: '2026-12-28T17:26:59Z',
			message:
				'For interactive use, prefer eight MI300X GPUs. With one request at a time, we measured 1.30 output tokens/s on four GPUs and 100.72 on eight. To use the eight-GPU configuration, set --tensor-parallel-size to 8 and remove VLLM_MXFP8_EMULATION_DEQUANT_AT_LOAD=0.',
		},
	],
	[
		`${VLLM_ORIGIN}/thinkingmachines/Inkling-Small?hardware=mi300x&variant=mxfp4`,
		{
			gpus: 1,
			testedAt: '2026-12-28T19:09:40Z',
			message:
				'One GPU limits this command to 4,096 tokens. For a 1,048,576-token context, set --tensor-parallel-size to 2 and remove --max-model-len, --max-num-seqs, --max-num-batched-tokens and --compilation-config.',
		},
	],
	[
		`${MIMO_SOURCE}default`,
		{
			gpus: 1,
			testedAt: '2026-12-28T19:10:01Z',
			message: `On one GPU, vLLM selected a 6,496-token context. We measured 12.30 output tokens/s for one request, versus 136.92 on two GPUs. ${MIMO_WIDER}`,
		},
	],
	[
		`${MIMO_SOURCE}rl`,
		{
			gpus: 1,
			testedAt: '2026-12-28T19:09:25Z',
			message: `On one GPU, vLLM selected a 3,232-token context. We measured 12.10 output tokens/s for one request, versus 114.71 on two GPUs. ${MIMO_WIDER}`,
		},
	],
	[
		`${VLLM_ORIGIN}/Amazon-FMR/Ergo?hardware=mi300x&variant=default`,
		{
			gpus: 4,
			testedAt: '2026-12-28T19:10:38Z',
			message: `This four-GPU command limits context to 262,144 tokens. For the eight-GPU configuration, set --tensor-parallel-size to 8, set --max-model-len to 1048576 and ${EAGER_LIMITS}.`,
		},
	],
]);
export const formatThroughput = new Intl.NumberFormat('en-US', {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2,
}).format;
const FORMAT = /\.(?:json|md)$/u;
const OPTION = /^[\w.,-]+$/u;
const OPTIONS = new Set([
	'hardware',
	'variant',
	'strategy',
	'nodes',
	'features',
	'preset',
	'point',
	'kv_offload',
	'task',
	'frontend',
	'advanced',
	'pool_mode',
	'prefill_nodes',
	'decode_nodes',
	'prefill_mode',
	'decode_mode',
	'pd_router',
	'pd_connector',
	'prefill_instance',
	'decode_instance',
	'prefill_rank',
	'decode_rank',
]);

export interface RecipeLink {
	engine: 'llama.cpp' | 'PyTorch' | 'SGLang' | 'vLLM';
	id: string;
	page: URL;
	template?: true;
}

export interface ServingBenchmark {
	bareMetal: boolean;
	hostMemoryGiB?: number;
	method?: string;
	outputTokensPerSecond: { 1: number; 4: number } | { 1: number; 16: number; 64: number };
	workload?: string;
}

export function benchmarkMethod({ method }: ServingBenchmark) {
	return method ?? STANDARD_BENCHMARK_METHOD;
}

export function benchmarkHost(benchmark: ServingBenchmark, bareMetal = benchmark.bareMetal) {
	return bareMetal ? 'bare metal' : 'a virtual machine';
}

export interface BenchmarkReplay {
	client: string;
	instructions: string;
	points: { concurrency: number; date: string; outputPerGpu: number; url: string }[];
	task: 'fixed-seq-len' | 'agentic-coding';
	unit: 'requests' | 'session trees';
}

export function replayCommand({ client, points }: BenchmarkReplay, index: number) {
	return `(\nset -eu\nCONC=${points[index].concurrency}\n${client}\n)`;
}

export interface ServingRecipe {
	benchmark?: ServingBenchmark;
	checkCommand: string;
	checkpoint: string;
	commands: string[];
	engine: RecipeLink['engine'];
	example?: string;
	gpus: number | null;
	launcher?: string;
	launchVersion?: string;
	manualOnly?: boolean;
	memory?: RecipeSnapshot;
	modelScopeRevision?: string;
	note?: string;
	port: number | null;
	precision?: string;
	replay?: BenchmarkReplay;
	routerCommand?: string;
	runtime: 'Docker' | 'vLLM' | 'vLLM-Omni';
	servedModelName?: string;
	source: string;
	spx?: boolean;
	task?: string;
	// UTC instant and engine build of the published run, not the current image.
	testedAt?: string;
	testedVersion?: string;
	trustRemoteCode: boolean;
	variant?: string;
}

export function measuredMemory(recipe?: ServingRecipe) {
	const host = recipe?.benchmark?.hostMemoryGiB;
	return host ? `We measured about ${host} GiB of host RAM in use after startup.` : '';
}

export function testedBuild(recipe?: ServingRecipe) {
	return recipe?.testedVersion ? `${recipe.engine} ${recipe.testedVersion}` : '';
}

export function testStatus(recipe?: ServingRecipe) {
	const build = testedBuild(recipe);
	return build ? `Tested on Hot Aisle with ${build}` : '';
}

function untestedBuild(recipe: ServingRecipe) {
	return (
		recipe.testedVersion &&
		recipe.launchVersion &&
		recipe.launchVersion !== recipe.testedVersion
	);
}

export function launchWarning(recipe?: ServingRecipe) {
	if (recipe && untestedBuild(recipe)) {
		return `The upstream command uses ${recipe.engine} ${recipe.launchVersion}. We haven’t tested this configuration with that version.`;
	}
	const note = recipe?.testedAt && WIDTH_NOTES.get(recipe.source);
	return note && note.testedAt === recipe.testedAt && note.gpus === recipe.gpus
		? note.message
		: '';
}

export function recipeName({ engine, variant }: ServingRecipe) {
	return variant ? `${engine} ${variant}` : engine;
}

export function isDisaggregated(recipe: ServingRecipe) {
	return recipe.engine === 'SGLang' && !!recipe.routerCommand;
}

function recipeHardware(recipe: ServingRecipe) {
	const { gpus, commands } = recipe;
	if (!gpus) {
		return 'MI300X compute';
	}
	// Cluster counts span all commands. SGLang instead shows one worker at a time.
	const paired = isDisaggregated(recipe);
	const machines = paired ? 2 : commands.length;
	const perMachine = gpus / commands.length;
	const vm = perMachine === 1 || perMachine === 2 || perMachine === 4;
	if (!vm && perMachine !== 8) {
		return `${gpus} × MI300X across ${commands.length} machine${commands.length === 1 ? '' : 's'}`;
	}
	const machine = vm ? 'VM' : 'bare-metal server';
	const bundle = `${perMachine} × MI300X${recipe.spx ? ' in SPX mode' : ''}`;
	if (machines === 1) {
		return `one ${machine} with ${bundle}`;
	}
	const network = paired ? 'private RDMA' : 'a private network';
	return `${machines} ${machine}s with ${bundle} each on ${network}`;
}

export function recipePrompt(recipe: ServingRecipe) {
	const { checkpoint, precision, runtime } = recipe;
	const name = runtime === 'vLLM-Omni' ? runtime : recipeName(recipe);
	const format = precision && !name.includes(precision) ? ` ${precision}` : '';
	let confirm = recipe.gpus ? '' : ' Confirm the MI300X count from the recipe first.';
	if (checkpoint === RIVER_MODEL) {
		confirm = ' Confirm at least 5.4 TB of free local NVMe storage before renting.';
	}
	return `Use the Hot Aisle CLI.${confirm} Get my approval for team, hourly rate and minimum charge. Then rent ${recipeHardware(recipe)} for ${checkpoint} (${name}${format}). Verify SSH.`;
}

export function recipeRuntime(recipe: ServingRecipe) {
	const { checkpoint, commands, engine, launcher, launchVersion, runtime } = recipe;
	if (checkpoint === RIVER_MODEL) {
		return `${MACHINE_SETUP} Use one eight-GPU server in SPX mode. Over SSH, change to a local NVMe volume with at least 5.4 TB free, or export RIVER_DIR as an absolute path on that volume. Run both commands in order in the same shell. Repeat only the second command for new prompts.`;
	}
	if (checkpoint === WORLDFLOW_MODEL) {
		return 'Use the cloud-init file to set up a VM with Docker and at least 160 GB of free disk space. Setup downloads about 103 GB of weights without a Hugging Face token. After the sample finishes, render your own prompt over SSH. Inference runs offline, without an API server.';
	}
	if (launcher) {
		return `${MACHINE_SETUP} Run over SSH. The command verifies the launcher’s SHA-256 before starting Docker. Set HF_CACHE to a disk with space for a fresh copy of the weights. Test from a second SSH session. Stopping the server removes the temporary weights and setup files.`;
	}
	if (runtime !== 'Docker') {
		return `Run the commands over SSH with ROCm and ${runtime} installed.`;
	}
	if (untestedBuild(recipe)) {
		return `${MACHINE_SETUP} Run one start command over SSH. Leave it running and check the model from a second SSH session.`;
	}
	const build = launchVersion ? `${engine} ${launchVersion}` : engine;
	if (engine === 'llama.cpp') {
		return `${MACHINE_SETUP} Use curl 7.82 or later over SSH to download the pinned weights. Docker runs ${build} on localhost. Leave it running and send the check from a second SSH session.`;
	}
	const imageBuild = commands[0].startsWith('image=$(docker build ')
		? ' It builds an MI300X image from two pinned ROCm images and downloads the model.'
		: '';
	return `${MACHINE_SETUP} Run the Docker command over SSH to start ${build}.${imageBuild} Leave it running while you test the model in a second SSH session.`;
}

export function recipeRental({ commands, gpus }: ServingRecipe) {
	if (commands.length > 1) {
		return {
			rate: '',
			terms: `${commands.length} machines · Confirm cluster availability and pricing before renting.`,
		};
	}
	return (
		mi300xRental(gpus) ?? {
			rate: '',
			terms: 'Check GPU requirements in the original recipe before renting.',
		}
	);
}

export function recipeSummary(recipe: ServingRecipe) {
	const { gpus, task } = recipe;
	if (recipe.checkpoint === RIVER_MODEL) {
		return {
			title: { label: `${task}:`, gpus },
			...recipeRental(recipe),
			startLabel: 'Download the weights and runner',
			checkLabel: 'Run a completion offline',
		};
	}
	if (recipe.checkpoint === WORLDFLOW_MODEL) {
		return {
			title: { label: `${task}:`, gpus },
			...recipeRental(recipe),
			startLabel: 'Render another video over SSH',
			checkLabel: 'Copy the video to your computer (set VM_IP first)',
		};
	}
	return {
		title: {
			label: gpus ? `${task ?? `${recipeName(recipe)} recipe`}:` : 'vLLM-Omni on MI300X',
			gpus,
		},
		startLabel: untestedBuild(recipe)
			? `Start ${recipeName(recipe)} ${recipe.launchVersion} · Untested`
			: `Start ${recipeName(recipe)}`,
		...recipeRental(recipe),
		checkLabel:
			recipe.commands.length > 1
				? 'Check from the head node'
				: 'Check from another SSH session',
	};
}

export function nodeLabel(index: number) {
	return index ? `Worker ${index}` : 'Head node';
}

export function vllmExample(id: string, recipe: (typeof vllm.recipes)[keyof typeof vllm.recipes]) {
	const template = TEMPLATES.find((item) => item.engine === 'vLLM' && item.id === id);
	if (template) {
		return { checkpoint: id, url: template.url };
	}
	const variant = 'variant' in recipe ? `&variant=${recipe.variant}` : '';
	const upstream = 'upstream' in recipe ? recipe.upstream : id;
	return {
		checkpoint: 'checkpoint' in recipe ? recipe.checkpoint : id,
		url: `${VLLM_ORIGIN}/${upstream}?hardware=mi300x${variant}`,
	};
}

// Mintlify stores the selected hardware and model options in the fragment.
function cookbookLink(url: URL): RecipeLink | undefined {
	if (!url.pathname.startsWith(COOKBOOK_PATH)) {
		return;
	}
	const id = repositoryId(url.pathname.slice(COOKBOOK_PATH.length).replace(FORMAT, ''));
	if (!id) {
		return;
	}
	const page = new URL(id, SGLANG_ROOT);
	const options = new URLSearchParams();
	const fragment = url.hash.slice(1);
	for (const params of [
		url.searchParams,
		new URLSearchParams(fragment.includes('=') ? fragment : ''),
	]) {
		for (const [key, value] of params) {
			if (key.startsWith('utm_')) {
				continue;
			}
			if (!(OPTION.test(key) && OPTION.test(value)) || options.has(key)) {
				return;
			}
			options.set(key, value);
		}
	}
	page.hash = options.toString();
	return { engine: 'SGLang', id, page };
}

// A page link is a configuration, not an arbitrary URL for the Worker to fetch.
export function parseRecipeURL(input: unknown): RecipeLink | undefined {
	if (typeof input !== 'string' || input.length > RECIPE_URL_LIMIT) {
		return;
	}
	const match = INFERENCEX_LINK.exec(input)?.groups;
	if (match) {
		return {
			engine: match.engine === 'vllm' ? 'vLLM' : 'SGLang',
			id: match.id,
			page: new URL(input),
			template: true,
		};
	}
	const repo =
		input === WORLDFLOW_REPO || input === `${WORLDFLOW_REPO}/`
			? WORLDFLOW_MODEL.toLowerCase()
			: repositoryId(input)?.toLowerCase();
	const gguf = ggufVariant(repo ?? input);
	if (gguf) {
		return {
			engine: 'llama.cpp',
			id: gguf.checkpoint,
			page: new URL(gguf.source),
			template: true,
		};
	}
	for (const { engine, id, url } of TEMPLATES) {
		if (input === url || repo === id.toLowerCase()) {
			return { engine, id, page: new URL(url), template: true };
		}
	}
	if (!URL.canParse(input)) {
		return;
	}
	const url = new URL(input);
	if (url.protocol !== 'https:' || url.username || url.password) {
		return;
	}
	if (url.origin === SGLANG_ORIGIN || url.origin === 'https://lmsysorg.mintlify.app') {
		return cookbookLink(url);
	}
	if (url.origin === VLLM_ORIGIN) {
		return vllmLink(url);
	}
}

function vllmLink(url: URL): RecipeLink | undefined {
	const path = url.pathname.slice(1).replace(FORMAT, '');
	const id = repositoryId(path);
	if (!id || (path !== id && path !== `${id}/`)) {
		return;
	}
	const page = new URL(`/${id}`, VLLM_ORIGIN);
	for (const [key, value] of url.searchParams) {
		if (key.startsWith('utm_')) {
			continue;
		}
		if (!(OPTIONS.has(key) && OPTION.test(value)) || page.searchParams.has(key)) {
			return;
		}
		page.searchParams.set(key, value);
	}
	if (!page.searchParams.has('hardware')) {
		page.searchParams.set('hardware', 'mi300x');
	}
	return { engine: 'vLLM', id, page };
}
