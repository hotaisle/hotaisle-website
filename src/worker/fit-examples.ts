import images from '@/data/recipes/images.json';
import sglang from '@/data/recipes/sglang.json';
import vllm from '@/data/recipes/vllm.json';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import { DEEPSEEK_MODEL, HY41_MODEL, SGLANG_ROOT, vllmExample } from '@/lib/serving-recipes.ts';
import { HY41_SETUP } from '@/worker/hy41-flash.ts';
import { hasKey, pinnedImage, pinnedRevision } from '@/worker/recipe-commands.ts';
import { deepseekAiterRecipe, loadSglangRecipe } from '@/worker/sglang-recipes.ts';
import { buildRecipe } from '@/worker/vllm-recipes.ts';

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
	if (id === DEEPSEEK_MODEL) {
		return deepseekAiterRecipe();
	}
	if (Object.hasOwn(sglang.recipes, id)) {
		return loadSglangRecipe({ engine: 'SGLang', id, page: new URL(id, SGLANG_ROOT) });
	}
	if (hasKey(vllm.recipes, id)) {
		const recipe = vllm.recipes[id];
		const { checkpoint, url } = vllmExample(id, recipe);
		const { env, args } = 'profile' in recipe ? launchProfile(recipe.profile) : recipe;
		const launch = buildRecipe(
			{
				deploy_type: 'single_node',
				node_count: 1,
				docker_image: pinnedImage('image' in recipe ? recipe.image : images.vllm),
				env,
				argv: [
					'vllm',
					'serve',
					checkpoint,
					'--revision',
					pinnedRevision(checkpoint),
					...args,
				],
			},
			url,
			'hostIpc' in recipe
				? { hostIpc: recipe.hostIpc, setup: id === HY41_MODEL ? HY41_SETUP : undefined }
				: undefined
		);
		if ('tested' in recipe) {
			launch.tested = recipe.tested;
		}
		if ('note' in recipe) {
			launch.note = recipe.note;
		}
		return launch;
	}
}
