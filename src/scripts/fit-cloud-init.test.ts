/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync, YAML } from 'bun';
import cookbook from '@/data/recipes/sglang.json';
import vllm from '@/data/recipes/vllm.json';
import { CLOUD_INIT_PATH, modelCloudInitPath, recipeCloudInitPath } from '@/lib/fit-cloud-init.ts';
import { FIT_MODELS } from '@/lib/fit-models.ts';
import { DEFAULT_FIT_SETTINGS } from '@/lib/model-fit.ts';
import { DEEPSEEK_MODEL, HY41_MODEL, QWEN3_MODEL } from '@/lib/serving-recipes.ts';
import { handleFitCloudInit } from '@/worker/fit-cloud-init.ts';

interface BootConfig {
	runcmd?: string[][];
	write_files: { path: string; content: string }[];
}

// Execute the generated Bash. Runtime functions only record argv. They cannot
// start a container, access a GPU or use the network.
const HARNESS = `
function command() {
  if [[ "$1" == -v && ( "$2" == docker || "$2" == podman ) ]]; then
    if [[ "$2" == "$AVAILABLE_RUNTIME" || "$AVAILABLE_RUNTIME" == both ]]; then
      echo "$2"
      return 0
    fi
    return 1
  fi
  builtin command "$@"
}
function timeout() { shift; "$@"; }
function container_runtime() {
  local engine="$1"
  shift
  [[ "$engine" == "$READY_RUNTIME" ]] || return 1
  case "$1" in
    info) return 0 ;;
    run)
      for arg in "$@"; do
        case "$arg" in
          type=bind,src=*)
            local file="\${arg#type=bind,src=}"
            file="\${file%,dst=*}"
            [[ $(cat "$file") == hf_fixture_read_only ]] || return 1
            ;;
        esac
      done
      printf '%s\\0' "$engine" "$@"
      ;;
    *) return 1 ;;
  esac
}
function docker() { container_runtime docker "$@"; }
function podman() { container_runtime podman "$@"; }
function rocm-smi() { printf 'GPU[%s] SPX\\n' 0 1 2 3 4 5 6 7; }
function ip() { return 0; }
function mktemp() { builtin command mktemp "$EXECUTION_SCRATCH/token.XXXXXXXX"; }
function python3() {
  if [[ "$1" == -c ]]; then return 0; fi
  printf '%s\\0' python3 "$@"
}
`;

async function boot(path: string): Promise<BootConfig> {
	const url = new URL(path, 'https://hotaisle.xyz');
	expect(url.pathname).toBe(CLOUD_INIT_PATH);
	const response = handleFitCloudInit(new Request(url), url.searchParams);
	expect(response.status).toBe(200);
	return YAML.parse(await response.text()) as BootConfig;
}

function execute(script: string, available: string, ready = available, input = '') {
	const scratch = mkdtempSync(join(tmpdir(), 'hotaisle-boot-'));
	try {
		const result = spawnSync(['bash', '-c', [HARNESS, script].join('\n')], {
			stdin: new TextEncoder().encode(input),
			env: {
				PATH: '/usr/bin:/bin',
				AVAILABLE_RUNTIME: available,
				READY_RUNTIME: ready,
				EXECUTION_SCRATCH: scratch,
			},
			timeout: 2000,
		});
		return { ...result, remainingFiles: readdirSync(scratch) };
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
}

const UNSAFE_OPTION = /^--(?:privileged|cap-add|security-opt|network|shm-size)(?:=|$)/u;
const MODEL_CASES = FIT_MODELS.flatMap((model) =>
	(['vllm', 'sglang'] as const).flatMap((engine) =>
		(['bf16', 'fp8'] as const).flatMap((precision) =>
			(['docker', 'podman'] as const).map((runtime) => ({
				model,
				engine,
				precision,
				runtime,
			}))
		)
	)
);
const RECIPE_CASES = [
	...Object.keys(vllm.recipes),
	...Object.keys(cookbook.recipes),
	DEEPSEEK_MODEL,
].flatMap((id) =>
	(id === 'Qwen/Qwen3.8' ? [0, 1] : [0]).flatMap((node) =>
		['docker', 'podman'].map((runtime) => ({ id, node, runtime }))
	)
);

const VLLM_IMAGE =
	'vllm/vllm-openai-rocm@sha256:fa6a0f2be0cde031fd4969c6df9538cc35804bcb0de27a9e4c4587aff61a566d';
const TEMPLATES: Record<string, { automatic: boolean; env: string[]; command: unknown[] }> = {
	[HY41_MODEL]: {
		automatic: true,
		env: ['VLLM_NO_USAGE_STATS=1', 'VLLM_ROCM_USE_AITER=1'],
		command: [
			'python3',
			VLLM_IMAGE,
			'-c',
			expect.stringContaining('vllm-needed.parts'),
			'vllm',
			'serve',
			HY41_MODEL,
			'--revision',
			'e08355106a4203e212bc512c809912a28d2509ff',
			'--tensor-parallel-size',
			'2',
			'--dtype',
			'bfloat16',
			'--max-model-len',
			'8192',
			'--max-num-seqs',
			'4',
			'--max-num-batched-tokens',
			'8192',
			'--limit-mm-per-prompt.image',
			'1',
			'--limit-mm-per-prompt.video',
			'0',
			'--host',
			'0.0.0.0',
		],
	},
	[QWEN3_MODEL]: {
		automatic: true,
		env: ['VLLM_NO_USAGE_STATS=1', 'VLLM_ROCM_USE_AITER=1'],
		command: [
			'vllm',
			VLLM_IMAGE,
			'serve',
			QWEN3_MODEL,
			'--revision',
			'ad44e777bcd18fa416d9da3bd8f70d33ebb85d39',
			'--dtype',
			'bfloat16',
			'--host',
			'0.0.0.0',
		],
	},
	[DEEPSEEK_MODEL]: {
		automatic: false,
		env: ['SGLANG_USE_AITER=1', 'SGLANG_AITER_MLA_PERSIST=1'],
		command: [
			'python3',
			'rocm/sgl-dev@sha256:cf9817246e7eef2aadd929c633d6efb9830a68d8d1893623ac0bc77bf1f45a8c',
			'-c',
			expect.stringContaining('/.hotaisle-sglang'),
			'python3',
			'-m',
			'sglang.launch_server',
			'--model-path',
			DEEPSEEK_MODEL,
			'--revision',
			'4236a6af538feda4548eca9ab308586007567f52',
			'--tp',
			'8',
			'--mem-fraction-static',
			'0.8',
			'--disable-radix-cache',
			'--cuda-graph-max-bs-decode',
			'128',
			'--kv-cache-dtype',
			'fp8_e4m3',
			'--attention-backend',
			'aiter',
			'--chunked-prefill-size',
			'131072',
			'--max-prefill-tokens',
			'131072',
			'--trust-remote-code',
			'--host',
			'0.0.0.0',
			'--port',
			'8000',
		],
	},
};

function expectTemplate(config: BootConfig, args: string[], template: (typeof TEMPLATES)[string]) {
	if (template.automatic) {
		expect(config.runcmd).toContainEqual([
			'systemctl',
			'enable',
			'--now',
			'hotaisle-fit.service',
		]);
	} else {
		expect(config.runcmd).toBeUndefined();
		expect(config.write_files.some((file) => file.path.endsWith('.service'))).toBe(false);
	}
	expect(args[args.indexOf('--ipc') + 1]).toBe('host');
	expect(args[args.indexOf('--ulimit') + 1]).toBe('memlock=-1:-1');
	expect(args[args.indexOf('-p') + 1]).toBe('127.0.0.1:8000:8000');
	expect(args.filter((arg) => UNSAFE_OPTION.test(arg))).toEqual([]);
	expect(args.filter((_, i) => args[i - 1] === '-v')).toEqual(['hotaisle-models:/models']);
	expect(args.filter((_, i) => args[i - 1] === '-e')).toEqual([
		'HF_HOME=/models',
		...template.env,
	]);
	// The expected bootstrap argument is an asymmetric substring matcher.
	expect<unknown[]>(args.slice(args.indexOf('--entrypoint') + 1, -1)).toEqual(template.command);
}

describe('Generated inference startup execution', () => {
	test.each(MODEL_CASES)(
		'executes $model.id with $engine $precision using $runtime',
		async ({ model, engine, precision, runtime }) => {
			const settings = {
				...DEFAULT_FIT_SETTINGS,
				engine,
				precision,
				context: 4096,
				sequences: 2,
			};
			const config = await boot(modelCloudInitPath(model, settings));
			const result = execute(
				config.write_files[0].content,
				runtime,
				runtime,
				'hf_fixture_read_only\n'
			);
			expect(result.exitCode).toBe(0);
			const args = result.stdout.toString().trimStart().split('\0');
			expect(args[0]).toBe(runtime);
			expect(args).toContain(model.id);
			expect(args).toContain(model.revision);
			expect(args).toContain(engine === 'vllm' ? 'vllm' : 'python3');
			const contextFlag = engine === 'vllm' ? '--max-model-len' : '--context-length';
			const requestsFlag = engine === 'vllm' ? '--max-num-seqs' : '--max-running-requests';
			expect(args[args.indexOf(contextFlag) + 1]).toBe('4096');
			expect(args[args.indexOf(requestsFlag) + 1]).toBe('2');
			expect(args.includes('--quantization')).toBe(precision === 'fp8');
			expect(args).toContain('hotaisle-models:/models');
			expect(args).toContain('HF_HOME=/models');
			const mount = args.find((arg) => arg.startsWith('type=bind,src='));
			if (model.gated) {
				expect(mount).toBeDefined();
				expect(result.remainingFiles).toEqual([]);
			}
		}
	);

	test.each(RECIPE_CASES)(
		'executes menu recipe $id node $node using $runtime',
		async ({ id, node, runtime }) => {
			const config = await boot(recipeCloudInitPath(id, node));
			const sourceBuild = id === 'LiquidAI/LFM3';
			const input = id === 'Qwen/Qwen3.8' ? '10.0.0.4\neth1\n' : 'hf_fixture_read_only\n';
			const result = execute(
				config.write_files[0].content,
				sourceBuild ? 'none' : runtime,
				runtime,
				input
			);
			expect(result.exitCode).toBe(0);
			const args = result.stdout.toString().trimStart().split('\0');
			expect(args[0]).toBe(sourceBuild ? 'python3' : runtime);
			expect(args).toContain('--revision');
			if (!sourceBuild) {
				expect(args).toContain('hotaisle-models:/models');
			}
			if (TEMPLATES[id]) {
				expectTemplate(config, args, TEMPLATES[id]);
			}
			if (id === 'deepseek-ai/DeepSeek-OCR') {
				expect(args).not.toContain(
					'vllm.model_executor.models.deepseek_ocr:NGramPerReqLogitsProcessor'
				);
			}
			if (id === 'deepseek-ai/DeepSeek-V4.1-Flash') {
				expect(args[args.indexOf('--engram-config') + 1]).toBe('{"cpu_offload":true}');
				expect(args[args.indexOf('--compilation-config') + 1]).toBe(
					'{"cudagraph_mode":"FULL_DECODE_ONLY"}'
				);
			}
			if (id === 'Meta/Llama3.3-70B') {
				expect(args).toContain('HF_TOKEN_PATH=/run/hf-token');
				expect(args.some((arg) => arg.endsWith(',dst=/run/hf-token,readonly'))).toBe(true);
				expect(args).not.toContain('hf_fixture_read_only');
				expect(result.remainingFiles).toEqual([]);
			}
			if (id === 'Qwen/Qwen3.8') {
				expect(args).toContain('GLOO_SOCKET_IFNAME=eth1');
				expect(args).toContain('NCCL_SOCKET_IFNAME=eth1');
				expect(args).toContain('10.0.0.4:20000');
				expect(args[args.indexOf('--node-rank') + 1]).toBe(String(node));
			}
		}
	);

	test.each([
		{ available: 'docker', ready: 'docker' },
		{ available: 'podman', ready: 'podman' },
		{ available: 'both', ready: 'podman' },
	])(
		'runs a calculator model with $available and a working $ready',
		async ({ available, ready }) => {
			const model = FIT_MODELS.find((item) => item.id === 'Qwen/Qwen3-8B');
			if (!model) {
				throw new Error('Missing Qwen3 preset');
			}
			const config = await boot(modelCloudInitPath(model, DEFAULT_FIT_SETTINGS));
			const result = execute(config.write_files[0].content, available, ready);
			expect(result.exitCode).toBe(0);
			const args = result.stdout.toString().split('\0');
			expect(args[0]).toBe(ready);
			expect(args).toContain('127.0.0.1:8000:8000');
			expect(args).toContain('hotaisle-models:/models');
			expect(args).toContain(model.revision);
		}
	);

	test('does not require docker.service on a Podman machine', async () => {
		const config = await boot(recipeCloudInitPath('openai/gpt-oss-20b', 0));
		const service = config.write_files.find((file) => file.path.endsWith('.service'));
		expect(service).toBeDefined();
		expect(service?.content).not.toContain('Requires=docker.service');
	});

	test('fails before launching when neither runtime is usable', async () => {
		const config = await boot(recipeCloudInitPath('openai/gpt-oss-20b', 0));
		const result = execute(config.write_files[0].content, 'none');
		expect(result.exitCode).not.toBe(0);
		expect(result.stdout.toString()).toBe('');
		expect(result.stderr.toString()).toContain('Docker or Podman');
	});
});
