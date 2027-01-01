export const RECIPES_SITE = { href: 'https://recipes.hotaisle.app/', label: 'Recipes' } as const;
export const PRIVATE_INFERENCE = {
	href: `${RECIPES_SITE.href}private-inference`,
	label: 'Run a model privately',
} as const;

const LEGACY_PAGE = /^\/will-it-fit(?:\/(?<slug>[^/]+))?$/u;
const TRAINING_PAGE = /^\/tinygrad(?:\/(?:1|2|4|4-of-8))?$/u;
const DEMO_PAGE = /^\/(?:private-inference|recipes)(?<model>\/[\w-]+)?$/u;
const DEMO_YAML = /^\/(?:private-inference|recipes)\/(?<file>[\w-]+\.yaml)\/?(?=\?|$)/u;
const PAGE_SUFFIX = /(?:\/index\.html|\.html|\/)$/u;
const DISCLOSURES = new Set([
	'ai-prompt',
	'cloud-init',
	'import',
	'launch-commands',
	'memory-method',
	'playground',
	'recipe',
	'recipe-gated',
	'replay',
	'sizing',
	'throughput-method',
]);
const COUNT = /^\d+$/u;

export function recipesDemo(slug: string) {
	return `${PRIVATE_INFERENCE.href}/${slug}`;
}

// Provisioning clients may not follow redirects. Serve both names from the same static file.
export function legacyDemoYamlPath(path: string) {
	return path.replace(DEMO_YAML, '/private-inference/$<file>');
}

export function recipesModel(slug: string) {
	return `${RECIPES_SITE.href}models/${slug}`;
}

export function recipesSelection(id: string) {
	return `${RECIPES_SITE.href}?model=${id}`;
}

// Never reserialize searchParams: shared settings can contain repeated keys and nested URLs.
export function legacyRecipesUrl(url: URL) {
	const path = url.pathname.replace(PAGE_SUFFIX, '');
	// URL.search alone cannot distinguish a trailing "?" from an absent query.
	const search = url.search || (url.href.endsWith('?') ? '?' : '');
	if (TRAINING_PAGE.test(path)) {
		return `${RECIPES_SITE.href}training${path}${search}`;
	}
	const demo = DEMO_PAGE.exec(path);
	if (demo) {
		return `${PRIVATE_INFERENCE.href}${demo.groups?.model ?? ''}${search}`;
	}
	const match = LEGACY_PAGE.exec(path);
	if (!match) {
		return;
	}
	const slug = match.groups?.slug;
	return `${slug ? recipesModel(slug) : RECIPES_SITE.href}${search}`;
}

// Old links to the homepage calculator can contain settings for the default model alone.
export function homepageRecipesUrl({ hash, search }: Pick<Location, 'hash' | 'search'>) {
	if (hash === '#will-it-fit') {
		return `${RECIPES_SITE.href}${search}`;
	}
	if (
		hash === '#serving-recipes' ||
		hash === '#models' ||
		hash.startsWith('#model=') ||
		hash.startsWith('#fit-')
	) {
		return `${RECIPES_SITE.href}${search}${hash}`;
	}
	if (!search) {
		return;
	}
	const params = new URLSearchParams(search);
	if (
		params.has('model') ||
		params.getAll('open').some((key) => DISCLOSURES.has(key)) ||
		params.getAll('closed').some((key) => DISCLOSURES.has(key)) ||
		params.get('engine') === 'sglang' ||
		params.get('precision') === 'fp8' ||
		params.get('omp') === '1' ||
		params.get('tested') === '1' ||
		COUNT.test(params.get('context') ?? '') ||
		COUNT.test(params.get('sequences') ?? '')
	) {
		return `${RECIPES_SITE.href}${search}${hash}`;
	}
}
