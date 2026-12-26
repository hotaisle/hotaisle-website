import type vllm from '@/data/recipes/vllm.json';
import { repositoryId } from '@/lib/fit-models.ts';
import { MACHINE_SETUP } from '@/lib/inference-recipes.ts';
import { mi300xRental } from '@/lib/model-fit.ts';

export const VLLM_ORIGIN = 'https://recipes.vllm.ai';
export const VLLM_BROWSE = `${VLLM_ORIGIN}/browse?q=mi300x`;
const SGLANG_ORIGIN = 'https://docs.sglang.io';
const COOKBOOK_PATH = '/cookbook/autoregressive/';
export const SGLANG_ROOT = `${SGLANG_ORIGIN}${COOKBOOK_PATH}`;
export const SGLANG_BROWSE = `${SGLANG_ORIGIN}/cookbook/browse/by-modality`;
export const RECIPE_URL_LIMIT = 1024;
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
	engine: 'SGLang' | 'vLLM';
	id: string;
	page: URL;
}

export interface ServingRecipe {
	checkCommand: string;
	checkpoint: string;
	commands: string[];
	engine: RecipeLink['engine'];
	example?: string;
	gpus: number | null;
	note?: string;
	routerCommand?: string;
	runtime: 'Docker' | 'SGLang' | 'vLLM' | 'vLLM-Omni';
	source: string;
	sourceSetup?: string;
	spx?: boolean;
	trustRemoteCode: boolean;
}

export function recipeRuntime({ engine, runtime }: ServingRecipe) {
	if (runtime !== 'Docker') {
		return `Run the commands over SSH with ROCm and ${runtime} installed.`;
	}
	const start =
		engine === 'SGLang'
			? 'Run the Docker command over SSH. It pulls an AMD ROCm image with SGLang preinstalled, downloads the model and starts the server.'
			: 'Start the server over SSH.';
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
	const { engine, gpus } = recipe;
	return {
		title: { label: gpus ? `${engine} recipe:` : 'vLLM-Omni on MI300X', gpus },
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
	const variant = 'variant' in recipe ? `&variant=${recipe.variant}` : '';
	return {
		checkpoint: 'checkpoint' in recipe ? recipe.checkpoint : id,
		url: `${VLLM_ORIGIN}/${id}?hardware=mi300x${variant}`,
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
	if (typeof input !== 'string' || input.length > RECIPE_URL_LIMIT || !URL.canParse(input)) {
		return;
	}
	const url = new URL(input);
	if (url.protocol !== 'https:' || url.username || url.password) {
		return;
	}
	if (url.origin === SGLANG_ORIGIN || url.origin === 'https://lmsysorg.mintlify.app') {
		return cookbookLink(url);
	}
	if (url.origin !== VLLM_ORIGIN) {
		return;
	}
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
