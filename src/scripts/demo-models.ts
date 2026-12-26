import type { DemoRecipe } from '@/lib/inference-recipes.ts';
import {
	agentPrompt,
	RECIPES,
	recipePage,
	recipePath,
	recipeURL,
} from '@/lib/inference-recipes.ts';
import { plainText } from '@/lib/inline-code.ts';
import { createPageMetadata } from '@/lib/metadata.ts';
import { renderInstruction } from '@/scripts/copy-command.ts';

function updatePage(doc: Document, recipe?: DemoRecipe) {
	const { title, description, url } = recipePage(recipe);
	const metadata = createPageMetadata({ description, path: url, title: `${title} | Hot Aisle` });
	const [image] = metadata.openGraph.images;
	doc.title = metadata.title;
	for (const heading of doc.querySelectorAll('main h1, .recipe-title-bar p')) {
		heading.textContent = title;
	}
	doc.head.querySelector('link[rel="canonical"]')?.setAttribute('href', metadata.openGraph.url);
	for (const [key, content] of Object.entries({
		title: metadata.title,
		description,
		keywords: metadata.keywords.join(', '),
		url: metadata.openGraph.url,
		image: image.url,
		'image:alt': image.alt,
	})) {
		const selector = `meta[name="${key}"], meta[property="og:${key}"], meta[name="twitter:${key}"]`;
		for (const meta of doc.head.querySelectorAll(selector)) {
			meta.setAttribute('content', content);
		}
	}
}

function updateCopy(panel: Element, text: string) {
	const button = panel.querySelector<HTMLButtonElement>('button[data-copy-default-label]');
	if (button) {
		button.dataset.copyCommandText = text;
		delete button.dataset.copyStatus;
		button.querySelector('[data-copy-feedback]')?.replaceChildren();
	}
}

function updateInstructions(doc: Document, recipe: DemoRecipe) {
	for (const key of ['name', 'task', 'goal', 'sample', 'model', 'minutes'] as const) {
		for (const field of doc.querySelectorAll(`[data-demo-field="${key}"]`)) {
			field.textContent = String(recipe[key]);
		}
	}
	const setup = doc.querySelector('[data-demo-prompt]');
	const review = setup?.querySelector('p');
	if (setup && review) {
		const prompt = agentPrompt(recipe);
		renderInstruction(review, prompt);
		updateCopy(setup, plainText(prompt));
	}
	const cloud = doc.querySelector('[data-demo-cloud-init]');
	const code = cloud?.querySelector('code');
	if (cloud && code) {
		const url = recipeURL(recipe);
		cloud.querySelector('a')?.setAttribute('href', `${recipePath(recipe)}.yaml`);
		code.textContent = url;
		updateCopy(cloud, url);
	}
}

function isPlainClick(event: MouseEvent) {
	return (
		!event.defaultPrevented &&
		event.button === 0 &&
		!(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
	);
}

export function initializeDemoModels(site: Window, links: NodeListOf<HTMLAnchorElement>) {
	let path = site.location.pathname;
	const syncModel = () => {
		if (path === site.location.pathname) {
			return;
		}
		path = site.location.pathname;
		const recipe = RECIPES.find((item) => recipePath(item) === path);
		updatePage(site.document, recipe);
		const selected = recipe ?? RECIPES[0];
		for (const link of links) {
			if (link.pathname === recipePath(selected)) {
				link.setAttribute('aria-current', 'page');
			} else {
				link.removeAttribute('aria-current');
			}
		}
		updateInstructions(site.document, selected);
	};

	for (const link of links) {
		link.addEventListener('click', (event) => {
			if (!isPlainClick(event)) {
				return;
			}
			event.preventDefault();
			if (link.pathname === site.location.pathname) {
				return;
			}
			// Keep the clicked card still even when the new title or introduction wraps.
			const { top } = link.getBoundingClientRect();
			site.history.pushState(site.history.state, '', link.href);
			syncModel();
			const delta = link.getBoundingClientRect().top - top;
			if (delta) {
				site.scrollBy({ top: delta, behavior: 'instant' });
			}
		});
	}
	site.addEventListener('popstate', syncModel);
}
