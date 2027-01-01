import type { ServingRecipe } from '@/lib/serving-recipes.ts';

export const LAUNCH_BLOCKED =
	'The stock command can cause a GPU memory fault on MI300X. Use the tested experimental launcher in Will it fit instead.';

// The patched TP8 sweep is not a test of the public recipes. Match actual
// checkpoints, not family names, tags, URL slugs or a shared image digest.
export function launchBlocked(checkpoint: string, engine: string) {
	const model = checkpoint.toLowerCase();
	const runtime = engine.toLowerCase();
	if (model === 'zai-org/glm-5-fp8') {
		return runtime === 'vllm';
	}
	return (
		(model === 'zai-org/glm-5.1-fp8' || model === 'zai-org/glm-5.3') &&
		(runtime === 'vllm' || runtime === 'sglang')
	);
}

export function recipeBlocked({
	checkpoint,
	engine,
}: Pick<ServingRecipe, 'checkpoint' | 'engine'>) {
	return launchBlocked(checkpoint, engine);
}
