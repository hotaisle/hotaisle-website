import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { experimentalRecipes } from './recipe_history_site.ts';

const safe = resolve(import.meta.dirname, '../public/assets/will-it-fit/experiments/safe');
const audit = `
import json, sys
from pathlib import Path
from monitor import audit
pins = json.loads(Path('dispatch.json').read_text())
startup = [*pins['required'], pins['kv'], 'Loading safetensors checkpoint shards: 100% Completed | 141/141',
           'OpenAI server is ready to accept requests']
# The reviewed 32- and 64-token launches share a kernel; 128 uses a different one.
line = next(line for line in startup if '304, 32, 6144' in line)
dispatch = line.replace('304, 32, 6144', f'304, {sys.argv[1]}, 6144')
if sys.argv[2] == 'plain':
    dispatch = dispatch.replace('xbf16 ', '')
for log in audit([*startup, dispatch], pins):
    print(log)
`;

describe('reviewed MI300X launcher safeguards', () => {
	test('never executes a modified download even when used in a shell conditional', () => {
		const launch = experimentalRecipes.get('vllm-zai-org-glm-5.3-default');
		if (!launch) {
			throw new Error('Missing GLM-5.3 launcher');
		}
		const shell = `
		curl() { printf 'echo unverified\\n' > "$launcher"; }
		${launch.recipe.commands[0]} || echo rejected`;
		const result = spawnSync('bash', ['-c', shell], { encoding: 'utf8' });
		expect(result.status, result.stderr).toBe(0);
		expect(result.stdout.trim()).toBe('rejected');
	});

	test.each([
		[64, 'xbf16'],
		[64, 'plain'],
		[128, 'xbf16'],
		[65, 'xbf16'],
	] as const)('checks the kernel for a %d-token %s dispatch after startup', (count, mode) => {
		const result = spawnSync('python3', ['-B', '-c', audit, String(count), mode], {
			cwd: safe,
			encoding: 'utf8',
		});
		if (count === 64 && mode === 'xbf16') {
			expect(result.status, result.stderr).toBe(0);
			expect(result.stdout).toContain('304, 64, 6144');
		} else {
			expect(result.status).toBe(1);
			expect(result.stderr).toContain('Unexpected GLM-5.3 MoE routing or kernel');
		}
	});
});
