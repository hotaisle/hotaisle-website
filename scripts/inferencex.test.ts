import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import published from '@/data/recipes/inferencex-results.json';
import { parseRecipeURL } from '@/lib/serving-recipes.ts';
import { handleFitCloudInit } from '@/worker/fit-cloud-init.ts';
import { INFERENCEX, inferenceXExample } from '@/worker/inferencex.ts';
import { pinnedRevision } from '@/worker/recipe-commands.ts';
import { inferenceXPlan } from './inferencex_plan.ts';
import { catalogRevisions, pendingSnapshot } from './recipe_history_catalog.ts';
import { indexHistory } from './recipe_history_store.ts';

const BENCHMARK_ONLY = /SIMULATE_ACC|synthetic_acceptance_length|agentx profile|benchmark_serving/u;
const DIGEST = /@sha256:[\da-f]{64}/u;
const RECIPES = Array.from(INFERENCEX.values());
const catalog = catalogRevisions().filter(({ recipeId }) => recipeId.startsWith('wif:inferencex-'));
const inputs = { catalog, results: [] };
const batch = pendingSnapshot(indexHistory([]), inputs);
const history = indexHistory([batch]);

function shellSyntax(command: string) {
	// Parse only. Never execute a server, cloud-init file, client or network call.
	const result = spawnSync('bash', ['-n'], { input: command, encoding: 'utf8' });
	expect(result.stderr).toBe('');
	expect(result.status).toBe(0);
}

describe('InferenceX MI300X port', () => {
	test.each(RECIPES)(
		'$id launches the reviewed image, never the throughput simulator',
		async (item) => {
			const { checkpoint, engine, gpus, id, image } = item;
			const recipe = inferenceXExample(item);
			const [command] = recipe.commands;
			expect(parseRecipeURL(recipe.source)).toMatchObject({ id, engine, template: true });
			expect(command).toContain(image);
			expect(command).toMatch(DIGEST);
			expect(command).toContain(`--revision ${pinnedRevision(checkpoint)}`);
			expect(command).toContain(`--tensor-parallel-size ${gpus}`);
			expect(command).toContain(`-p 127.0.0.1:${recipe.port}:${recipe.port}`);
			expect(command.includes('ROCR_VISIBLE_DEVICES=0,1,2,3')).toBe(gpus === 4);
			expect(command).not.toMatch(BENCHMARK_ONLY);
			if (engine === 'vLLM') {
				expect(command).toContain(`serve ${checkpoint}`);
				expect(command).toContain('-e VLLM_ENGINE_READY_TIMEOUT_S=5400');
				expect(command).toContain('"rejection_sample_method":"block"');
				expect(command).toContain(`'{"cpu_offload":${gpus === 4}}'`);
				expect(command.includes('--monokernel')).toBe(gpus === 8);
			} else if (gpus === 4) {
				const { concurrency } = item.points[0];
				expect(command).toContain(`--max-running-requests ${2 * concurrency}`);
				expect(command).toContain(`--cuda-graph-max-bs-decode ${2 * concurrency}`);
				expect(command.includes('--enable-hierarchical-cache')).toBe(concurrency >= 24);
				expect(command).toContain('--tool-call-parser glm47');
				expect(command.indexOf('snapshot_download(')).toBeLessThan(
					command.indexOf('os.environ.update(')
				);
			} else {
				expect(command).toContain('--attention-backend aiter');
				expect(command).not.toContain('--enable-metrics');
			}
			shellSyntax(command);
			await Promise.all(
				['', '&omp=1'].map(async (omp) => {
					const response = handleFitCloudInit(
						new Request('https://hotaisle.xyz'),
						new URLSearchParams(`recipe=${id}&node=0${omp}`)
					);
					if (omp && gpus === 8) {
						// Eight-GPU bare-metal hosts don't support the VM's omp installer.
						expect(response.status).toBe(400);
						return;
					}
					expect(response.status).toBe(200);
					const yaml = await response.text();
					expect(yaml).toContain(image);
					expect(yaml).not.toMatch(BENCHMARK_ONLY);
					if (omp) {
						expect(yaml).toContain(`http://127.0.0.1:${recipe.port}/v1`);
					}
				})
			);
		}
	);

	test('separates external measurements, normal launches and benchmark-only experiments', () => {
		const jobs = inferenceXPlan(history, catalog);
		expect(jobs.map(({ publishedReference }) => publishedReference)).toEqual(
			expect.arrayContaining(published.results)
		);
		expect(new Set(jobs.map(({ workloadId }) => workloadId)).size).toBe(29);
		expect(jobs).toHaveLength(published.results.length);
		expect(history.runs.size).toBe(0);
		expect(pendingSnapshot(history, inputs)).toMatchObject({
			revisions: [],
			workloads: [],
			runs: [],
		});
		for (const job of jobs) {
			const { evidence, concurrency } = job.publishedReference;
			const workload = history.workloads.get(job.workloadId);
			expect(workload?.parameters).toMatchObject({
				concurrency,
				unit: evidence.concurrencyUnit,
				dataset: evidence.dataset,
				freshServer: true,
			});
			expect(job.clientCommand).toContain(`CONC=${concurrency}\n`);
			expect(job.gpus).toBe(evidence.gpus);
			expect(job.host.count).toBe(8);
			const revision = history.revisions.get(job.revisionId);
			expect(revision?.engine.image).toBe(evidence.image);
			expect(revision?.model.checkpoint).toBe(evidence.model);
			const { serverCommand } = job;
			if (!serverCommand) {
				throw new Error(`Missing launch ${job.recipeId}`);
			}
			shellSyntax(serverCommand);
			shellSyntax(job.clientCommand);
			if (evidence.syntheticAcceptanceLength) {
				expect(revision?.kind).toBe('experiment');
				expect(history.current.get(job.recipeId)?.id).not.toBe(job.revisionId);
				expect(serverCommand).toContain(String(evidence.syntheticAcceptanceLength));
				expect(serverCommand).not.toContain('--tool-call-parser');
				expect(serverCommand).not.toContain('--reasoning-parser');
				expect(serverCommand).not.toContain('--enable-auto-tool-choice');
				expect(job.clientCommand).toContain(`--public-dataset ${evidence.dataset}`);
			} else {
				expect(revision?.kind).toBe('catalog');
				expect(job.clientCommand).toContain(
					'--random-input-len 8192 --random-output-len 1024'
				);
				expect(job.clientCommand).toContain('--random-range-ratio 0.8');
			}
		}
	});

	test('refuses to plan against stale model pins or missing work definitions', () => {
		const [first, ...others] = catalog;
		const changed = { ...first, model: { ...first.model, revision: 'other' } };
		expect(() => inferenceXPlan(history, [changed, ...others])).toThrow('outdated snapshot');
		expect(() => inferenceXPlan({ ...history, workloads: new Map() }, catalog)).toThrow(
			'Missing workload'
		);
	});
});
