import sglang from '@/data/recipes/sglang.json';
import { SGLANG_ROOT } from '@/lib/serving-recipes.ts';

// The cookbook defaults to the first variant. Keep its existing URL so it still
// resolves to the reviewed cloud-init; other weights need an explicit selection.
export const SGLANG_EXAMPLES = Object.entries(sglang.recipes).flatMap(([id, config]) => {
	const url = `${SGLANG_ROOT}${id}`;
	const examples = [{ id, url, label: config.label }];
	if ('variants' in config) {
		for (const { checkpoint, options } of config.variants.slice(1)) {
			examples.push({
				id,
				label: checkpoint.split('/')[1],
				url: `${url}#${new URLSearchParams(options)}`,
			});
		}
	}
	return examples;
});
