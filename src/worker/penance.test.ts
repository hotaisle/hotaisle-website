/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'bun';
import { getRecipe } from '@/lib/agent-catalog.ts';
import { fitSelectionId, MODEL_PAGES } from '@/lib/fit-catalog.ts';
import {
	PENANCE_ALIAS,
	PENANCE_BASE,
	PENANCE_LAUNCHER,
	PENANCE_MODEL,
	PENANCE_SHA256,
} from '@/lib/penance.ts';
import { withRecipeMemory } from '@/lib/recipe-snapshots.ts';
import { parseRecipeURL } from '@/lib/serving-recipes.ts';
import { loadFitModel } from '@/worker/hugging-face.ts';
import { penanceSetup } from '@/worker/penance.ts';
import { pinnedRevision } from '@/worker/recipe-commands.ts';
import { latestRecipeTest } from '@/worker/recipe-tests.ts';

const SOURCE = `https://huggingface.co/${PENANCE_MODEL}`;
const ADAPTER = pinnedRevision(PENANCE_MODEL);
const BASE = pinnedRevision(PENANCE_BASE);
const LAUNCHER = readFileSync(new URL(`../../public${PENANCE_LAUNCHER}`, import.meta.url), 'utf8');
const VERSION = '0.36.0+rocm101';
const IMAGE =
	'vllm/vllm-openai-rocm@sha256:84d624a56f77ef63dbe36063550838b510e7e7f088a00643669f1b4b56a044f1';
const WEIGHTS = { revision: ADAPTER, weightBytes: 510_391_765_080 };

// Stop at exec and compare the actual shell arguments with the verified launcher's allowlist.
const VERIFY = `import http.client, io, json, os, runpy, sys, tempfile
from pathlib import Path
setup, argv, asset, fault = json.load(sys.stdin)
class Download:
    def __init__(self, host, timeout):
        assert host == 'hotaisle.xyz' and 0 < timeout <= 30
    def request(self, method, path):
        assert method == 'GET' and path == '${PENANCE_LAUNCHER}'
    def getresponse(self):
        body = asset.encode()
        if fault == 'truncated': body = body[:-1]
        if fault == 'corrupt': body = b'!' + body[1:]
        if fault == 'oversized': body += b'x' * 65536
        response = io.BytesIO(body)
        response.status = 302 if fault == 'redirect' else 200
        return response
    def close(self): pass
def verify(program, args):
    assert not fault and program == sys.executable and args[:3] == [program, '-I', '-B']
    path = Path(args[3])
    assert path.parent == Path(folder) and path.read_text() == asset
    launch = runpy.run_path(str(path))
    assert launch['ARGS'] == args[4:] == argv
    assert launch['IMAGE'] == '${IMAGE}' and launch['VERSION'] == '${VERSION}'
    adapter, base = launch['INPUTS']
    assert adapter[:2] == ('${PENANCE_MODEL}', '${ADAPTER}') and base[:2] == ('${PENANCE_BASE}', '${BASE}')
    assert set(adapter[2]) == {'adapter_config.json', 'adapter_model.safetensors'}
    weights = [size for source in (base, adapter) for name, (size, _) in source[2].items() if name.endswith('.safetensors')]
    assert len(weights) == 49 and sum(weights) == ${WEIGHTS.weightBytes}
    assert len(set(launch['TARGETS'])) == 75
    print('verified')
http.client.HTTPSConnection = Download
os.execv = verify
sys.argv = ['-c', *argv]
with tempfile.TemporaryDirectory() as folder:
    tempfile.tempdir = folder
    exec(setup, {})`;

function shellArgs(command: string) {
	const shell = spawnSync(['bash', '-c', `set -- ${command}\nprintf '%s\\0' "$@"`]);
	expect(shell.exitCode).toBe(0);
	return shell.stdout.toString().split('\0').slice(0, -1);
}

describe('Penance on Blackfrost', () => {
	const guide = MODEL_PAGES.find(({ checkpoint }) => checkpoint === PENANCE_MODEL);
	if (!guide) {
		throw new Error('Missing Penance guide');
	}
	const [{ recipe, selection }] = guide.recipes;
	const [command] = recipe.commands;

	test.each([SOURCE, PENANCE_MODEL.toLowerCase()])(
		'keeps %s paired in guide and direct lookup',
		async (input) => {
			expect(parseRecipeURL(input)).toMatchObject({ id: PENANCE_MODEL, template: true });
			expect(selection).toBe(SOURCE);
			expect(fitSelectionId(selection)).toBe(
				'vllm-deepseek-v4-1-flash-1214-derisked-penance'
			);
			const weights = await loadFitModel(input, () => {
				throw new Error('Unexpected Hub lookup');
			});
			expect(weights).toEqual({ id: PENANCE_MODEL, ...WEIGHTS });
			expect(withRecipeMemory(recipe).memory).toEqual(WEIGHTS);
		}
	);

	test('uses the adapter alias for chat and exposes both pinned sources to clients', () => {
		expect(getRecipe(PENANCE_MODEL, 'vllm')).toMatchObject({
			checkpoint: PENANCE_MODEL,
			revision: ADAPTER,
			gpus: 4,
			baseModel: { checkpoint: PENANCE_BASE, revision: BASE },
			servedModelName: PENANCE_ALIAS,
			sourceUrl: SOURCE,
			launchVersion: VERSION,
		});
		const args = shellArgs(recipe.checkCommand);
		expect(args).toContain('http://127.0.0.1:8000/v1/chat/completions');
		expect(JSON.parse(args[args.indexOf('--json') + 1]).model).toBe(PENANCE_ALIAS);
		expect(() => penanceSetup('main', BASE)).toThrow('Unreviewed');
		expect(() => penanceSetup(ADAPTER, 'main')).toThrow('Unreviewed');
	});

	test.each(['', 'truncated', 'corrupt', 'oversized', 'redirect'])(
		'checks the launcher before exec (fault: %s)',
		(fault) => {
			const args = shellArgs(command);
			const start = args.indexOf('-c');
			expect(args.slice(start - 4, start)).toEqual([IMAGE, '-I', '-B', '-S']);
			expect(args).toContain('--security-opt=no-new-privileges');
			expect(args).toContain('VLLM_LORA_ENABLE_DUAL_STREAM=0');
			expect(args[args.indexOf('--lora-split-k-reduction') + 1]).toBe('kernel');
			expect(args).not.toContain('--trust-remote-code');
			const input = JSON.stringify([args[start + 1], args.slice(start + 2), LAUNCHER, fault]);
			const result = spawnSync(['python3', '-I', '-B', '-S', '-c', VERIFY], {
				stdin: new TextEncoder().encode(input),
			});
			if (fault) {
				expect(result.stderr.toString()).toContain('Penance launcher verification failed');
				expect(result.stdout.toString()).toBe('');
				expect(result.exitCode).toBe(1);
			} else {
				expect(result.stderr.toString()).toBe('');
				expect(result.stdout.toString().trim()).toBe('verified');
				expect(result.exitCode).toBe(0);
			}
		}
	);

	test('cannot inherit a badge from a different adapter, base, patch or workload', () => {
		const run = {
			checkpoint: PENANCE_MODEL,
			source: SOURCE,
			engine: 'vLLM',
			gpu: 'MI300X',
			gpus: 4,
			revision: ADAPTER,
			precision: 'FP8 + BF16 LoRA',
			testedVersion: VERSION,
			testedAt: '2026-12-01T00:00:00Z',
			workload: 'random-512-in-128-out-v1',
			command,
		};
		expect(latestRecipeTest([run], recipe, ADAPTER)).toBe(run);
		for (const change of [
			{ checkpoint: PENANCE_BASE },
			{ revision: BASE },
			{ gpu: 'MI355X' },
			{ gpus: 8 },
			{ testedVersion: '0.36.0' },
			{ precision: 'FP8' },
			{ workload: 'chat' },
			{ supplemental: true },
			{ command: undefined },
			{
				command: command.replace(
					'--lora-split-k-reduction kernel',
					'--lora-split-k-reduction atomic'
				),
			},
			...[IMAGE, BASE, ADAPTER, PENANCE_SHA256, PENANCE_ALIAS].map((pin) => ({
				command: command.replace(pin, 'different'),
			})),
		]) {
			expect(latestRecipeTest([{ ...run, ...change }], recipe, ADAPTER)).toBeUndefined();
		}
	});
});
