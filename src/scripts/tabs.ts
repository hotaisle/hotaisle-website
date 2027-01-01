interface TabItem {
	panel: Element;
	tab: HTMLButtonElement;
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

// Moving focus must not fetch a panel or navigate. Enter and Space click the button.
export function setupTabs(items: TabItem[], hidden: '' | 'until-found' = '') {
	for (const [index, { tab }] of items.entries()) {
		tab.addEventListener('keydown', (event) => {
			const next = nextTab(index, event.key, items.length);
			if (next !== undefined) {
				event.preventDefault();
				items[next].tab.focus();
			}
		});
	}
	return (active: HTMLButtonElement) => {
		for (const { tab, panel } of items) {
			const selected = tab === active;
			tab.setAttribute('aria-selected', String(selected));
			tab.tabIndex = selected ? 0 : -1;
			if (selected) {
				panel.removeAttribute('hidden');
			} else {
				panel.setAttribute('hidden', hidden);
			}
		}
	};
}
