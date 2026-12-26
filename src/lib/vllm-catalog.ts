import vllm from '@/data/recipes/vllm.json';
import catalog from '@/data/recipes/vllm-catalog.json';
import { VLLM_ORIGIN, vllmExample } from '@/lib/serving-recipes.ts';

// Prefer a reviewed command only for the same variant and checkpoint. Other
// variants of the same recipe must still go through the live lookup.
const reviewed = new Map<string, string>();
for (const [id, config] of Object.entries(vllm.recipes)) {
	const variant = 'variant' in config ? config.variant : 'default';
	reviewed.set(`${id}:${variant}`, vllmExample(id, config).checkpoint);
}

const byName = new Intl.Collator('en', { numeric: true });
export const LIVE_VLLM_RECIPES = catalog
	.filter(({ id, variant, checkpoint = id }) => reviewed.get(`${id}:${variant}`) !== checkpoint)
	.map(({ id, variant, precision, checkpoint = id }) => {
		const [, name] = checkpoint.split('/');
		const showVariant = variant !== 'default' && variant !== precision;
		const detail = showVariant ? ` · ${variant.replaceAll('_', ' ')}` : '';
		return {
			checkpoint,
			label: `${name} · ${precision.toUpperCase()}${detail}`,
			model: `vllm-${id.toLowerCase().replace('/', '-')}-${variant}`,
			url: `${VLLM_ORIGIN}/${id}?hardware=mi300x&variant=${variant}`,
		};
	})
	.sort((a, b) => byName.compare(a.label, b.label));
