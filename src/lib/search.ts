import { RECIPES, recipePage } from '@/lib/inference-recipes.ts';
import { MI300X_VM_PRICE } from '@/lib/pricing.ts';

export interface SearchResult {
	category: 'Page' | 'Blog' | 'Policy' | 'Recipe';
	description: string;
	recipeId?: string;
	searchText?: string;
	title: string;
	type: string;
	url: string;
}

const DEFAULT_SEARCH_LIMIT = 8;
const MIN_QUERY_LENGTH = 2;
const TITLE_EXACT_SCORE = 80;
const TITLE_TERM_SCORE = 20;
const DESCRIPTION_EXACT_SCORE = 30;
const DESCRIPTION_TERM_SCORE = 8;
const SEARCH_TEXT_EXACT_SCORE = 18;
const SEARCH_TEXT_TERM_SCORE = 4;
const TYPE_TERM_SCORE = 6;

interface ScoredSearchResult {
	result: SearchResult;
	score: number;
}

export const STATIC_SEARCH_PAGES: SearchResult[] = [
	{
		category: 'Page',
		description:
			'Estimate MI300X GPU memory, KV cache and hourly cost for Hugging Face models. Get launch commands from vLLM Recipes and the SGLang Cookbook.',
		searchText: 'cloud-init',
		title: 'Will it fit? GPU memory calculator',
		type: 'Tool',
		url: '/will-it-fit',
	},
	{
		category: 'Page',
		description:
			'Compare ANVIL2 training speed, validation loss and rental costs on 1, 2, 4 and 8 AMD MI300X GPUs.',
		searchText: 'FineWeb10B GPT-2 ROCm NanoGPT speedrun',
		title: 'Train modded-NanoGPT with tinygrad',
		type: 'Guide',
		url: '/tinygrad',
	},
	{
		category: 'Page',
		...recipePage(),
		searchText: 'sovereign inference demos recipes',
		type: 'Guide',
	},
	{
		category: 'Page',
		description: 'AMD Exclusive AI Cloud. Direct access to AMD MI300x GPUs.',
		title: 'Home',
		type: 'Page',
		url: '/',
	},
	{
		category: 'Page',
		description: 'Dell PowerEdge XE9680 with 8x AMD MI300x GPUs.',
		title: 'Supercomputer (Compute)',
		type: 'Product',
		url: '/compute',
	},
	{
		category: 'Page',
		description: 'Tier 5 Platinum Secure Facilities in Grand Rapids, MI.',
		title: 'Datacenter',
		type: 'Infrastructure',
		url: '/datacenter',
	},
	{
		category: 'Page',
		description: '400Gbps InfiniBand Fabric & Custom Topology.',
		title: 'Networking',
		type: 'Infrastructure',
		url: '/networking',
	},
	{
		category: 'Page',
		description: `Transparent GPU pricing starting at ${MI300X_VM_PRICE}.`,
		title: 'Pricing',
		type: 'Page',
		url: '/pricing',
	},
	{
		category: 'Page',
		description: 'Custom high-performance compute clusters.',
		title: 'Cluster Design',
		type: 'Service',
		url: '/cluster',
	},
	{
		category: 'Page',
		description: 'Our ecosystem of technology partners.',
		title: 'Partners',
		type: 'Page',
		url: '/partners',
	},
	{
		category: 'Page',
		description: 'Get up and running with Hot Aisle in 60 seconds.',
		title: 'Quick Start Guide',
		type: 'Guide',
		url: '/quick-start',
	},
	{
		category: 'Page',
		description: 'Technical specifications of the AMD MI300x Accelerator.',
		title: 'MI300x Details',
		type: 'Hardware',
		url: '/mi300x',
	},
	{
		category: 'Page',
		description: 'Our mission and company background.',
		title: 'About Us',
		type: 'Page',
		url: '/about',
	},
	{
		category: 'Page',
		description: 'Get in touch with our team.',
		title: 'Contact',
		type: 'Page',
		url: '/contact',
	},
	{
		category: 'Page',
		description: 'News, engineering notes and announcements from Hot Aisle.',
		title: 'Blog',
		type: 'Page',
		url: '/blog',
	},
	{
		category: 'Page',
		description: 'Find our privacy policy, terms of service and other policies.',
		title: 'Policies',
		type: 'Page',
		url: '/policies',
	},
	{
		category: 'Page',
		description: 'Manage teams, rent GPUs and provision machines with the Hot Aisle API.',
		searchText:
			'MCP server WebMCP AI assistant agent tools Model Context Protocol MI300X hotaisle_search_models hotaisle_estimate_fit hotaisle_get_recipe contact Hot Aisle partnership investor inquiry hotaisle_send_inquiry hotaisle_fill_inquiry hotaisle_contact_team',
		title: 'API documentation',
		type: 'Guide',
		url: '/docs/api',
	},
	{
		category: 'Page',
		description: 'Explore AMD Instinct MI355X GPU specifications and availability.',
		title: 'AMD Instinct MI355X',
		type: 'Page',
		url: '/mi355x',
	},
	{
		category: 'Page',
		description: 'Learn about our expansion plans and get in touch about the funding round.',
		title: 'Investors',
		type: 'Page',
		url: '/investors',
	},
	{
		category: 'Page',
		description: 'Review website performance, accessibility and SEO audits.',
		title: 'Lighthouse reports',
		type: 'Page',
		url: '/lighthouse',
	},
	...RECIPES.map(
		(recipe): SearchResult => ({
			category: 'Page',
			...recipePage(recipe),
			searchText: `${recipe.model} ${recipe.slug} private inference`,
			type: 'Guide',
		})
	),
];

export function findSearchResults(
	results: SearchResult[],
	query: string,
	limit = DEFAULT_SEARCH_LIMIT
): SearchResult[] {
	const normalizedQuery = normalizeSearchText(query);
	if (normalizedQuery.length < MIN_QUERY_LENGTH) {
		return [];
	}

	const queryTerms = normalizedQuery.split(' ').filter(Boolean);
	const modelQuery = normalizedQuery.replaceAll('-', ' ');
	const scoredResults: ScoredSearchResult[] = [];

	for (const result of results) {
		const score = scoreSearchResult(result, normalizedQuery, queryTerms, modelQuery);
		if (score <= 0) {
			continue;
		}

		scoredResults.push({ result, score });
	}

	return scoredResults
		.sort(
			(left, right) =>
				right.score - left.score || left.result.title.localeCompare(right.result.title)
		)
		.slice(0, limit)
		.map(({ result }) => result);
}

function scoreSearchResult(
	result: SearchResult,
	normalizedQuery: string,
	queryTerms: string[],
	modelQuery: string
): number {
	const searchText = normalizeSearchText(result.searchText ?? '');
	const weightedFields = [
		{
			exactScore: TITLE_EXACT_SCORE,
			termScore: TITLE_TERM_SCORE,
			value: normalizeSearchText(result.title),
		},
		{
			exactScore: DESCRIPTION_EXACT_SCORE,
			termScore: DESCRIPTION_TERM_SCORE,
			value: normalizeSearchText(result.description),
		},
		{
			exactScore: SEARCH_TEXT_EXACT_SCORE,
			termScore: SEARCH_TEXT_TERM_SCORE,
			value: searchText,
		},
		{
			exactScore: 0,
			termScore: TYPE_TERM_SCORE,
			value: normalizeSearchText(`${result.type} ${result.category}`),
		},
	] as const;
	// An exact checkpoint must outrank forks and GGUFs that share its prefix.
	const exactModel =
		result.type === 'Model' &&
		(searchText === modelQuery || searchText.endsWith(`/${modelQuery}`));
	let score = exactModel ? TITLE_EXACT_SCORE : 0;

	for (const { exactScore, termScore, value } of weightedFields) {
		score += value.includes(normalizedQuery) ? exactScore : 0;
		for (const term of queryTerms) {
			score += value.includes(term) ? termScore : 0;
		}
	}

	return score;
}

function normalizeSearchText(value: string): string {
	return value.trim().toLowerCase().replace(/\s+/gu, ' ');
}
