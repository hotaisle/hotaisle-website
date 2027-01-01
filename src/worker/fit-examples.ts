import images from '@/data/recipes/images.json';
import sglang from '@/data/recipes/sglang.json';
import vllm from '@/data/recipes/vllm.json';
import { PENANCE_ALIAS, PENANCE_BASE, PENANCE_MODEL } from '@/lib/penance.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import {
	DEEPSEEK_MODEL,
	HY41_MODEL,
	OPEN_QWEN4_MODEL,
	RIVER_MODEL,
	SGLANG_ROOT,
	vllmExample,
	WORLDFLOW_MODEL,
	WORLDFLOW_TEMPLATE,
} from '@/lib/serving-recipes.ts';
import { ggufVariant } from '@/lib/step-gguf.ts';
import { HY41_SETUP } from '@/worker/hy41-flash.ts';
import { INFERENCEX, inferenceXExample } from '@/worker/inferencex.ts';
import { llamaCppRecipe } from '@/worker/llama-cpp.ts';
import { PENANCE_CHECK, penanceSetup } from '@/worker/penance.ts';
import { qwen4Setup } from '@/worker/qwen4-uncensored.ts';
import type { ContainerOptions } from '@/worker/recipe-commands.ts';
import { hasKey, pinnedImage, pinnedRevision } from '@/worker/recipe-commands.ts';
import { withRecipeTest } from '@/worker/recipe-tests.ts';
import { riverRecipe } from '@/worker/river.ts';
import { deepseekAiterRecipe, loadSglangRecipe } from '@/worker/sglang-recipes.ts';
import { buildRecipe } from '@/worker/vllm-recipes.ts';
import { vllmSetup } from '@/worker/vllm-setup.ts';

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
	const launchSpec = INFERENCEX.get(id);
	if (launchSpec) {
		return inferenceXExample(launchSpec);
	}
	const gguf = ggufVariant(id);
	if (gguf) {
		return llamaCppRecipe(gguf);
	}
	if (id === RIVER_MODEL) {
		return riverRecipe();
	}
	if (id === WORLDFLOW_MODEL) {
		return withRecipeTest({
			checkpoint: id,
			engine: 'PyTorch',
			task: 'Text to video',
			gpus: 1,
			runtime: 'Docker',
			source: WORLDFLOW_TEMPLATE,
			port: null,
			launchVersion: '2.15.0',
			trustRemoteCode: false,
			note: 'We rendered the sample on one MI300X with BF16 weights and ROCm 10.2.0. Render time includes model loading, not downloads or the image build. GPU memory is the highest sampled reading, not a measured peak.',
			commands: [
				`sudo /opt/worldflow/worldflow --output coast --seed 42 \\
  --prompt 'Waves roll onto a black sand beach at sunset. The camera tracks along the shoreline as white foam retreats over smooth pebbles. In the distance, sea stacks cast long shadows across the wet sand.'`,
			],
			checkCommand:
				'scp "hotaisle@$VM_IP:/opt/worldflow/outputs/coast/rgb.mp4" ./worldflow-coast.mp4',
		});
	}
	if (id === DEEPSEEK_MODEL) {
		return deepseekAiterRecipe();
	}
	if (Object.hasOwn(sglang.recipes, id)) {
		return loadSglangRecipe({ engine: 'SGLang', id, page: new URL(id, SGLANG_ROOT) });
	}
	return hasKey(vllm.recipes, id) ? vllmRecipe(id) : undefined;
}

function vllmRecipe(id: keyof typeof vllm.recipes): ServingRecipe {
	const recipe = vllm.recipes[id];
	const { checkpoint, url } = vllmExample(id, recipe);
	const { env, args } = 'profile' in recipe ? launchProfile(recipe.profile) : recipe;
	const model = id === PENANCE_MODEL ? PENANCE_BASE : checkpoint;
	const revision = pinnedRevision(model);
	const argv = ['vllm', 'serve', model, '--revision', revision];
	let container: ContainerOptions | undefined;
	if (id === PENANCE_MODEL) {
		container = {
			hostIpc: false,
			isolatedSetup: true,
			setup: penanceSetup(pinnedRevision(checkpoint), revision),
		};
	} else if (id === OPEN_QWEN4_MODEL) {
		argv.push('--tokenizer-revision', revision, '--code-revision', revision);
		container = { hostIpc: false, privateSnapshot: true, setup: qwen4Setup(revision) };
	} else if ('hostIpc' in recipe) {
		container = {
			hostIpc: recipe.hostIpc,
			setup:
				id === HY41_MODEL
					? HY41_SETUP
					: vllmSetup(args, 'soundfile' in recipe && recipe.soundfile),
			build: 'build' in recipe ? recipe.build : undefined,
		};
	}
	argv.push(...args);
	const launch = buildRecipe(
		{
			deploy_type: 'single_node',
			node_count: 1,
			docker_image: pinnedImage('image' in recipe ? recipe.image : images.vllm),
			env,
			argv,
		},
		url,
		container
	);
	if (id === PENANCE_MODEL) {
		// The model argument loads the base. Requests must select the registered LoRA.
		launch.checkpoint = checkpoint;
		launch.servedModelName = PENANCE_ALIAS;
		launch.checkCommand = PENANCE_CHECK;
	}
	launch.launchVersion = 'launchVersion' in recipe ? recipe.launchVersion : images.vllmVersion;
	if ('task' in recipe) {
		launch.task = recipe.task;
		launch.manualOnly = !recipe.chatTested;
	}
	if ('displayVariant' in recipe) {
		launch.variant = recipe.displayVariant;
	}
	if ('precision' in recipe) {
		launch.precision = recipe.precision;
	}
	if ('spx' in recipe) {
		launch.spx = recipe.spx;
	}
	if ('note' in recipe) {
		launch.note = launch.note ? `${launch.note} ${recipe.note}` : recipe.note;
	}
	return withRecipeTest(launch);
}
