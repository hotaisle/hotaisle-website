import type { SearchResult } from '@/lib/search.ts';

interface ScoredSearchResult {
	result: SearchResult;
	score: number;
}

const DEFAULT_RESULT_LIMIT = 8;
const MIN_QUERY_LENGTH = 2;
const TITLE_EXACT_SCORE = 80;
const TITLE_TERM_SCORE = 20;
const DESCRIPTION_EXACT_SCORE = 30;
const DESCRIPTION_TERM_SCORE = 8;
const SEARCH_TEXT_EXACT_SCORE = 18;
const SEARCH_TEXT_TERM_SCORE = 4;
const TYPE_TERM_SCORE = 6;

function normalizeSearchText(value: string) {
	return value.trim().toLowerCase().replace(/\s+/gu, ' ');
}

function scoreSearchResult(
	result: SearchResult,
	normalizedQuery: string,
	queryTerms: string[],
	modelQuery: string
) {
	const canonical = normalizeSearchText(result.searchText ?? '');
	const weightedFields = [
		{
			exactScore: TITLE_EXACT_SCORE,
			termScore: TITLE_TERM_SCORE,
			value: normalizeSearchText(
				result.type === 'Tool' && result.alias
					? `${result.title} ${result.alias}`
					: result.title
			),
		},
		{
			exactScore: DESCRIPTION_EXACT_SCORE,
			termScore: DESCRIPTION_TERM_SCORE,
			value: normalizeSearchText(result.description),
		},
		{
			exactScore: SEARCH_TEXT_EXACT_SCORE,
			termScore: SEARCH_TEXT_TERM_SCORE,
			value: result.alias ? `${canonical} ${normalizeSearchText(result.alias)}` : canonical,
		},
		{
			exactScore: 0,
			termScore: TYPE_TERM_SCORE,
			value: normalizeSearchText(`${result.type} ${result.category}`),
		},
	] as const;
	// Repository aliases must not dilute the exact checkpoint match.
	const exactModel =
		result.type === 'Model' &&
		(canonical === modelQuery || canonical.endsWith(`/${modelQuery}`));
	let score = exactModel ? TITLE_EXACT_SCORE : 0;

	for (const { exactScore, termScore, value } of weightedFields) {
		score += value.includes(normalizedQuery) ? exactScore : 0;
		for (const term of queryTerms) {
			score += value.includes(term) ? termScore : 0;
		}
	}

	return score;
}

export function findSearchResults(
	results: SearchResult[],
	query: string,
	limit = DEFAULT_RESULT_LIMIT
) {
	const normalizedQuery = normalizeSearchText(query);
	if (normalizedQuery.length < MIN_QUERY_LENGTH) {
		return [];
	}

	const queryTerms = normalizedQuery.split(' ').filter(Boolean);
	const modelQuery = normalizedQuery.replaceAll('-', ' ');
	const scoredResults: ScoredSearchResult[] = [];
	for (const result of results) {
		const score = scoreSearchResult(result, normalizedQuery, queryTerms, modelQuery);
		if (score > 0) {
			scoredResults.push({ result, score });
		}
	}

	return scoredResults
		.sort(
			(left, right) =>
				right.score - left.score ||
				Number(!!left.result.blocked) - Number(!!right.result.blocked) ||
				left.result.title.localeCompare(right.result.title)
		)
		.slice(0, limit)
		.map(({ result }) => result);
}
