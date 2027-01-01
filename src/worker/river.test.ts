/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { getRecipe } from '@/lib/agent-catalog.ts';
import { MODEL_PAGES } from '@/lib/fit-catalog.ts';
import { recipeMemory, weightFiles } from '@/lib/recipe-memory.ts';
import { withRecipeMemory } from '@/lib/recipe-snapshots.ts';
import { parseRecipeURL, RIVER_MODEL, RIVER_SOURCE } from '@/lib/serving-recipes.ts';
import { handleFitCloudInit } from '@/worker/fit-cloud-init.ts';
import { pinnedRevision } from '@/worker/recipe-commands.ts';

const runner = readFileSync(
	new URL('../../public/assets/will-it-fit/experiments/model/river.py', import.meta.url)
);
const sha = createHash('sha256').update(runner).digest('hex');
const revision = pinnedRevision(RIVER_MODEL);
const guide = MODEL_PAGES.find(({ checkpoint }) => checkpoint === RIVER_MODEL);
const recipe = guide?.recipes[0].recipe;
if (!recipe) {
	throw new Error('Missing River-1-Base completion guide');
}

describe('River-1-Base disk-backed inference', () => {
	test.each([RIVER_MODEL, RIVER_SOURCE])(
		'resolves %s to a manual completion, not a server',
		(input) => {
			expect(parseRecipeURL(input)).toMatchObject({
				id: RIVER_MODEL,
				template: true,
				engine: 'PyTorch',
			});
			expect(recipe).toMatchObject({
				gpus: 8,
				port: null,
				manualOnly: true,
				trustRemoteCode: true,
			});
			const model = withRecipeMemory(recipe);
			expect(model.memory?.weightBytes).toBeGreaterThan(8 * 192e9);
			expect(recipeMemory(model)).toBeUndefined();
			expect(weightFiles(model)).toBe(`${RIVER_SOURCE}/tree/${revision}`);
			expect(getRecipe(RIVER_MODEL, 'pytorch')).toMatchObject({
				gpus: 8,
				machines: 1,
				cloudInitUrl: null,
				automaticStart: false,
			});
		}
	);

	test('keeps the online download separate from offline execution of the verified runner', () => {
		const {
			commands: [download],
			checkCommand: complete,
		} = recipe;
		for (const command of [download, complete]) {
			expect(command).toContain(sha);
			expect(command.slice(0, command.indexOf('docker run'))).toContain('sha256sum --check');
			expect(spawnSync('bash', ['-n'], { input: command }).status).toBe(0);
		}
		expect(download).toContain(revision);
		expect(download).not.toContain('--device');
		expect(complete).toContain('--network none');
		expect(complete).toContain('--tmpfs /tmp:rw,exec,');
		expect(complete).toContain(':/weights:ro');
		expect(complete).not.toContain('HF_TOKEN');
		const boot = handleFitCloudInit(
			new Request('https://hotaisle.xyz'),
			new URLSearchParams({ recipe: RIVER_MODEL, node: '0' })
		);
		expect(boot.status).toBe(400);
	});
});
