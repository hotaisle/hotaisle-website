/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { initializeWebMcpScript } from '@/scripts/webmcp.ts';
import type { WebMcpTool } from '@/scripts/webmcp-tools.ts';

const ORIGIN = 'https://hotaisle.xyz';
const DEMOS = 'https://recipes.hotaisle.app/private-inference';

function findTool(tools: WebMcpTool[], name: string) {
	const tool = tools.find((item) => item.name === name);
	if (!tool) {
		throw new Error(`Missing tool ${name}`);
	}
	return tool;
}

describe('WebMCP', () => {
	test('document tools can plan a private demo without navigating or accepting credentials', async () => {
		const window = new Window({ url: `${ORIGIN}/docs/api` });
		try {
			const tools: WebMcpTool[] = [];
			let ready: Promise<void> | undefined;
			const doc = window.document as unknown as Document;
			Object.assign(doc, {
				modelContext: {
					registerTool(tool: WebMcpTool) {
						tools.push(tool);
					},
					waitForToolsUntil(registration: Promise<void>) {
						ready = registration;
					},
				},
			});
			void initializeWebMcpScript(doc);
			await ready;
			const model = 'Qwen/Qwen3-8B';
			const search = findTool(tools, 'hotaisle_search_models');
			expect(await search.execute({ query: 'Qwen3 8B' })).toMatchObject({
				models: expect.arrayContaining([expect.objectContaining({ checkpoint: model })]),
			});
			const demo = findTool(tools, 'hotaisle_get_recipe');
			const result = await demo.execute({ model, engine: 'demo' });
			expect(result).toMatchObject({
				gpus: 1,
				checkpoint: model,
				url: `${DEMOS}/qwen3`,
				cloudInitUrl: `${DEMOS}/qwen3.yaml`,
			});
			const rejected = await search.execute({ token: 'private-token' });
			expect(rejected.error).toBeString();
			expect(JSON.stringify(rejected)).not.toContain('private-token');
			expect(doc.location.href).toBe(`${ORIGIN}/docs/api`);
		} finally {
			await window.happyDOM.close();
		}
	});

	test('legacy navigator registration only navigates to named destinations', async () => {
		const tools: WebMcpTool[] = [];
		const destinations: string[] = [];
		const doc = {
			location: { origin: ORIGIN, assign: (url: string) => destinations.push(url) },
			querySelector: () => null,
			defaultView: {
				navigator: {
					modelContext: {
						provideContext(context: { tools: WebMcpTool[] }) {
							tools.push(...context.tools);
						},
					},
				},
			},
		} as unknown as Document;
		await initializeWebMcpScript(doc);
		const navigate = findTool(tools, 'hotaisle_navigate_page');
		const pages = ['constructor', '__proto__', 'toString', '//example.com', ['home']];
		const results = await Promise.all(pages.map((page) => navigate.execute({ page })));
		for (const result of results) {
			expect(result.error).toBeString();
		}
		await navigate.execute({ page: 'privateInference' });
		await navigate.execute({ page: 'recipes' });
		await navigate.execute({ page: 'willItFit' });
		const contact = findTool(tools, 'hotaisle_contact_team');
		await contact.execute({});
		await contact.execute({ topic: 'investment' });
		await contact.execute({ topic: 'recipes' });
		await contact.execute({ topic: 'will_it_fit' });
		expect(
			(await contact.execute({ topic: 'partnerships', email: 'ada@example.org' })).error
		).toBeString();
		expect(destinations).toEqual([
			DEMOS,
			'https://recipes.hotaisle.app/',
			'https://recipes.hotaisle.app/',
			`${ORIGIN}/contact`,
			`${ORIGIN}/investors`,
			`${ORIGIN}/contact`,
			`${ORIGIN}/contact`,
		]);
	});
});
