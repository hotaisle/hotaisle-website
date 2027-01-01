import type { APIRoute } from 'astro';
import type { FitHistory } from '@/lib/fit-history.ts';
import { histories } from '../../../scripts/recipe_history_site.ts';

export function getStaticPaths() {
	return histories.map((history) => ({
		params: { selection: history.selection },
		props: { history },
	}));
}

export const GET: APIRoute<{ history: FitHistory }> = ({ props }) => Response.json(props.history);
