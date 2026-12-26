import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import InferenceRecipe from '@/components/pages/InferenceRecipe.tsx';
import { agentPrompt, RECIPES, recipePath, recipeURL } from '@/lib/inference-recipes.ts';
import { plainText } from '@/lib/inline-code.ts';
import { initializeDemoMethods } from '@/scripts/demo-methods.ts';

const TAB_STATES = ['', 'assistant', 'manual', 'unknown'];

function demo(tab = '') {
	const [recipe] = RECIPES;
	const site = new Window({
		url: `https://hotaisle.xyz${recipePath(recipe)}?source=test${tab ? `&tab=${tab}` : ''}`,
	});
	const doc = site.document as unknown as Document;
	doc.body.innerHTML = renderToStaticMarkup(createElement(InferenceRecipe, { recipe }));
	initializeDemoMethods(doc);
	const [assistant, manual] = doc.querySelectorAll<HTMLButtonElement>('[role="tab"]');
	const instructions = () => doc.querySelector('[role="tabpanel"]:not([hidden])')?.textContent;
	const checkMethod = (expected: string) => {
		const consoleSelected = expected === 'manual';
		const search = expected ? `?source=test&tab=${expected}` : '?source=test';
		expect(site.location.hash).toBe('');
		expect(site.location.search).toBe(search);
		expect(doc.querySelector('[role="tab"][aria-selected="true"]')).toBe(
			consoleSelected ? manual : assistant
		);
		expect(instructions()).toContain(
			consoleSelected ? 'Custom cloud-init' : 'Copy AI setup prompt'
		);
		expect(doc.querySelectorAll('[role="tabpanel"]:not([hidden])')).toHaveLength(1);
		const models = doc.querySelectorAll<HTMLAnchorElement>('nav a');
		expect(Array.from(models, (link) => link.pathname + link.search + link.hash)).toEqual(
			RECIPES.map((item) => `${recipePath(item)}${search}`)
		);
	};
	return { site, doc, assistant, manual, checkMethod };
}

describe('Private inference setup navigation', () => {
	test.each(TAB_STATES)(
		'preserves the method across model links and history from %p',
		async (tab) => {
			const { site, assistant, manual, checkMethod } = demo(tab);
			try {
				checkMethod(tab);
				const next = tab === 'manual' ? assistant : manual;
				const destination = tab === 'manual' ? 'assistant' : 'manual';
				site.scrollTo(0, 540);
				next.click();
				next.click();
				expect(site.scrollY).toBe(540);
				checkMethod(destination);
				site.history.back();
				await site.happyDOM.waitUntilComplete();
				checkMethod(tab);
				site.history.forward();
				await site.happyDOM.waitUntilComplete();
				checkMethod(destination);
			} finally {
				await site.happyDOM.close();
			}
		}
	);

	test.each(TAB_STATES)(
		'switches models in place without jumping to the setup panel from %p',
		async (tab) => {
			const { site, doc, checkMethod } = demo(tab);
			try {
				const cards = doc.querySelectorAll<HTMLAnchorElement>('nav a');
				site.scrollTo(0, 540);
				for (const index of [1, 2, 0]) {
					const recipe = RECIPES[index];
					const click = new site.MouseEvent('click', { bubbles: true, cancelable: true });
					cards[index].dispatchEvent(click as unknown as MouseEvent);
					expect(click.defaultPrevented).toBe(true);
					expect(site.scrollY).toBe(540);
					expect(site.location.pathname).toBe(recipePath(recipe));
					expect(doc.querySelector('nav [aria-current="page"]')).toBe(cards[index]);
					checkMethod(tab);
					expect(doc.querySelector('section h2')?.textContent).toContain(recipe.task);
					for (const sample of doc.querySelectorAll('blockquote')) {
						expect(sample.textContent).toBe(recipe.sample);
					}
					expect(doc.querySelector('#assistant details')?.textContent).toContain(
						recipe.model
					);
					expect(
						doc
							.querySelector('[data-copy-default-label="Copy AI setup prompt"]')
							?.getAttribute('data-copy-command-text')
					).toBe(plainText(agentPrompt(recipe)));
					expect(
						doc.querySelector('#manual a[href$=".yaml"]')?.getAttribute('href')
					).toBe(`${recipePath(recipe)}.yaml`);
					expect(
						doc
							.querySelector('[data-copy-default-label="Copy URL"]')
							?.getAttribute('data-copy-command-text')
					).toBe(recipeURL(recipe));
				}
				cards[0].click();
				site.history.back();
				await site.happyDOM.waitUntilComplete();
				expect(doc.querySelector('nav [aria-current="page"]')).toBe(cards[2]);
				expect(doc.title).toContain(RECIPES[2].name);
				checkMethod(tab);
				site.history.forward();
				await site.happyDOM.waitUntilComplete();
				expect(doc.querySelector('nav [aria-current="page"]')).toBe(cards[0]);
				checkMethod(tab);
			} finally {
				await site.happyDOM.close();
			}
		}
	);

	test('keyboard exploration does not navigate and finding a hidden instruction reveals its method', async () => {
		const { site, doc, assistant, manual, checkMethod } = demo();
		try {
			assistant.focus();
			for (const [key, target] of [
				['ArrowLeft', manual],
				['Home', assistant],
				['End', manual],
				['ArrowRight', assistant],
			] as const) {
				site.document.activeElement?.dispatchEvent(
					new site.KeyboardEvent('keydown', { key })
				);
				expect(doc.activeElement).toBe(target);
			}
			checkMethod('');
			site.document
				.querySelector('[role="tabpanel"][hidden]')
				?.dispatchEvent(new site.Event('beforematch'));
			checkMethod('manual');
		} finally {
			await site.happyDOM.close();
		}
	});
});
