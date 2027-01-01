import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { getRecipe, searchModels } from '@/lib/agent-catalog.ts';
import { launchWarning } from '@/lib/serving-recipes.ts';
import {
	calculatorChoices,
	coverage,
	experimentalRecipes,
	historicalRecipes,
	histories,
} from './recipe_history_site.ts';
import { validationResult } from './recipe_validation.ts';

const BASH_DATA = /(?:\/Users\/|\/mnt\/|\/home\/|HF_TOKEN=[^\s"']|ssh-ed25519|Bearer )/u;
const current = new Map(
	histories.map(({ selection, events }) => [
		selection,
		events.filter((event) => event.status === 'current'),
	])
);

describe('reviewed recipe publication', () => {
	test.each(Array.from(experimentalRecipes))(
		'%s matches the measured launch, not an upstream default',
		(id, { recipe, run, script }) => {
			const events = current.get(id);
			expect(events).toHaveLength(1);
			expect(events?.[0]).toMatchObject({
				measuredAt: run.testedAt,
				checkpoint: recipe.checkpoint,
				gpu: `${recipe.gpus} × MI300X`,
			});
			expect(launchWarning(recipe)).toBe('');
			const [command] = recipe.commands;
			expect(command).toContain(createHash('sha256').update(script).digest('hex'));
			expect(script).not.toMatch(BASH_DATA);
			const choice = calculatorChoices.find((item) => item.id === id);
			expect(choice?.blocked).toBeUndefined();
			expect(choice?.live).toBeUndefined();
			expect(choice?.testedAt).toBe(run.testedAt);
			if (run.metrics.length) {
				expect(recipe.benchmark?.outputTokensPerSecond).toEqual(
					Object.fromEntries(run.metrics.map((point) => [point.concurrency, point.value]))
				);
			} else {
				expect(recipe.benchmark).toBeUndefined();
				expect(choice?.validation?.at).toBe(run.testedAt);
				expect(
					choice?.validation?.facts.some(([name]) => name === 'Request time')
				).toBeTrue();
			}
		}
	);

	test.each([
		['vllm-meta-llama-llama-3.1-8b-default', 1, 'Completion'],
		['vllm-meta-llama-llama-3.1-8b-instruct-default', 1, 'Chat'],
		['vllm-meta-llama-llama-4-scout-17b-16e-instruct-default', 2, 'Chat'],
	] as const)('keeps access instructions and the validated endpoint for %s', (id, gpus, task) => {
		const recipe = experimentalRecipes.get(id)?.recipe;
		expect(recipe?.note).toContain('HF_TOKEN');
		expect(recipe?.note?.includes('/v1/completions')).toBe(task === 'Completion');
		expect(recipe?.gpus).toBe(gpus);
		const measured = current.get(id)?.[0];
		expect(measured?.validation?.task).toBe(task);
		expect(measured?.streaming?.points.map(({ concurrency }) => concurrency)).toEqual([
			1, 16, 64,
		]);
		expect(measured?.energy).toBeDefined();
	});

	test.each(['sglang-ling-3-1-flash', 'sglang-minimax-m3-mxfp8'])(
		'%s quotes the measured allocation to agents instead of the upstream eight-GPU setup',
		(id) => {
			const launch = experimentalRecipes.get(id);
			if (!launch) {
				throw new Error(`Missing guide for ${id}`);
			}
			const { recipe } = launch;
			const guide = {
				engine: 'sglang',
				variant: 'Experimental',
				calculatorUrl: `https://hotaisle.xyz/will-it-fit?model=${id}`,
				manualOnly: true,
				tested: true,
				testedVersion: recipe.testedVersion,
				launchVersion: recipe.launchVersion,
			};
			const result = getRecipe(recipe.checkpoint, 'sglang');
			expect(result).toMatchObject({
				...guide,
				gpus: recipe.gpus,
				trustRemoteCode: recipe.trustRemoteCode,
				automaticStart: false,
				cloudInitUrl: null,
				sourceUrl: `https://hotaisle.xyz${recipe.launcher}`,
				warnings: expect.arrayContaining([recipe.note]),
			});
			const { models } = searchModels(`tested ${recipe.checkpoint} experimental`, 0);
			expect(
				models.find(({ checkpoint }) => checkpoint === recipe.checkpoint)?.recipes
			).toContainEqual(expect.objectContaining(guide));
		}
	);

	test.each(Array.from(historicalRecipes))(
		'%s keeps its earlier tested build reproducible without endorsing the current build',
		(id, { recipe, run, script }) => {
			const choice = calculatorChoices.find((item) => item.id === id);
			const { testedLauncher, retest } = choice?.benchmarks ?? {};
			expect(testedLauncher?.path).toBe(`/recipe-launch/${id}.sh`);
			expect(testedLauncher?.command).toContain(
				createHash('sha256').update(script).digest('hex')
			);
			expect(script).not.toMatch(BASH_DATA);
			expect(retest?.at).toBe(run.testedAt);
			expect(choice?.testedVersion).toBe(recipe.launchVersion);
			const events = current.get(id);
			expect(events).toHaveLength(1);
			expect(events?.[0].build).not.toBe(recipe.launchVersion);
			expect(events?.[0].measuredAt).toBeUndefined();
			expect(events?.[0].throughput).toBeUndefined();
		}
	);

	test('counts a model with multiple experiments once per selectable recipe, excluding estimates', () => {
		const ids = new Set(
			calculatorChoices
				.filter((item) => item.value !== item.checkpoint)
				.map((item) => item.id)
		);
		expect(Object.values(coverage).reduce((sum, count) => sum + count, 0)).toBe(ids.size);
		expect(coverage.experimental).toBe(experimentalRecipes.size);
	});
});

describe('public validation results', () => {
	test('keeps response time, startup, audio and video distinct and withholds private evidence', () => {
		const result = validationResult(
			{
				readySeconds: 162.2,
				probe: {
					validated: true,
					task: 'video',
					elapsedSeconds: 12.7,
					decoded_frames: 107,
					audio_seconds: 4.48,
					channels: 2,
					sampleRate: 32_000,
					streams: [
						{ codec_type: 'video', width: 1024, height: 576, codec_name: 'private' },
					],
					endpoint: '/private',
					prompts: ['private'],
					controls: { seed: 44, secret: 'private' },
				},
			},
			{ video: 'Video' }
		);
		expect(result?.facts).toContainEqual(['Request time', '12.7 s']);
		expect(result?.facts).toContainEqual(['Server startup', '162.2 s']);
		expect(result?.facts).toContainEqual(['Resolution', '1024 × 576']);
		expect(result?.facts).toContainEqual(['Output audio', '4.48 s']);
		expect(result?.facts).toContainEqual(['Frames', '107']);
		expect(result?.settings).toContainEqual(['Seed', '44']);
		expect(JSON.stringify(result)).not.toContain('private');
	});

	test('does not call an unchecked response a successful validation', () => {
		expect(
			validationResult(
				{ probe: { task: 'chat', validated: false, elapsedSeconds: 1 } },
				{ chat: 'Chat' }
			)
		).toBeUndefined();
	});
});
