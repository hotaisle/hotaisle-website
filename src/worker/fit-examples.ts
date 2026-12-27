import images from '@/data/recipes/images.json';
import sglang from '@/data/recipes/sglang.json';
import vllm from '@/data/recipes/vllm.json';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import {
	DEEPSEEK_MODEL,
	HY41_MODEL,
	SGLANG_ROOT,
	vllmExample,
	WORLDFLOW_MODEL,
	WORLDFLOW_TEMPLATE,
} from '@/lib/serving-recipes.ts';
import { HY41_SETUP } from '@/worker/hy41-flash.ts';
import { hasKey, pinnedImage, pinnedRevision } from '@/worker/recipe-commands.ts';
import { deepseekAiterRecipe, loadSglangRecipe } from '@/worker/sglang-recipes.ts';
import { buildRecipe } from '@/worker/vllm-recipes.ts';

// One upstream page can point to several independently pinned checkpoints.
export const VLLM_EXAMPLE_IDS = new Map(
	Object.entries(vllm.recipes).map(([id, recipe]) => [vllmExample(id, recipe).url, id])
);

function launchProfile(name: string) {
	if (!hasKey(vllm.profiles, name)) {
		throw new Error(`Missing vLLM profile: ${name}`);
	}
	return vllm.profiles[name];
}

// Never let a live third-party recipe change what an existing boot URL runs.
export function fitExample(id: unknown): ServingRecipe | undefined {
	if (typeof id !== 'string') {
		return;
	}
	if (id === WORLDFLOW_MODEL) {
		return {
			checkpoint: id,
			engine: 'PyTorch',
			task: 'Text to video',
			gpus: 1,
			runtime: 'Docker',
			source: WORLDFLOW_TEMPLATE,
			port: null,
			launchVersion: '2.15.0',
			testedVersion: '2.15.0',
			trustRemoteCode: false,
			note: 'One MI300X on a bare-metal server rendered this clip in 3 minutes 23 seconds with BF16 weights, ROCm 10.2.0 and PyTorch 2.15.0. That includes model loading, not the image build or downloads. The highest GPU memory reading we sampled was 50.6 GiB, not a measured peak.',
			commands: [
				`sudo /opt/worldflow/worldflow --output coast --seed 42 \\
  --prompt 'Waves roll onto a black sand beach at sunset. The camera tracks along the shoreline as white foam retreats over smooth pebbles. In the distance, sea stacks cast long shadows across the wet sand.'`,
			],
			checkCommand:
				'scp "hotaisle@$VM_IP:/opt/worldflow/outputs/coast/rgb.mp4" ./worldflow-coast.mp4',
		};
	}
	if (id === DEEPSEEK_MODEL) {
		return deepseekAiterRecipe();
	}
	if (Object.hasOwn(sglang.recipes, id)) {
		return loadSglangRecipe({ engine: 'SGLang', id, page: new URL(id, SGLANG_ROOT) });
	}
	if (!hasKey(vllm.recipes, id)) {
		return;
	}
	const recipe = vllm.recipes[id];
	const { checkpoint, url } = vllmExample(id, recipe);
	const { env, args } = 'profile' in recipe ? launchProfile(recipe.profile) : recipe;
	const launch = buildRecipe(
		{
			deploy_type: 'single_node',
			node_count: 1,
			docker_image: pinnedImage('image' in recipe ? recipe.image : images.vllm),
			env,
			argv: ['vllm', 'serve', checkpoint, '--revision', pinnedRevision(checkpoint), ...args],
		},
		url,
		'hostIpc' in recipe
			? {
					hostIpc: recipe.hostIpc,
					setup: id === HY41_MODEL ? HY41_SETUP : undefined,
					build: 'build' in recipe ? recipe.build : undefined,
				}
			: undefined
	);
	launch.launchVersion = 'image' in recipe ? recipe.launchVersion : images.vllmVersion;
	if ('precision' in recipe) {
		launch.precision = recipe.precision;
	}
	if ('spx' in recipe) {
		launch.spx = recipe.spx;
	}
	if ('testedVersion' in recipe) {
		launch.testedVersion = recipe.testedVersion;
		if ('benchmark' in recipe) {
			launch.benchmark = recipe.benchmark;
		}
	}
	if ('note' in recipe) {
		launch.note = recipe.note;
	}
	return launch;
}
