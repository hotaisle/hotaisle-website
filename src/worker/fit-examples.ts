import sglang from '@/data/recipes/sglang.json';
import vllm from '@/data/recipes/vllm.json';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import { SGLANG_ROOT, VLLM_ORIGIN } from '@/lib/serving-recipes.ts';
import { hasKey, pinnedImage, pinnedRevision } from '@/worker/recipe-commands.ts';
import { loadSglangRecipe } from '@/worker/sglang-recipes.ts';
import { buildRecipe } from '@/worker/vllm-recipes.ts';

// Never let a live third-party recipe change what an existing boot URL runs.
export function fitExample(id: unknown): ServingRecipe | undefined {
	if (typeof id !== 'string') {
		return;
	}
	if (Object.hasOwn(sglang.recipes, id)) {
		return loadSglangRecipe({ engine: 'SGLang', id, page: new URL(id, SGLANG_ROOT) });
	}
	if (hasKey(vllm, id)) {
		const recipe = vllm[id];
		const checkpoint = 'checkpoint' in recipe ? recipe.checkpoint : id;
		return buildRecipe(
			{
				deploy_type: 'single_node',
				node_count: 1,
				docker_image: pinnedImage(recipe.image),
				env: recipe.env,
				argv: [
					'vllm',
					'serve',
					checkpoint,
					'--revision',
					pinnedRevision(checkpoint),
					...recipe.args,
				],
			},
			`${VLLM_ORIGIN}/${id}?hardware=mi300x`
		);
	}
}
