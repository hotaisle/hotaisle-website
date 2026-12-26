import type { APIRoute } from 'astro';
import { demoCloudInit } from '@/lib/demo-cloud-init.ts';
import type { DemoRecipe } from '@/lib/inference-recipes.ts';
import { RECIPES } from '@/lib/inference-recipes.ts';

export function getStaticPaths() {
	return RECIPES.map((recipe) => ({ params: { slug: recipe.slug }, props: { recipe } }));
}

export const GET: APIRoute<{ recipe: DemoRecipe }> = ({ props }) =>
	new Response(demoCloudInit(props.recipe), {
		headers: { 'Content-Type': 'text/plain; charset=utf-8' },
	});
