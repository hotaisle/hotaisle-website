/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync, YAML } from 'bun';
import { demoCloudInit } from '@/lib/demo-cloud-init.ts';
import type { DemoRecipe } from '@/lib/inference-recipes.ts';
import { RECIPES } from '@/lib/inference-recipes.ts';

const HARNESS = `
function command() {
  if [[ "$1" == -v && ( "$2" == docker || "$2" == podman ) ]]; then
    [[ "$2" == "$AVAILABLE_RUNTIME" || "$AVAILABLE_RUNTIME" == both ]] || return 1
    echo "$2"
    return 0
  fi
  builtin command "$@"
}
function test() {
  if [[ "$1 $2" == '-c /dev/kfd' || "$1 $2" == '-d /dev/dri' ]]; then return 0; fi
  builtin test "$@"
}
function timeout() { shift; "$@"; }
function container_runtime() {
  local engine="$1"
  shift
  [[ "$engine" == "$READY_RUNTIME" ]] || return 1
  case "$1" in
    info) return 0 ;;
    pull)
      printf '%s\\0' CALL "$engine" "$@"
      return "$PULL_STATUS"
      ;;
    run)
      printf '%s\\0' CALL "$engine" "$@"
      if [[ "$*" == *'--entrypoint hf'* ]]; then return "$DOWNLOAD_STATUS"; fi
      ;;
    *) return 1 ;;
  esac
}
function docker() { container_runtime docker "$@"; }
function podman() { container_runtime podman "$@"; }
`;
const START_CASES = RECIPES.flatMap((recipe) =>
	[
		{ available: 'docker', ready: 'docker' },
		{ available: 'podman', ready: 'podman' },
		{ available: 'both', ready: 'podman' },
	].map((runtime) => ({ recipe, ...runtime }))
);

// Only fixture directories are written. Runtime functions record calls without
// launching containers, downloading files or touching the host's GPU devices.
function start(recipe: DemoRecipe, available: string, ready: string, pull = 0, download = 0) {
	const scratch = mkdtempSync(join(tmpdir(), 'hotaisle-demo-start-'));
	try {
		const config = YAML.parse(demoCloudInit(recipe)) as {
			write_files: { content: string }[];
		};
		const script = config.write_files[1].content
			.replaceAll('/run/hotaisle-demo-runtime', join(scratch, 'runtime'))
			.replaceAll('/var/lib/hotaisle-demo', join(scratch, 'model'));
		const result = spawnSync(['bash', '-c', [HARNESS, script].join('\n')], {
			env: {
				PATH: '/usr/bin:/bin',
				AVAILABLE_RUNTIME: available,
				READY_RUNTIME: ready,
				PULL_STATUS: String(pull),
				DOWNLOAD_STATUS: String(download),
			},
			timeout: 2000,
		});
		const calls = result.stdout
			.toString()
			.split('CALL\0')
			.slice(1)
			.map((call) => call.split('\0').slice(0, -1));
		return {
			...result,
			calls,
			runtime: readFileSync(join(scratch, 'runtime'), 'utf8').trim(),
		};
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
}

describe('Private demo startup execution', () => {
	test.each(START_CASES)(
		'downloads $recipe.slug before starting isolated inference with $ready',
		({ recipe, available, ready }) => {
			const result = start(recipe, available, ready);
			expect(result.exitCode).toBe(0);
			expect(result.runtime).toBe(ready);
			expect(result.calls.map((call) => call[1])).toEqual(['pull', 'run', 'run']);
			const [, download, serve] = result.calls;
			expect(download[download.indexOf('--entrypoint') + 1]).toBe('hf');
			expect(download).toContain(recipe.model);
			expect(download[download.indexOf('--revision') + 1]).toBe(recipe.revision);
			expect(serve[serve.indexOf('--entrypoint') + 1]).toBe('vllm');
			expect(serve[serve.indexOf('--network') + 1]).toBe('none');
			expect(serve).toContain('127.0.0.1');
			expect(serve.some((arg) => arg.endsWith(':/model:ro'))).toBe(true);
			expect(serve).not.toContain('-p');
		}
	);

	test.each([
		{ pull: 42, download: 0, count: 1, exit: 42 },
		{ pull: 0, download: 43, count: 2, exit: 43 },
	])(
		'stops after a failed prerequisite (pull $pull, download $download)',
		({ pull, download, count, exit }) => {
			const result = start(RECIPES[0], 'docker', 'docker', pull, download);
			expect(result.exitCode).toBe(exit);
			expect(result.calls).toHaveLength(count);
			expect(result.calls.flat()).not.toContain('--network');
		}
	);
});
