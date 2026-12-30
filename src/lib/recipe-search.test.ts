import { expect, test } from 'bun:test';
import { MODEL_DIRECTORY } from '@/lib/fit-directory.ts';
import { modelSearchPages } from '@/lib/recipe-search.ts';

test('site search records the catalog selection the link actually opens', () => {
	const pages = modelSearchPages();
	expect(pages.some(({ recipeId }) => recipeId)).toBe(true);
	for (const { url, choices } of MODEL_DIRECTORY.entries) {
		const page = pages.find((item) => item.url === url);
		expect(page?.recipeId).toBe(URL.canParse(choices[0].value) ? choices[0].id : undefined);
	}
});
