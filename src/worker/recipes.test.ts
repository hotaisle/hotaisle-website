import { describe, expect, test } from 'bun:test';
import { homepageRecipesUrl, legacyRecipesUrl } from '@/lib/recipes.ts';
import worker from '@/worker/index.ts';

const SITE = 'https://hotaisle.xyz';
const RECIPES = 'https://recipes.hotaisle.app/';
const SETTINGS =
	'?model=custom&recipe=https%3a%2f%2fexample.org%2Fx%23a%3D1%26b%3D2&open=a&open=b&flag&source=one%20two+three';

describe('Recipes migration', () => {
	test.each([
		['GET', '/will-it-fit', ''],
		['GET', '/will-it-fit.html', ''],
		['GET', '/will-it-fit/index.html', ''],
		['GET', '/will-it-fit/glm-5-2-fp8/index.html', 'models/glm-5-2-fp8'],
		['GET', '/will-it-fit/glm-5-2-fp8.html', 'models/glm-5-2-fp8'],
		['GET', '/private-inference', 'private-inference'],
		['HEAD', '/private-inference/?', 'private-inference?'],
		['GET', '/private-inference.html', 'private-inference'],
		['GET', '/private-inference/qwen3', 'private-inference/qwen3'],
		['GET', '/private-inference/qwen3-coder/', 'private-inference/qwen3-coder'],
		['GET', '/private-inference/deepseek-r1/index.html', 'private-inference/deepseek-r1'],
		['HEAD', `/private-inference/qwen3/${SETTINGS}`, `private-inference/qwen3${SETTINGS}`],
		['GET', '/recipes', 'private-inference'],
		['HEAD', `/recipes/${SETTINGS}`, `private-inference${SETTINGS}`],
		['GET', '/recipes/index.html', 'private-inference'],
		['GET', '/recipes/qwen3.html', 'private-inference/qwen3'],
		['GET', '/recipes/qwen3-coder?tab=manual', 'private-inference/qwen3-coder?tab=manual'],
		['GET', `/recipes/deepseek-r1/${SETTINGS}`, `private-inference/deepseek-r1${SETTINGS}`],
		['GET', '/tinygrad', 'training/tinygrad'],
		['GET', '/tinygrad.html', 'training/tinygrad'],
		['HEAD', '/tinygrad/index.html', 'training/tinygrad'],
		['GET', '/tinygrad/4-of-8/?tab=history', 'training/tinygrad/4-of-8?tab=history'],
		['HEAD', '/tinygrad/1', 'training/tinygrad/1'],
		[
			'GET',
			'/tinygrad/?open=validation&open=cost-values',
			'training/tinygrad?open=validation&open=cost-values',
		],
		['GET', '/will-it-fit/?', '?'],
		['HEAD', `/will-it-fit/${SETTINGS}`, SETTINGS],
		['GET', '/will-it-fit/glm-5-2-fp8', 'models/glm-5-2-fp8'],
		['GET', `/will-it-fit/glm-5-2-fp8/${SETTINGS}`, `models/glm-5-2-fp8${SETTINGS}`],
		['GET', '/will-it-fit?model=sglang-glm-5-2-fp8&tp=8', '?model=sglang-glm-5-2-fp8&tp=8'],
		['GET', '/will-it-fit?engine=sglang&tested=1', '?engine=sglang&tested=1'],
	])(
		'permanently redirects %s %s without replacing the browser fragment',
		async (method, path, target) => {
			const response = await worker.fetch(new Request(`${SITE}${path}`, { method }));
			expect(response.status).toBe(301);
			expect(response.headers.get('Location')).toBe(`${RECIPES}${target}`);
		}
	);

	test.each([
		'/assets/will-it-fit/experiments/model/river.py',
		'/assets/tinygrad/anvil2-a9129bd8.sh',
		'/tinygrad/other',
		'/recipe-launch/inferencex-dsr1-tp8.sh',
		'/recipe-history/sglang-glm-5-2-fp8.json',
		'/api/model-fit/cloud-init.yaml?model=Qwen%2FQwen3-8B',
		'/private-inference/qwen3.yaml',
		'/recipes/qwen3.yaml?sha256=abc',
		'/private-inference/qwen3.yaml/',
		'/recipes/qwen3/other',
		'/private-inference//example.org',
		'/recipes-extra',
		'/will-it-fit-extra',
		'/will-it-fit/guide/other',
		'/will-it-fit//example.org',
	])('leaves non-page requests alone: %s', (path) => {
		expect(legacyRecipesUrl(new URL(path, SITE))).toBeUndefined();
	});

	test.each([
		['#will-it-fit', ''],
		[`${SETTINGS}#will-it-fit`, SETTINGS],
		['#model=Qwen%2FQwen3-8B', '#model=Qwen%2FQwen3-8B'],
		['#serving-recipes', '#serving-recipes'],
		['#models', '#models'],
		['?open=import', '?open=import'],
		['?open=launch-commands', '?open=launch-commands'],
		['?closed=sizing', '?closed=sizing'],
		['?open=ai-prompt&open=recipe', '?open=ai-prompt&open=recipe'],
		['?open=other&open=memory-method', '?open=other&open=memory-method'],
		['?sequences=4&engine=sglang', '?sequences=4&engine=sglang'],
		[`${SETTINGS}#fit-cloud-init`, `${SETTINGS}#fit-cloud-init`],
	])('forwards the old homepage calculator link %s', (suffix, target) => {
		expect(homepageRecipesUrl(new URL(`/${suffix}`, SITE))).toBe(`${RECIPES}${target}`);
	});

	test.each([
		'',
		'#contact',
		'?utm_source=example#pricing',
		'?context=marketing',
		'?open=contact',
	])('%s stays on the homepage', (suffix) => {
		expect(homepageRecipesUrl(new URL(`/${suffix}`, SITE))).toBeUndefined();
	});
});
