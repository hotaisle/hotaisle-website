import type { APIRoute } from 'astro';
import { experimentalRecipes, historicalRecipes } from '../../../scripts/recipe_history_site.ts';

interface FileProps {
	body: string;
	type: string;
}

export function getStaticPaths() {
	const paths: { params: { file: string }; props: FileProps }[] = [];
	for (const [id, { recipe, script }] of experimentalRecipes) {
		paths.push(
			{ params: { file: `${id}.sh` }, props: { body: script, type: 'text/plain' } },
			{
				params: { file: `${id}.json` },
				props: { body: JSON.stringify(recipe), type: 'application/json' },
			}
		);
	}
	for (const [id, { script }] of historicalRecipes) {
		paths.push({ params: { file: `${id}.sh` }, props: { body: script, type: 'text/plain' } });
	}
	return paths;
}

export const GET: APIRoute<FileProps> = ({ props }) =>
	new Response(props.body, {
		headers: {
			'Content-Type': `${props.type}; charset=utf-8`,
			'X-Content-Type-Options': 'nosniff',
		},
	});
