import type vllm from '@/data/recipes/vllm.json';
import { repositoryId } from '@/lib/fit-models.ts';
import { MACHINE_SETUP } from '@/lib/inference-recipes.ts';
import { mi300xRental } from '@/lib/model-fit.ts';
import type { RecipeSnapshot } from '@/lib/recipe-memory.ts';

export const VLLM_ORIGIN = 'https://recipes.vllm.ai';
export const VLLM_BROWSE = `${VLLM_ORIGIN}/browse?q=mi300x`;
export const TEMPLATE_REVISION = 'f44867c7b64cbc803286ac9d83c5dc652b34d02c';
const TEMPLATE_ROOT = 'https://github.com/hotaisle/cloud-init-templates/tree/master';
export const HY41_MODEL = 'tencent/Hy4.1-flash';
export const HY41_TEMPLATE = `${TEMPLATE_ROOT}/hy4-flash-bf16`;
export const QWEN3_MODEL = 'Qwen/Qwen3-30B-A3B';
export const QWEN3_TEMPLATE = `${TEMPLATE_ROOT}/qwen3-30b-a3b-bf16`;
export const DEEPSEEK_MODEL = 'deepseek-ai/DeepSeek-R1-0528';
export const DEEPSEEK_TEMPLATE = `${TEMPLATE_ROOT}/deepseek-r1-fp8-sglang`;
export const WORLDFLOW_MODEL = 'TianxingWu/WorldFlow';
export const WORLDFLOW_TEMPLATE = `${TEMPLATE_ROOT}/worldflow-bf16`;
export const WORLDFLOW_REPO = 'https://github.com/KlingAIResearch/WorldFlow';
export const WORLDFLOW_POSTER = '/assets/will-it-fit/worldflow.webp?v=d6abd6f79220';
export const WORLDFLOW_START =
	'The VM renders a sample on boot. Follow setup over SSH with `sudo journalctl -fu worldflow-setup`. When it finishes, the video is at `/opt/worldflow/outputs/demo/rgb.mp4`.';
const GLM54_MODEL = 'zai-org/GLM-5.4-FP8';
const TEMPLATES = [
	{ id: GLM54_MODEL, url: `https://huggingface.co/${GLM54_MODEL}`, engine: 'vLLM' },
	{ id: HY41_MODEL, url: HY41_TEMPLATE, engine: 'vLLM' },
	{ id: QWEN3_MODEL, url: QWEN3_TEMPLATE, engine: 'vLLM' },
	{ id: DEEPSEEK_MODEL, url: DEEPSEEK_TEMPLATE, engine: 'SGLang' },
	{ id: WORLDFLOW_MODEL, url: WORLDFLOW_TEMPLATE, engine: 'PyTorch' },
] as const;
const SGLANG_ORIGIN = 'https://docs.sglang.io';
const COOKBOOK_PATH = '/cookbook/autoregressive/';
export const SGLANG_ROOT = `${SGLANG_ORIGIN}${COOKBOOK_PATH}`;
export const SGLANG_BROWSE = `${SGLANG_ORIGIN}/cookbook/browse/by-modality`;
export const RECIPE_URL_LIMIT = 1024;
const STANDARD_BENCHMARK_METHOD =
	'Each request used 512 random input tokens and generated 128 tokens. Rates include prompt processing and show the median of three runs after one warm-up at each concurrency level.';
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
	engine: 'PyTorch' | 'SGLang' | 'vLLM';
	id: string;
	page: URL;
	template?: true;
}

export interface ServingBenchmark {
	bareMetal: boolean;
	hostMemoryGiB?: number;
	method?: string;
	outputTokensPerSecond: { 1: number; 4: number } | { 1: number; 16: number; 64: number };
}

export function benchmarkMethod({ method }: ServingBenchmark) {
	return method ?? STANDARD_BENCHMARK_METHOD;
}

export function benchmarkHost({ bareMetal }: ServingBenchmark) {
	return bareMetal ? 'bare metal' : 'a virtual machine';
}

export interface ServingRecipe {
	benchmark?: ServingBenchmark;
	checkCommand: string;
	checkpoint: string;
	commands: string[];
	engine: RecipeLink['engine'];
	example?: string;
	gpus: number | null;
	launchVersion?: string;
	memory?: RecipeSnapshot;
	note?: string;
	port: number | null;
	precision?: string;
	routerCommand?: string;
	runtime: 'Docker' | 'SGLang' | 'vLLM' | 'vLLM-Omni';
	source: string;
	sourceSetup?: string;
	spx?: boolean;
	task?: 'Text to video';
	// UTC instant and engine build of the published run, not the current image.
	testedAt?: string;
	testedVersion?: string;
	trustRemoteCode: boolean;
	variant?: 'AITER';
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

export function launchChange(recipe?: ServingRecipe) {
	if (
		recipe?.testedVersion &&
		recipe.launchVersion &&
		recipe.launchVersion !== recipe.testedVersion
	) {
		return `The command uses ${recipe.engine} ${recipe.launchVersion}. We haven’t tested this configuration with that version.`;
	}
	return '';
}

export function recipeName({ engine, variant }: ServingRecipe) {
	return variant ? `${engine} ${variant}` : engine;
}

export function recipeRuntime({
	checkpoint,
	commands,
	engine,
	launchVersion,
	runtime,
}: ServingRecipe) {
	if (checkpoint === WORLDFLOW_MODEL) {
		return 'Use the cloud-init file to set up a VM with Docker and at least 160 GB of free disk space. Setup downloads about 103 GB of weights without a Hugging Face token. After the sample finishes, render your own prompt over SSH. Inference runs offline, without an API server.';
	}
	if (runtime !== 'Docker') {
		return `Run the commands over SSH with ROCm and ${runtime} installed.`;
	}
	const build = launchVersion ? `${engine} ${launchVersion}` : engine;
	const image = commands[0].startsWith('image=$(docker build ')
		? 'builds an MI300X image from two pinned ROCm images'
		: 'pulls the ROCm image';
	const start = `Run the Docker command over SSH to start ${build}. It ${image} and downloads the model.`;
	return `${MACHINE_SETUP} ${start} Leave it running while you test the model in a second SSH session.`;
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
	if (task === 'Text to video') {
		return {
			title: { label: `${task}:`, gpus },
			...recipeRental(recipe),
			startLabel: 'Render another video over SSH',
			checkLabel: 'Copy the video to your computer (set VM_IP first)',
		};
	}
	return {
		title: { label: gpus ? `${recipeName(recipe)} recipe:` : 'vLLM-Omni on MI300X', gpus },
		startLabel: `Start ${recipeName(recipe)}`,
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
	const repo =
		input === WORLDFLOW_REPO || input === `${WORLDFLOW_REPO}/`
			? WORLDFLOW_MODEL.toLowerCase()
			: repositoryId(input)?.toLowerCase();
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
