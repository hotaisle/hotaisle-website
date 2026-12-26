import { initializeDemoModels } from '@/scripts/demo-models.ts';

export function initializeDemoMethods(doc: Document) {
	const site = doc.defaultView;
	const group = doc.querySelector('[data-demo-methods]');
	if (!(site && group)) {
		return;
	}

	const links = doc.querySelectorAll<HTMLAnchorElement>('nav[aria-labelledby="pick-model"] a');
	initializeDemoModels(site, links);
	const methods = Array.from(
		group.querySelectorAll<HTMLButtonElement>('button[role="tab"]'),
		(tab) => {
			const panel = group.querySelector(`#${tab.getAttribute('aria-controls')}`);
			if (!panel) {
				throw new Error(`Missing demo instructions for ${tab.id}`);
			}
			return { tab, panel };
		}
	);

	const tabQuery = (id: string) => {
		const params = new URLSearchParams(site.location.search);
		params.set('tab', id);
		return `?${params}`;
	};

	const syncMethod = () => {
		const { search } = site.location;
		const id = new URLSearchParams(search).get('tab');
		const current = methods.find(({ panel }) => panel.id === id) ?? methods[0];
		for (const method of methods) {
			const selected = method === current;
			method.tab.setAttribute('aria-selected', String(selected));
			method.tab.tabIndex = selected ? 0 : -1;
			if (selected) {
				method.panel.removeAttribute('hidden');
			} else {
				method.panel.setAttribute('hidden', 'until-found');
			}
		}
		for (const link of links) {
			if (link.search !== search) {
				link.search = search;
			}
		}
		return current.tab;
	};

	for (const [index, { tab, panel }] of methods.entries()) {
		tab.addEventListener('click', () => {
			if (tab.getAttribute('aria-selected') !== 'true') {
				site.history.pushState(site.history.state, '', tabQuery(panel.id));
				syncMethod();
			}
		});
		// Move focus without adding history entries until Enter or Space activates a tab.
		tab.addEventListener('keydown', (event) => {
			const next = nextTab(index, event.key, methods.length);
			if (next !== undefined) {
				event.preventDefault();
				methods[next].tab.focus();
			}
		});
		panel.addEventListener('beforematch', () => {
			site.history.replaceState(site.history.state, '', tabQuery(panel.id));
			syncMethod();
		});
	}

	syncMethod();
	site.addEventListener('popstate', () => {
		const hadFocus = group.contains(doc.activeElement);
		const selected = syncMethod();
		if (hadFocus) {
			selected.focus({ preventScroll: true });
		}
	});
}

function nextTab(index: number, key: string, count: number) {
	switch (key) {
		case 'ArrowLeft':
			return (index + count - 1) % count;
		case 'ArrowRight':
			return (index + 1) % count;
		case 'Home':
			return 0;
		case 'End':
			return count - 1;
		default:
			return;
	}
}
