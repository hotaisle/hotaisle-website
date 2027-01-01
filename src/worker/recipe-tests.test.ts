/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import runs from '@/data/recipes/test-runs.json';
import { MODEL_PAGES } from '@/lib/fit-catalog.ts';
import { latestRecipeTest } from '@/worker/recipe-tests.ts';

const original = {
	checkpoint: 'openai/gpt-oss-20b',
	engine: 'vLLM',
	gpu: 'MI300X',
	gpus: 1,
	revision: 'weights-1',
	source: 'https://recipes.vllm.ai/openai/gpt-oss-20b?hardware=mi300x',
	testedAt: '2026-12-31T23:59:59Z',
	testedVersion: '0.35.0',
	benchmark: { bareMetal: false, outputTokensPerSecond: { 1: 100, 4: 200 } },
} as const;
const retest = {
	...original,
	testedAt: '2027-01-01T00:00:00Z',
	testedVersion: '0.36.0',
	benchmark: { bareMetal: false, outputTokensPerSecond: { 1: 105, 4: 205 } },
};

describe('MI300X test history', () => {
	test.each([
		[original, retest],
		[retest, original],
	])('selects the latest matching build and rates in either import order', (first, second) => {
		const history = [
			first,
			second,
			{ ...retest, testedAt: '2027-01-02T00:00:00Z', supplemental: true },
		];
		expect(latestRecipeTest(history, original, original.revision)).toBe(retest);
	});

	test.each([
		{ gpu: 'MI355X' },
		{ gpus: 2 },
		{ revision: 'weights-2' },
		{ checkpoint: 'openai/gpt-oss-120b' },
		{ engine: 'SGLang' },
	])('keeps a later test of %j separate', (change) => {
		const history = [original, { ...retest, ...change }];
		expect(latestRecipeTest(history, original, original.revision)).toBe(original);
	});

	test('limits llama.cpp results to the measured launch and workload', () => {
		const recipe = MODEL_PAGES.find(({ slug }) => slug === 'step-3-5-flash-int4')?.recipes[0]
			.recipe;
		if (!recipe) {
			throw new Error('Missing Step 3.5 Flash INT4');
		}
		const run = runs.find(({ source }) => source === recipe.source);
		if (!run) {
			throw new Error('Missing Step 3.5 Flash measurement');
		}
		expect(latestRecipeTest([run], recipe, run.revision)).toBe(run);
		for (const patch of [
			{ launchVersion: 'other-build' },
			{ precision: 'Q4_K_M' },
			{ commands: [recipe.commands[0].replace('--parallel 64', '--parallel 1')] },
			{ gpus: 4 },
		]) {
			expect(latestRecipeTest([run], { ...recipe, ...patch }, run.revision)).toBeUndefined();
		}
		expect(
			latestRecipeTest([{ ...run, workload: 'chat' }], recipe, run.revision)
		).toBeUndefined();
	});

	test('a chat-validated InferenceX server does not certify a modified launch or replay rate', () => {
		const recipe = MODEL_PAGES.flatMap((page) => page.recipes).find(
			({ recipe: candidate }) => candidate.replay?.task === 'fixed-seq-len'
		)?.recipe;
		const run = runs.find(({ source }) => source === recipe?.source);
		if (!(recipe && run)) {
			throw new Error('Missing InferenceX server test');
		}
		expect(recipe.testedAt).toBe(run.testedAt);
		expect(recipe.benchmark).toBeUndefined();
		for (const change of [{ commands: ['different command'] }, { precision: 'FP32' }]) {
			expect(latestRecipeTest([run], { ...recipe, ...change }, run.revision)).toBeUndefined();
		}
	});

	test('stores unambiguous UTC instants in sortable second precision', () => {
		for (const run of runs) {
			expect(new Date(run.testedAt).toISOString()).toBe(run.testedAt.replace('Z', '.000Z'));
		}
	});

	test('publishes the measured build and rates together for each reviewed configuration', () => {
		const recipes = MODEL_PAGES.flatMap((page) => page.recipes.map(({ recipe }) => recipe));
		for (const [source, history] of Map.groupBy(runs, (run) => run.source)) {
			const recipe = recipes.find((entry) => entry.source === source);
			const [latest] = history
				.filter((run) => !run.supplemental)
				.sort((a, b) => Date.parse(b.testedAt) - Date.parse(a.testedAt));
			expect(recipe?.testedAt, source).toBe(latest.testedAt);
			expect(recipe?.testedVersion, source).toBe(latest.testedVersion);
			expect(recipe?.benchmark, source).toEqual(
				latest.benchmark && { ...latest.benchmark, workload: latest.workload }
			);
		}
	});
});
