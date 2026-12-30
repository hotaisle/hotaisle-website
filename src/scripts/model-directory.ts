import { matchesModel, modelSearchTerms, modelSearchText, orderModels } from '@/lib/fit-search.ts';

const OPEN_FAMILIES_KEY = 'hotaisle:open-model-families';

interface SortedGuides {
	other: HTMLLIElement[];
	tested: HTMLLIElement[];
}

type FilterFamily = (terms: readonly string[], starting: boolean, sorted?: SortedGuides) => number;

function familyName(details: HTMLDetailsElement) {
	return details.querySelector('summary span')?.textContent;
}

function readOpenFamilies(site: Window) {
	try {
		const stored = site.localStorage.getItem(OPEN_FAMILIES_KEY);
		const names: unknown = stored && JSON.parse(stored);
		if (Array.isArray(names)) {
			return new Set(names.filter((name): name is string => typeof name === 'string'));
		}
	} catch {
		// Storage may be blocked or contain an invalid preference.
	}
	return new Set<string>();
}

function rememberFamilies(grouped: HTMLElement, browsing: () => boolean) {
	const site = grouped.ownerDocument.defaultView;
	if (!site) {
		return;
	}
	const open = readOpenFamilies(site);
	let revealed: HTMLDetailsElement | null = null;
	if (open.size) {
		for (const details of grouped.querySelectorAll('details')) {
			const name = familyName(details);
			if (name && open.has(name)) {
				details.open = true;
			}
		}
	}

	grouped.addEventListener(
		'toggle',
		({ target }) => {
			if (!(browsing() && target instanceof site.HTMLDetailsElement)) {
				return;
			}
			// Opening a selection is temporary, not a change to the user's saved families.
			if (target === revealed) {
				if (!target.open) {
					revealed = null;
				}
				return;
			}
			const name = familyName(target);
			if (!name || open.has(name) === target.open) {
				return;
			}
			if (target.open) {
				open.add(name);
			} else {
				open.delete(name);
			}
			try {
				if (open.size) {
					site.localStorage.setItem(OPEN_FAMILIES_KEY, JSON.stringify([...open]));
				} else {
					site.localStorage.removeItem(OPEN_FAMILIES_KEY);
				}
			} catch {
				// Browsing still works when preferences cannot be saved.
			}
		},
		{ capture: true }
	);

	return (family: HTMLDetailsElement | null) => {
		if (family === revealed) {
			return;
		}
		if (revealed) {
			revealed.open = false;
		}
		revealed = family?.open ? null : family;
		if (revealed) {
			revealed.open = true;
		}
	};
}

function guideURL(guide: string, choice: HTMLElement) {
	return choice.previousElementSibling?.hasAttribute('data-model-choice')
		? `${guide}?model=${choice.dataset.modelChoice}`
		: guide;
}

function guideRow(item: HTMLLIElement, family?: string) {
	const link = item.querySelector('a');
	if (!link) {
		throw new Error(`Missing guide link for ${item.dataset.checkpoint}`);
	}
	const model = `${family} ${item.dataset.checkpoint} ${link.firstElementChild?.textContent}`;
	// Match every term against one configuration, never two siblings on the same guide.
	const choices = Array.from(
		link.querySelectorAll<HTMLElement>('[data-model-choice]'),
		(choice) => ({
			tested: !!choice.querySelector('.fit-tested'),
			text: modelSearchText(`${model} ${choice.textContent}`),
			url: link.dataset.guide && guideURL(link.dataset.guide, choice),
		})
	);
	return (terms: readonly string[], sorted?: SortedGuides) => {
		let match: (typeof choices)[number] | undefined;
		for (const choice of choices) {
			if (!matchesModel(choice.text, terms)) {
				continue;
			}
			if (!sorted || choice.tested) {
				match = choice;
				break;
			}
			match ??= choice;
		}
		item.toggleAttribute('hidden', !match);
		if (match?.url && link.getAttribute('href') !== match.url) {
			link.setAttribute('href', match.url);
		}
		if (sorted) {
			const group = match?.tested ? sorted.tested : sorted.other;
			group.push(item);
		}
		return !!match;
	};
}

function familyFilter(details: HTMLDetailsElement): FilterFamily {
	const count = details.querySelector('summary small');
	const family = familyName(details);
	const list = details.querySelector('ul');
	const items = details.querySelectorAll('li');
	const rows = Array.from(items, (item) => guideRow(item, family));
	let wasOpen = details.open;

	return (terms, starting, sorted) => {
		if (starting) {
			wasOpen = details.open;
		}
		let matches = 0;
		for (const filter of rows) {
			if (filter(terms, sorted)) {
				matches += 1;
			}
		}
		if (sorted) {
			return matches;
		}
		if (list && !list.firstElementChild) {
			orderModels(list, items);
		}
		details.hidden = matches === 0;
		details.open = terms.length > 0 ? matches > 0 : wasOpen;
		if (count && count.textContent !== `(${matches})`) {
			count.textContent = `(${matches})`;
		}
		return matches;
	};
}

function directoryHeading(title: string, filtering: boolean, matches: number, tested: boolean) {
	if (!filtering) {
		return tested ? 'Tested first' : title;
	}
	const results = matches === 1 ? '1 search result' : `${matches} search results`;
	return tested ? `${results} · Tested first` : results;
}

export function initializeModelDirectory(doc: Document, searched?: (id: string) => void) {
	const directory = doc.querySelector<HTMLElement>('[data-model-directory]');
	const search = directory?.querySelector('search');
	const input = search?.querySelector('input');
	const sort = search?.querySelector('select');
	const clear = directory?.querySelector('button');
	const status = directory?.querySelector('output');
	const grouped = directory?.querySelector<HTMLElement>('[data-model-families]');
	const list = directory?.querySelector<HTMLUListElement>('[data-sorted-models]');
	if (
		!(
			directory &&
			search?.hasAttribute('inert') &&
			input &&
			sort &&
			clear &&
			status &&
			grouped &&
			list
		)
	) {
		return;
	}

	const activated = (event: MouseEvent) => {
		if (
			!searched ||
			event.defaultPrevented ||
			(event.type === 'auxclick' && event.button !== 1) ||
			!modelSearchTerms(input.value).length
		) {
			return;
		}
		const link = (event.target as Element | null)?.closest('a');
		if (!link || link.closest('[hidden]')) {
			return;
		}
		const id =
			(event.target as Element).closest<HTMLElement>('[data-model-choice]')?.dataset
				.modelChoice ??
			new URL(link.href).searchParams.get('model') ??
			link.querySelector<HTMLElement>('[data-model-choice]')?.dataset.modelChoice;
		if (id) {
			searched(id);
		}
	};
	directory.addEventListener('click', activated);
	directory.addEventListener('auxclick', activated);
	const recent = directory.querySelector<HTMLElement>('[data-recent-models]');
	const title = status.textContent;
	let browsing = true;
	const reveal = rememberFamilies(grouped, () => browsing);
	let selected: NodeListOf<HTMLElement> | undefined;
	const showSelection = () => {
		let family: HTMLDetailsElement | null = null;
		for (const choice of selected ?? []) {
			family ??= choice.closest('details');
			const link = choice.closest('a');
			if (link?.dataset.guide) {
				link.href = guideURL(link.dataset.guide, choice);
			}
		}
		reveal?.(family);
	};
	let families: FilterFamily[] | undefined;
	const update = () => {
		const terms = modelSearchTerms(input.value);
		const filtering = terms.length > 0;
		const sorted: SortedGuides | undefined =
			sort.value === 'tested' ? { tested: [], other: [] } : undefined;
		families ??= Array.from(grouped.querySelectorAll('details'), familyFilter);
		const starting = browsing;
		browsing = !(filtering || sorted);
		let matches = 0;
		for (const filter of families) {
			matches += filter(terms, starting, sorted);
		}
		if (sorted) {
			orderModels(list, sorted.tested, sorted.other);
		}
		list.hidden = !sorted;
		grouped.hidden = !!sorted;
		recent?.toggleAttribute('hidden', !browsing);
		clear.hidden = !filtering;
		const heading = directoryHeading(title, filtering, matches, !!sorted);
		if (status.textContent !== heading) {
			status.textContent = heading;
		}
		if (browsing && !starting) {
			showSelection();
		}
	};

	input.addEventListener('input', update);
	sort.addEventListener('change', update);
	clear.addEventListener('click', () => {
		input.value = '';
		input.focus();
		update();
	});
	search.removeAttribute('inert');
	if (input.value || sort.value === 'tested') {
		update();
	}

	return (id: string) => {
		for (const choice of selected ?? []) {
			choice.removeAttribute('aria-current');
			const link = choice.closest('a');
			if (link?.dataset.guide && (browsing || recent?.contains(link))) {
				link.href = link.dataset.guide;
			}
		}
		selected = directory.querySelectorAll<HTMLElement>(`[data-model-choice="${id}"]`);
		for (const choice of selected) {
			choice.setAttribute('aria-current', 'true');
		}
		if (browsing) {
			showSelection();
		}
	};
}
