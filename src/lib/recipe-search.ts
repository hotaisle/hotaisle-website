import { MODEL_SEARCH_PAGES } from '@/lib/fit-catalog.ts';
import { MODEL_DIRECTORY } from '@/lib/fit-directory.ts';
import { recipeMetrics } from '@/lib/recipe-metrics.ts';

// Index the actual default destination. A guide opening on an estimate has
// no selected engine, even if it also lists launchable configurations.
export function modelSearchPages() {
	const destinations = new Map(
		MODEL_DIRECTORY.entries.map(({ url, choices }) => [url, choices[0]?.id])
	);
	return MODEL_SEARCH_PAGES.map((page) => {
		const id = destinations.get(page.url);
		return id && recipeMetrics.has(id) ? { ...page, recipeId: id } : page;
	});
}
