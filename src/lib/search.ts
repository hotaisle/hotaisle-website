import { RECIPES, recipePage } from '@/lib/inference-recipes.ts';
import { MI300X_VM_PRICE } from '@/lib/pricing.ts';
import { RECIPES_SITE } from '@/lib/recipes.ts';

export interface SearchResult {
	alias?: string;
	blocked?: true;
	category: 'Page' | 'Blog' | 'Policy' | 'Recipe';
	description: string;
	recipeId?: string;
	searchText?: string;
	title: string;
	type: string;
	url: string;
}

export const STATIC_SEARCH_PAGES: SearchResult[] = [
	{
		category: 'Page',
		description:
			'Estimate MI300X GPU memory, KV cache and hourly cost for Hugging Face models. Get launch commands from vLLM Recipes and the SGLang Cookbook.',
		alias: 'Will it fit? will-it-fit',
		searchText: 'cloud-init benchmarks',
		title: 'Recipes: GPU memory calculator and model guides',
		type: 'Tool',
		url: RECIPES_SITE.href,
	},
	{
		category: 'Page',
		description:
			'Compare ANVIL2 training speed, validation loss and rental costs on 1, 2, 4 and 8 AMD MI300X GPUs.',
		searchText: 'FineWeb10B GPT-2 ROCm NanoGPT speedrun',
		title: 'Train modded-NanoGPT with tinygrad',
		type: 'Guide',
		url: `${RECIPES_SITE.href}training/tinygrad`,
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
