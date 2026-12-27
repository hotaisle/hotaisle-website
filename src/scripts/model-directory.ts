import { matchesModel, modelSearchTerms, modelSearchText } from '@/lib/fit-search.ts';

type FilterFamily = (terms: readonly string[], starting: boolean) => number;

function familyFilter(details: HTMLDetailsElement): FilterFamily {
	const count = details.querySelector('summary small');
	const family = details.querySelector('summary span')?.textContent;
	const rows = Array.from(details.querySelectorAll('li'), (item) => {
		const link = item.querySelector('a');
		if (!link) {
			throw new Error(`Missing guide link for ${item.dataset.checkpoint}`);
		}
		const guide = link.getAttribute('href');
		const model = `${family} ${item.dataset.checkpoint} ${link.firstElementChild?.textContent}`;
		// Match every term against one configuration, never two siblings on the same guide.
		const choices = Array.from(
			link.querySelectorAll<HTMLElement>('[data-model-choice]'),
			(choice, index) => ({
				text: modelSearchText(`${model} ${choice.textContent}`),
				url: index ? `${guide}?model=${choice.dataset.modelChoice}` : guide,
			})
		);
		return { item, link, choices };
	});
	let wasOpen = details.open;

	return (terms, starting) => {
		if (starting) {
			wasOpen = details.open;
		}
		let matches = 0;
		for (const { item, link, choices } of rows) {
			const match = choices.find(({ text }) => matchesModel(text, terms));
			item.toggleAttribute('hidden', !match);
			if (match) {
				if (choices.length > 1 && match.url && link.getAttribute('href') !== match.url) {
					link.setAttribute('href', match.url);
				}
				matches += 1;
			}
		}
		details.toggleAttribute('hidden', matches === 0);
		details.open = terms.length > 0 ? matches > 0 : wasOpen;
		if (count && count.textContent !== `(${matches})`) {
			count.textContent = `(${matches})`;
		}
		return matches;
	};
}

export function initializeModelDirectory(doc: Document) {
	const directory = doc.querySelector('[data-model-directory]');
	const search = directory?.querySelector('search');
	const input = search?.querySelector('input');
	const clear = directory?.querySelector('button');
	const status = directory?.querySelector('output');
	if (!(directory && search?.hidden && input && clear && status)) {
		return;
	}

	const recent = directory.querySelector<HTMLElement>('[data-recent-models]');
	let families: FilterFamily[] | undefined;
	const title = status.textContent;
	let filtering = false;
	const update = () => {
		const terms = modelSearchTerms(input.value);
		const active = terms.length > 0;
		if (!(filtering || active)) {
			return;
		}
		families ??= Array.from(directory.querySelectorAll('details'), familyFilter);
		let matches = 0;
		for (const filter of families) {
			matches += filter(terms, active && !filtering);
		}
		filtering = active;
		recent?.toggleAttribute('hidden', active);
		clear.hidden = !active;
		const results = matches > 0 ? 'Search results' : 'No matching guides or recipes';
		const heading = active ? results : title;
		if (status.textContent !== heading) {
			status.textContent = heading;
		}
	};

	input.addEventListener('input', update);
	clear.addEventListener('click', () => {
		input.value = '';
		input.focus();
		update();
	});
	search.hidden = false;
	if (input.value) {
		update();
	}
}
