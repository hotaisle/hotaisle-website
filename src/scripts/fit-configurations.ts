import type { ModelChoice } from '@/lib/fit-directory.ts';
import type { LookupModel } from '@/lib/fit-models.ts';
import { recipeTools, TOOL_LABELS } from '@/lib/fit-tools.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import { element } from '@/scripts/fit-element.ts';
import { testedDate } from '@/scripts/model-picker.ts';

export function configurationChoices(choices: readonly ModelChoice[], checkpoint: string) {
	const matches = checkpoint ? choices.filter((choice) => choice.checkpoint === checkpoint) : [];
	return matches.length > 1 ? matches : [];
}

export function configurationId(choice: ModelChoice) {
	return `${choice.value === choice.checkpoint ? 'estimate' : choice.id}-option`;
}

export function configurationLabel(choice: ModelChoice, recipe?: ServingRecipe) {
	const { blocked, checkpoint, detail, live, value } = choice;
	if (value === checkpoint) {
		return detail;
	}
	let label = detail;
	if (live) {
		const variant = new URL(value).searchParams.get('variant');
		if (!blocked) {
			label += ' · Live';
		}
		if (variant) {
			label += ` (${variant.replaceAll('_', ' ')})`;
		}
	}
	if (!blocked && (recipe ?? choice).manualOnly) {
		label += ' · Manual launch';
	}
	return label;
}

export function configurationUntested(choice: ModelChoice, recipe?: ServingRecipe) {
	return (
		choice.value !== choice.checkpoint && !choice.blocked && !(recipe ?? choice).testedVersion
	);
}

function renderLabel(target: Element, choice: ModelChoice, recipe?: ServingRecipe) {
	const doc = target.ownerDocument;
	const title = doc.createElement('span');
	title.textContent = configurationLabel(choice, recipe);
	target.replaceChildren(title);
	const { testedAt, testedVersion } = recipe ?? choice;
	const tools = recipe ? recipeTools(recipe) : choice.tools;
	if (testedVersion) {
		const badge = doc.createElement('strong');
		badge.className = 'fit-tested';
		badge.textContent = 'Tested';
		if (testedAt) {
			badge.dataset.testedAt = testedAt;
			badge.title = testedDate(testedAt);
		}
		target.append(' ', badge);
	} else if (configurationUntested(choice, recipe)) {
		const badge = doc.createElement('strong');
		badge.className = 'fit-untested';
		badge.textContent = 'Untested';
		target.append(' ', badge);
	}
	if (tools) {
		const badge = doc.createElement('strong');
		badge.className = 'fit-tools';
		badge.textContent = TOOL_LABELS[tools];
		target.append(' ', badge);
	}
}

function refreshOption(
	input: HTMLInputElement,
	choice: ModelChoice,
	previous: ModelChoice | undefined,
	recipe?: ServingRecipe
) {
	const label = input.nextElementSibling;
	if (!label) {
		return;
	}
	if (choice === previous && !input.checked) {
		renderLabel(label, choice);
	} else if (input.checked && recipe) {
		renderLabel(label, choice, recipe);
	} else if (input.checked && !previous && choice.testedVersion) {
		// A restored link may override tested defaults. Keep existing badges on ordinary switches.
		label.textContent = configurationLabel(choice);
	}
}

function createOption(template: HTMLTemplateElement, choice: ModelChoice) {
	const row = template.ownerDocument.importNode(template.content, true);
	const label = row.querySelector('label');
	const input = row.querySelector('input');
	const text = row.querySelector('span');
	if (!(label && input && text)) {
		throw new Error('Missing configuration option');
	}
	input.id = `fit-${configurationId(choice)}`;
	input.value = choice.value;
	label.htmlFor = input.id;
	renderLabel(text, choice);
	return row;
}

export function setupConfigurations(
	doc: Document,
	choices: readonly ModelChoice[],
	choose: (choice: ModelChoice) => void
) {
	const field = element<HTMLFieldSetElement>(doc, 'configuration');
	const options = element(doc, 'configuration-options');
	const template = element<HTMLTemplateElement>(doc, 'configuration-template');
	let checkpoint: string | undefined;
	let selected: ModelChoice | undefined;
	let group: ModelChoice[] = [];
	let inputs = options.querySelectorAll('input');
	options.addEventListener('change', () => {
		const value = options.querySelector<HTMLInputElement>('input:checked')?.value;
		const choice = group.find((item) => item.value === value);
		if (choice) {
			choose(choice);
		}
	});

	const showGroup = (next: string) => {
		if (next === checkpoint) {
			return;
		}
		checkpoint = next;
		group = configurationChoices(choices, checkpoint);
		field.hidden = !group.length;
		// Keep the guide's server-rendered controls and retain focus on engine changes.
		if (inputs[0]?.value !== group[0]?.value) {
			options.replaceChildren(...group.map((choice) => createOption(template, choice)));
			inputs = options.querySelectorAll('input');
		}
	};
	return (current: ModelChoice, model?: LookupModel | ServingRecipe) => {
		const recipe = model && 'commands' in model ? model : undefined;
		showGroup(model && 'id' in model ? model.id : (recipe?.checkpoint ?? current.checkpoint));
		for (const [index, choice] of group.entries()) {
			const input = inputs[index];
			input.checked = choice === current;
			refreshOption(input, choice, selected, recipe);
		}
		selected = current;
	};
}
