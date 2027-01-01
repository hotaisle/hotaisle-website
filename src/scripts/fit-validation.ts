import type { ValidationResult } from '@/lib/fit-history.ts';

const MAX_FACT_COLUMNS = 6;

function factList(doc: Document, facts: ValidationResult['facts']) {
	const list = doc.createElement('dl');
	// Balance long sets across rows instead of leaving a lone value at the bottom.
	const rows = Math.ceil(facts.length / MAX_FACT_COLUMNS);
	list.style.setProperty('--fact-columns', String(Math.ceil(facts.length / rows)));
	list.className =
		'mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-x-5 gap-y-3 text-sm @4xl:grid-cols-[repeat(var(--fact-columns),minmax(0,1fr))]';
	for (const [label, value] of facts) {
		const pair = doc.createElement('div');
		const term = doc.createElement('dt');
		term.className = 'text-muted-foreground';
		term.textContent = label;
		const definition = doc.createElement('dd');
		definition.className = 'mt-0.5 font-medium tabular-nums';
		definition.textContent = value;
		pair.append(term, definition);
		list.append(pair);
	}
	return list;
}

export function showValidation(target: HTMLElement, result: ValidationResult) {
	const doc = target.ownerDocument;
	const panel = doc.createElement('div');
	panel.className = 'bg-muted @container mt-3 px-4 py-3 text-sm';
	const header = doc.createElement('div');
	header.className = 'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1';
	const label = doc.createElement('strong');
	label.textContent = `${result.task} check passed`;
	header.append(label);
	if (result.endpoint) {
		const endpoint = doc.createElement('code');
		endpoint.className = 'text-muted-foreground wrap-anywhere';
		endpoint.textContent = result.endpoint;
		header.append(endpoint);
	}
	panel.append(header);
	if (result.facts.length) {
		panel.append(factList(doc, result.facts));
	}
	if (result.settings) {
		const settings = doc.createElement('small');
		settings.className = 'border-border text-muted-foreground mt-3 block border-t pt-2 text-sm';
		settings.textContent = result.settings
			.map(([name, value]) => `${name}: ${value}`)
			.join(' · ');
		panel.append(settings);
	}
	target.append(panel);
}
