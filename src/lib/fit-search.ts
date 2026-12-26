const SEPARATORS = /[^a-z0-9]+/gu;
const WORD_BREAK = /\s+/u;

// Hub IDs, friendly recipe names and search queries use different punctuation.
export function modelSearchText(value: string) {
	return value.toLowerCase().replace(SEPARATORS, '');
}

export function modelSearchTerms(query: string) {
	return query.split(WORD_BREAK).map(modelSearchText).filter(Boolean);
}

export function matchesModel(text: string, terms: readonly string[]) {
	return terms.every((term) => text.includes(term));
}
