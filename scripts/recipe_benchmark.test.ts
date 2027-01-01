import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';

describe('recipe benchmark (offline)', () => {
	test.each(['Streaming', 'Scheduler', 'Throughput'])('%s', (suite) => {
		const result = spawnSync('python3', ['-B', 'test_recipe_benchmark.py', suite], {
			cwd: import.meta.dirname,
			encoding: 'utf8',
		});
		expect(result.status, result.error?.message ?? result.stderr).toBe(0);
	});
});
