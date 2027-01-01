import { initializeDemoModels } from '@/scripts/demo-models.ts';
import { setupTabs } from '@/scripts/tabs.ts';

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

	const selectTab = setupTabs(methods, 'until-found');
	const syncMethod = () => {
		const { search } = site.location;
		const id = new URLSearchParams(search).get('tab');
		const current = methods.find(({ panel }) => panel.id === id) ?? methods[0];
		selectTab(current.tab);
		for (const link of links) {
			if (link.search !== search) {
				link.search = search;
			}
		}
		return current.tab;
	};

	for (const { tab, panel } of methods) {
		tab.addEventListener('click', () => {
			if (tab.getAttribute('aria-selected') !== 'true') {
				site.history.pushState(site.history.state, '', tabQuery(panel.id));
				syncMethod();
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
