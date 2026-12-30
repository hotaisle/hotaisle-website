import { expect, test } from 'bun:test';
import { cloudInitCatalog } from '@/lib/cloud-init-catalog.ts';
import { MODEL_PAGES } from '@/lib/fit-catalog.ts';
import { modelCloudInitPath, recipeCloudInitPath } from '@/lib/fit-cloud-init.ts';
import { FIT_MODELS } from '@/lib/fit-models.ts';
import { RECIPES, recipeURL } from '@/lib/inference-recipes.ts';
import { DEFAULT_FIT_SETTINGS } from '@/lib/model-fit.ts';

test('the boot catalog maps published examples, presets and private demos to their actual engines', () => {
	const files = cloudInitCatalog();
	for (const { recipes } of MODEL_PAGES) {
		for (const { recipe } of recipes) {
			if (!recipe.example) {
				continue;
			}
			const file = new URL(recipeCloudInitPath(recipe.example, 0), 'https://hotaisle.xyz');
			expect(files[`recipe:${file.searchParams.get('recipe')}`]).toMatchObject({
				model: recipe.checkpoint,
				engine: recipe.engine,
			});
		}
	}
	for (const model of FIT_MODELS) {
		const file = new URL(
			modelCloudInitPath(model, DEFAULT_FIT_SETTINGS),
			'https://hotaisle.xyz'
		);
		const query = file.searchParams;
		const key = `preset:${query.get('model')?.toLowerCase()}:${query.get('engine')}:${query.get('precision')}`;
		expect(files[key]).toMatchObject({ model: model.id, engine: 'vLLM' });
	}
	for (const demo of RECIPES) {
		expect(files[new URL(recipeURL(demo)).pathname]).toMatchObject({
			model: demo.model,
			engine: 'vLLM',
		});
	}
	expect(new Set(Object.values(files).map((entry) => entry.recipe)).size).toBe(
		Object.keys(files).length
	);
});
