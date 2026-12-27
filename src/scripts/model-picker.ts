import type { ModelChoice } from '@/lib/fit-directory.ts';
import { matchesModel, modelSearchTerms, modelSearchText } from '@/lib/fit-search.ts';

const ANNOUNCE_DELAY = 250;

function createOption(list: HTMLElement, choice: ModelChoice, select: () => void) {
	const doc = list.ownerDocument;
	const option = doc.createElement('div');
	option.id = `fit-option-${choice.id}`;
	option.setAttribute('role', 'option');
	option.textContent = choice.label;
	const detail = doc.createElement('span');
	const [publisher] = choice.checkpoint.split('/');
	detail.textContent = `${publisher} · ${choice.detail}`;
	if (choice.tested) {
		const badge = doc.createElement('strong');
		badge.className = 'fit-tested';
		badge.textContent = 'Tested';
		detail.append(' ', badge);
	}
	option.append(detail);
	option.addEventListener('click', select);
	list.append(option);
	return {
		option,
		text: modelSearchText(`${choice.checkpoint} ${option.textContent}`),
	};
}

export function setupModelSearch(
	input: HTMLInputElement,
	popup: HTMLElement,
	list: HTMLElement,
	status: HTMLElement,
	choices: ModelChoice[],
	choose: (choice: ModelChoice) => void
) {
	let committed = input.value;
	let rows: ReturnType<typeof createOption>[] | undefined;
	let results: HTMLElement[] = [];
	let active = -1;
	let announcement: ReturnType<typeof setTimeout> | undefined;

	const highlight = (index: number) => {
		results[active]?.removeAttribute('aria-selected');
		active = index;
		const option = results[index];
		if (option) {
			option.setAttribute('aria-selected', 'true');
			input.setAttribute('aria-activedescendant', option.id);
		} else {
			input.removeAttribute('aria-activedescendant');
		}
	};
	const close = () => {
		clearTimeout(announcement);
		highlight(-1);
		popup.hidden = true;
		input.setAttribute('aria-expanded', 'false');
		input.value = committed;
		status.textContent = '';
	};
	const filter = () => {
		// Leave the hundreds of options out of the DOM until the picker is used.
		rows ??= choices.map((choice) => createOption(list, choice, () => choose(choice)));
		const terms = modelSearchTerms(input.value);
		highlight(-1);
		results = [];
		for (const { option, text } of rows) {
			const visible = matchesModel(text, terms);
			if (option.hidden === visible) {
				option.hidden = !visible;
			}
			if (visible) {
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
		if (popup.hidden) {
			input.value = '';
			filter();
		}
	};
	input.addEventListener('focus', open);
	input.addEventListener('click', open);
	input.addEventListener('input', filter);
	input.addEventListener('blur', close);
	// Keep focus on the combobox while clicking an option or dragging the scrollbar.
	popup.addEventListener('mousedown', (event) => event.preventDefault());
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
			results[active].scrollIntoView({ block: 'nearest' });
		} else if (!popup.hidden && event.key === 'Enter') {
			event.preventDefault();
			results[active]?.click();
		} else if (!popup.hidden && event.key === 'Escape') {
			event.preventDefault();
			close();
			input.select();
		}
	});
	return (choice: ModelChoice) => {
		committed = choice.label;
		close();
		if (input === input.ownerDocument.activeElement) {
			input.select();
		}
	};
}
