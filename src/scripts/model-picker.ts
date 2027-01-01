import type { ModelChoice } from '@/lib/fit-directory.ts';
import {
	matchesModel,
	modelFamily,
	modelSearchTerms,
	modelSearchText,
	orderModels,
} from '@/lib/fit-search.ts';
import { TOOL_LABELS } from '@/lib/fit-tools.ts';
import { element } from '@/scripts/fit-element.ts';

const ANNOUNCE_DELAY = 250;
const SEARCH_PAUSE = 1000;
const LOCAL_DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' });
const optionId = (choice: ModelChoice) => `fit-option-${choice.id}`;

export function testedDate(utc: string) {
	return `Tested on ${LOCAL_DATE.format(Date.parse(utc))}`;
}

function appendBadge(option: HTMLElement, className: string, text: string, title: string) {
	const badge = option.ownerDocument.createElement('strong');
	badge.className = className;
	badge.textContent = text;
	badge.title = title;
	option.append(badge);
}

function createOption(list: HTMLElement, choice: ModelChoice, select: () => void) {
	const doc = list.ownerDocument;
	const option = doc.createElement('div');
	option.id = optionId(choice);
	option.setAttribute('role', 'option');
	const name = doc.createElement('span');
	name.textContent = choice.label;
	const detail = doc.createElement('small');
	const [publisher] = choice.checkpoint.split('/');
	detail.textContent = `${publisher} · ${choice.detail}`;
	option.append(name, detail);

	const tested =
		choice.testedVersion && choice.testedAt
			? `${testedDate(choice.testedAt)} · ${choice.testedVersion}`
			: '';
	const tools = choice.tools ? TOOL_LABELS[choice.tools] : '';
	if (tested) {
		appendBadge(option, 'fit-tested', 'Tested', tested);
	}
	if (tools) {
		appendBadge(
			option,
			'fit-tools',
			choice.tools === 'omp' ? 'Tools with omp' : 'Tools',
			tools
		);
	}
	if (tested || tools) {
		option.setAttribute(
			'aria-description',
			tested && tools ? `${tested}. ${tools}` : tested || tools
		);
	}
	option.addEventListener('click', select);
	list.append(option);
	return {
		family: modelFamily(choice),
		option,
		tested: !!choice.testedVersion,
		text: modelSearchText(
			`${choice.checkpoint} ${choice.repository ?? ''} ${option.textContent} ${choice.testedVersion ?? ''} ${tools}`
		),
	};
}

export function setupModelSearch(
	input: HTMLInputElement,
	choices: ModelChoice[],
	choose: (choice?: ModelChoice) => void,
	searched: (choice: ModelChoice) => void
) {
	const doc = input.ownerDocument;
	const popup = element(doc, 'model-popup');
	const list = element(doc, 'model-options');
	const status = element(doc, 'model-status');
	const testedFirst = element<HTMLInputElement>(doc, 'tested-first');
	const clear = element<HTMLButtonElement>(doc, 'model-clear');
	let clearing = false;
	let committed: ModelChoice | undefined;
	let selected: HTMLElement | null = null;
	let query: string | undefined;
	let original: ReturnType<typeof createOption>[] | undefined;
	let rows: typeof original;
	let sorted = false;
	let results: HTMLElement[] = [];
	let active = -1;
	let announcement: ReturnType<typeof setTimeout> | undefined;
	let searchPause: ReturnType<typeof setTimeout> | undefined;

	const highlight = (index: number) => {
		results[active]?.removeAttribute('data-active');
		active = index;
		const option = results[index];
		if (option) {
			option.setAttribute('data-active', '');
			input.setAttribute('aria-activedescendant', option.id);
		} else {
			input.removeAttribute('aria-activedescendant');
		}
	};
	// Only scroll the popup. scrollIntoView can move the page as well.
	const reveal = (option: HTMLElement) => {
		const { offsetTop: top, offsetHeight: height } = option;
		const { scrollTop, clientHeight } = popup;
		if (top < scrollTop) {
			popup.scrollTop = top;
		} else if (top + height > scrollTop + clientHeight) {
			popup.scrollTop = top + height - clientHeight;
		}
	};
	const close = () => {
		clearTimeout(searchPause);
		clearTimeout(announcement);
		highlight(-1);
		popup.hidden = true;
		input.setAttribute('aria-expanded', 'false');
		input.value = committed?.label ?? '';
		status.textContent = '';
	};
	const orderedRows = () => {
		// Leave the hundreds of options out of the DOM until the picker is used.
		original ??= choices.map((choice) =>
			createOption(list, choice, () => {
				if (modelSearchTerms(query ?? '').length) {
					searched(choice);
				}
				choose(choice);
			})
		);
		if (!selected && committed?.value) {
			selected = list.querySelector<HTMLElement>(`[id="${optionId(committed)}"]`);
			selected?.setAttribute('aria-selected', 'true');
		}
		rows ??= original;
		if (sorted !== testedFirst.checked) {
			sorted = testedFirst.checked;
			rows = sorted
				? original.toSorted((a, b) => Number(b.tested) - Number(a.tested))
				: original;
			orderModels(
				list,
				rows.map(({ option }) => option)
			);
		}
		return rows;
	};
	const filter = () => {
		clearTimeout(searchPause);
		const terms = modelSearchTerms(query ?? '');
		highlight(-1);
		results = [];
		let previousFamily: string | undefined;
		for (const { family, option, text } of orderedRows()) {
			const visible = matchesModel(text, terms);
			if (option.hidden === visible) {
				option.hidden = !visible;
			}
			if (visible) {
				const divider = previousFamily !== undefined && family !== previousFamily;
				option.toggleAttribute('data-family-start', divider);
				previousFamily = family;
				results.push(option);
			}
		}
		list.hidden = !results.length;
		popup.hidden = false;
		input.setAttribute('aria-expanded', 'true');
		popup.scrollTop = 0;
		if (terms.length && results.length) {
			highlight(0);
		}
		clearTimeout(announcement);
		announcement = setTimeout(() => {
			status.textContent = results.length === 1 ? '1 match' : `${results.length} matches`;
		}, ANNOUNCE_DELAY);
	};
	const open = () => {
		if (clearing || !popup.hidden) {
			return;
		}
		if (query === undefined) {
			input.select();
		} else {
			input.value = query;
		}
		filter();
		if (selected && !selected.hidden && query !== '') {
			highlight(results.indexOf(selected));
			reveal(selected);
		}
	};
	const closeOnExit = ({ relatedTarget }: FocusEvent) => {
		if (relatedTarget !== input && relatedTarget !== testedFirst && relatedTarget !== clear) {
			close();
		}
	};
	// Pressing the label can blur the search before the checkbox receives focus.
	const keepSearchFocus = (event: MouseEvent) => {
		if (!popup.hidden) {
			event.preventDefault();
		}
	};
	// After a selection the field still has focus. Don't let mouseup collapse its selected label.
	input.addEventListener('mousedown', (event) => {
		const reopening = popup.hidden && doc.activeElement === input;
		if (reopening && event.button === 0 && query === undefined) {
			event.preventDefault();
		}
	});
	input.addEventListener('focus', open);
	input.addEventListener('click', open);
	input.addEventListener('input', () => {
		query = input.value;
		filter();
		// An unambiguous, settled search also shows demand when nobody clicks.
		// Never attribute every match for a family name or a transient keystroke.
		if (results.length === 1 && modelSearchTerms(query).length) {
			const match = choices.find((choice) => optionId(choice) === results[0].id);
			if (match) {
				searchPause = setTimeout(() => {
					if (!(doc.hidden || popup.hidden)) {
						searched(match);
					}
				}, SEARCH_PAUSE);
			}
		}
	});
	input.addEventListener('blur', closeOnExit);
	testedFirst.addEventListener('blur', closeOnExit);
	clear.addEventListener('blur', closeOnExit);
	clear.addEventListener('mousedown', keepSearchFocus);
	clear.addEventListener('click', () => {
		// Return focus before the empty field hides the button, without opening the list.
		clearing = true;
		input.focus({ preventScroll: true });
		clearing = false;
		choose();
	});
	testedFirst.closest('label')?.addEventListener('mousedown', keepSearchFocus);
	popup.addEventListener('mousedown', keepSearchFocus);
	testedFirst.addEventListener('change', () => {
		if (!popup.hidden) {
			filter();
			input.focus({ preventScroll: true });
		}
	});
	input.addEventListener('keydown', (event) => {
		if (event.isComposing) {
			return;
		}
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			open();
			if (!results.length) {
				return;
			}
			const next = event.key === 'ArrowDown' ? active + 1 : active - 1;
			highlight(next < 0 ? results.length - 1 : next % results.length);
			reveal(results[active]);
		} else if (!popup.hidden && event.key === 'Enter') {
			event.preventDefault();
			results[active]?.click();
		} else if (!popup.hidden && event.key === 'Escape') {
			event.preventDefault();
			close();
			input.select();
		}
	});
	return (choice?: ModelChoice) => {
		selected?.removeAttribute('aria-selected');
		selected = null;
		committed = choice;
		if (!choice) {
			input.value = '';
			query = undefined;
			if (!popup.hidden) {
				filter();
			}
			return;
		}
		if (query === '') {
			query = undefined;
		}
		close();
		if (input === doc.activeElement) {
			input.select();
		}
	};
}
