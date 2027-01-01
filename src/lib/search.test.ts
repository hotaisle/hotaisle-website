import { describe, expect, it } from 'bun:test';
import { MODEL_PAGES, MODEL_SEARCH_PAGES } from '@/lib/fit-catalog.ts';
import type { SearchResult } from '@/lib/search.ts';
import { STATIC_SEARCH_PAGES } from '@/lib/search.ts';
import { findSearchResults } from '@/lib/search-ranking.ts';

const SEARCH_RESULTS: SearchResult[] = [
	{
		category: 'Page',
		description: 'Transparent GPU pricing starting at $2.99/GPU/hr.',
		title: 'Pricing',
		type: 'Page',
		url: '/pricing',
	},
	{
		category: 'Blog',
		description:
			'A guide to running OpenCode against a self-hosted vLLM instance with predictable pricing.',
		title: 'OpenCode with vLLM on Hot Aisle',
		type: 'Article',
		url: '/blog/opencode-vllm-hotaisle',
	},
	{
		category: 'Policy',
		description: 'How we collect, use, and protect your data.',
		title: 'Privacy Policy',
		type: 'Legal',
		url: '/policies/privacy-policy',
	},
	{
		category: 'Blog',
		description: 'Build a private chat interface on Hot Aisle.',
		searchText: 'The system will run the Qwen 3.5 35B model using vLLM.',
		title: 'Creating Your Own ChatXYZ',
		type: 'Article',
		url: '/blog/chatxyz-openwebui-hotaisle',
	},
];

describe('findSearchResults', () => {
	it.each(['Recipes', 'will it fit', 'Will it fit?', 'will-it-fit'])(
		'finds Recipes for %s',
		(query) => {
			const pages = [...STATIC_SEARCH_PAGES, ...MODEL_SEARCH_PAGES];
			expect(findSearchResults(pages, query)[0].url).toBe('https://recipes.hotaisle.app/');
		}
	);

	it.each([
		['private inference', ''],
		['qwen3 private inference', '/qwen3'],
		['qwen3-coder private inference', '/qwen3-coder'],
		['deepseek-r1 private inference', '/deepseek-r1'],
	])('finds the private demo guide for %s', (query, path) => {
		expect(findSearchResults(STATIC_SEARCH_PAGES, query)[0].url).toBe(
			`https://recipes.hotaisle.app/private-inference${path}`
		);
	});

	it.each(['tinygrad', 'ANVIL2', 'NanoGPT'])('finds the training guide for %s', (query) => {
		expect(findSearchResults(STATIC_SEARCH_PAGES, query)[0]).toMatchObject({
			type: 'Guide',
			url: 'https://recipes.hotaisle.app/training/tinygrad',
		});
	});

	it.each([
		['openai/gpt-oss-120b', 'https://recipes.hotaisle.app/models/gpt-oss-120b'],
		['Step-3.5-Flash-INT4', 'https://recipes.hotaisle.app/models/step-3-5-flash-int4'],
		['Step-3.5-Flash-INT8', 'https://recipes.hotaisle.app/models/step-3-5-flash-int8'],
		[
			'stepfun-ai/Step-3.5-Flash-INT4',
			'https://recipes.hotaisle.app/models/step-3-5-flash-int4',
		],
		[
			'stepfun-ai/Step-3.5-Flash-GGUF-Q4_K_S',
			'https://recipes.hotaisle.app/models/step-3-5-flash-int4',
		],
		[
			'stepfun-ai/Step-3.5-Flash-GGUF-Q8_0',
			'https://recipes.hotaisle.app/models/step-3-5-flash-int8',
		],
		['Qwen4 35B A3B', 'https://recipes.hotaisle.app/models/qwen4-35b-a3b'],
		[
			'OpenUncensored/Qwen4-35B-A3B-Uncensored',
			'https://recipes.hotaisle.app/models/openuncensored-qwen4-35b-a3b-uncensored',
		],
		[
			'Qwen4 35B A3B Uncensored',
			'https://recipes.hotaisle.app/models/openuncensored-qwen4-35b-a3b-uncensored',
		],
		[
			'MiniMax-H3-Image DLO',
			'https://recipes.hotaisle.app/?model=vllm-minimaxai-minimax-h3-image-dlo',
		],
		['Qwen3 Coder Next FP8', 'https://recipes.hotaisle.app/models/qwen3-coder-next-fp8'],
		['zai-org/GLM-5.2-FP8', 'https://recipes.hotaisle.app/models/glm-5-2-fp8'],
	])('finds the model guide for %s', (query, url) => {
		expect(findSearchResults(MODEL_SEARCH_PAGES, query)[0]).toMatchObject({
			category: 'Recipe',
			url,
		});
	});

	it('keeps different weights on distinct URLs and groups engines for the same weights', () => {
		expect(new Set(MODEL_PAGES.map(({ url }) => url)).size).toBe(MODEL_PAGES.length);
		const glm = MODEL_PAGES.find(({ checkpoint }) => checkpoint === 'zai-org/GLM-5.2-FP8');
		expect(glm?.recipes.map(({ recipe }) => recipe.engine).sort()).toEqual(['SGLang', 'vLLM']);
	});

	it('ranks exact title matches before description matches', () => {
		const results = findSearchResults(SEARCH_RESULTS, 'pricing');

		expect(results.map(({ title }) => title)).toEqual([
			'Pricing',
			'OpenCode with vLLM on Hot Aisle',
		]);
	});

	it('matches descriptions and result metadata', () => {
		const testCases = [
			{ expected: 'OpenCode with vLLM on Hot Aisle', query: 'self-hosted' },
			{ expected: 'Privacy Policy', query: 'legal' },
		] as const;

		for (const { expected, query } of testCases) {
			const [firstResult] = findSearchResults(SEARCH_RESULTS, query);

			expect(firstResult?.title).toBe(expected);
		}
	});

	it('matches indexed body text', () => {
		const [firstResult] = findSearchResults(SEARCH_RESULTS, 'qwen');

		expect(firstResult?.title).toBe('Creating Your Own ChatXYZ');
	});

	it('returns no results for short or blank queries', () => {
		const testCases = ['', ' ', 'g'] as const;

		for (const query of testCases) {
			expect(findSearchResults(SEARCH_RESULTS, query)).toEqual([]);
		}
	});
});
