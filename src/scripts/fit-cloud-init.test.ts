/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CryptoHasher, spawnSync, YAML } from 'bun';
import cookbook from '@/data/recipes/sglang.json';
import vllm from '@/data/recipes/vllm.json';
import { CLOUD_INIT_PATH, modelCloudInitPath, recipeCloudInitPath } from '@/lib/fit-cloud-init.ts';
import { FIT_MODELS, presetModel } from '@/lib/fit-models.ts';
import { DEFAULT_FIT_SETTINGS } from '@/lib/model-fit.ts';
import { PENANCE_ALIAS, PENANCE_MODEL } from '@/lib/penance.ts';
import {
	DEEPSEEK_MODEL,
	HY41_MODEL,
	OPEN_QWEN4_MODEL,
	QWEN3_MODEL,
} from '@/lib/serving-recipes.ts';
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
    build)
      grep -q '^COPY --from=upstream ' || return 1
      printf 'sha256:built-by-%s' "$engine"
      ;;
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
function python3() { [[ "$1" == -c ]]; }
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
const OMP_CASES = [
	{ checkpoint: QWEN3_MODEL, vllm: 'hermes', reasoning: 'qwen3' },
	{ checkpoint: HY41_MODEL, vllm: 'hy_v4', reasoning: 'hy_v4' },
	{ checkpoint: 'meta-llama/Llama-3.3-70B-Instruct', vllm: 'llama3_json', sglang: 'llama3' },
	{ checkpoint: 'Qwen/Qwen3-8B', vllm: 'hermes', sglang: 'qwen', reasoning: 'qwen3' },
	{ checkpoint: 'Qwen/Qwen3-14B', vllm: 'hermes', sglang: 'qwen', reasoning: 'qwen3' },
	{ checkpoint: 'Qwen/Qwen3-32B', vllm: 'hermes', sglang: 'qwen', reasoning: 'qwen3' },
	{ checkpoint: 'Qwen/Qwen2.5-72B-Instruct', vllm: 'hermes', sglang: 'qwen' },
	{ checkpoint: 'Qwen/Qwen3-235B-A22B-Instruct-2507', vllm: 'hermes', sglang: 'qwen' },
	{
		checkpoint: 'Qwen/Qwen3-Coder-30B-A3B-Instruct',
		vllm: 'qwen3_coder',
		sglang: 'qwen3_coder',
	},
].flatMap((row) =>
	(['vllm', 'sglang'] as const).flatMap((engine) => {
		const { checkpoint, reasoning } = row;
		const parser = row[engine];
		return parser ? [{ checkpoint, engine, parser, reasoning }] : [];
	})
);
const BLOCKED_IDS = ['GLM/GLM-5.1', 'GLM/GLM-5.3'];
const BOOTABLE_IDS = [
	...Object.keys(cookbook.recipes).filter((id) => !BLOCKED_IDS.includes(id)),
	DEEPSEEK_MODEL,
];
const MANUAL_IDS: string[] = [];
for (const [id, recipe] of Object.entries(vllm.recipes)) {
	if ('chatTested' in recipe && !recipe.chatTested) {
		MANUAL_IDS.push(id);
	} else {
		BOOTABLE_IDS.push(id);
	}
}
const RECIPE_CASES = BOOTABLE_IDS.flatMap((id) =>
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

// Run the installer in a temporary home without downloading a binary or switching users.
const OMP_DIGEST = new CryptoHasher('sha256').update('fixture').digest('hex');
const OMP_HARNESS = `
if ! command -v sha256sum >/dev/null; then
  function sha256sum() { shasum -a 256 "$@"; }
fi
function curl() {
  local base=https://github.com/can1357/oh-my-pi/releases
  case "\${!#}" in
    "$base/latest") printf '%s/tag/%s' "$base" "$TAG" ;;
    "$base/download/$TAG/SHA256SUMS.txt") printf '%s\\n' "$MANIFEST" ;;
    "$base/download/$TAG/omp-linux-x64")
      while [[ "$1" != -o ]]; do shift; done
      printf fixture > "$2" ;;
    *) return 1 ;;
  esac
}
function install() { printf '%s' "\${!#}"; }
function runuser() {
  [[ "$1 $2 $3" == "-u hotaisle --" ]] || return 1
  shift 3
  "$@"
}
`;

function installOmp(
	script: string,
	home: string,
	{ tag = 'v42.0.1', manifest = `${OMP_DIGEST}  omp-linux-x64` } = {}
) {
	return spawnSync(['bash', '-c', `${OMP_HARNESS}${script}`], {
		env: {
			HOME: home,
			TMPDIR: home,
			PATH: '/usr/bin:/bin',
			TAG: tag,
			MANIFEST: manifest,
		},
		timeout: 2000,
	});
}

describe('Optional omp setup', () => {
	test.each([
		{
			path: recipeCloudInitPath(PENANCE_MODEL, 0),
			checkpoint: PENANCE_ALIAS,
			port: 8000,
			supportsTools: true,
		},
		{
			path: modelCloudInitPath(FIT_MODELS[0], DEFAULT_FIT_SETTINGS),
			checkpoint: FIT_MODELS[0].id,
			port: 8000,
			supportsTools: false,
		},
		{
			path: modelCloudInitPath(FIT_MODELS[0], { ...DEFAULT_FIT_SETTINGS, engine: 'sglang' }),
			checkpoint: FIT_MODELS[0].id,
			port: 30_000,
			supportsTools: false,
		},
		{
			path: recipeCloudInitPath('Meta/Llama3.3-70B', 0),
			checkpoint: 'meta-llama/Llama-3.3-70B-Instruct',
			port: 30_000,
			supportsTools: true,
		},
		{
			path: recipeCloudInitPath('Qwen/Qwen3.6-35B-A3B', 0),
			checkpoint: 'Qwen/Qwen3.6-35B-A3B-FP8',
			port: 8000,
			supportsTools: true,
		},
	])('targets $checkpoint on port $port', async ({ path, checkpoint, port, supportsTools }) => {
		const original = await boot(path);
		const config = await boot(`${path}&omp=1`);
		const installer = config.write_files.at(-1);
		if (!installer) {
			throw new Error('Missing omp installer');
		}
		expect(config.write_files.slice(0, -1)).toEqual(original.write_files);
		expect(config.runcmd).toEqual([...(original.runcmd ?? []), [installer.path]]);
		const home = mkdtempSync(join(tmpdir(), 'hotaisle-omp-'));
		try {
			const result = installOmp(installer.content, home);
			expect(result.exitCode).toBe(0);
			expect(result.stdout.toString()).toBe('/usr/local/bin/omp');
			const agent = join(home, '.omp/agent');
			expect(YAML.parse(readFileSync(join(agent, 'models.yml'), 'utf8'))).toMatchObject({
				providers: {
					hotaisle: {
						baseUrl: `http://127.0.0.1:${port}/v1`,
						api: 'openai-completions',
						auth: 'none',
						discovery: { type: 'openai-models-list' },
						modelOverrides: { [checkpoint]: { supportsTools } },
					},
				},
			});
			expect(YAML.parse(readFileSync(join(agent, 'config.yml'), 'utf8'))).toMatchObject({
				modelRoles: { default: `hotaisle/${checkpoint}` },
			});
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	});

	test.each(OMP_CASES)(
		'adds native tools only with omp for $checkpoint on $engine',
		async ({ checkpoint, engine, parser, reasoning }) => {
			const model = presetModel(checkpoint);
			const path = model
				? modelCloudInitPath(model, { ...DEFAULT_FIT_SETTINGS, engine })
				: recipeCloudInitPath(checkpoint, 0);
			const [original, config] = await Promise.all([boot(path), boot(`${path}&omp=1`)]);
			expect(original.write_files[0].content).not.toContain('--tool-call-parser');
			expect(config.write_files.at(-1)?.content).toContain('supportsTools: true');
			const result = execute(
				config.write_files[0].content,
				'docker',
				'docker',
				'hf_fixture_read_only\n'
			);
			expect(result.exitCode).toBe(0);
			const args = result.stdout.toString().split('\0');
			const values = (flag: string) => args.filter((_, i) => args[i - 1] === flag);
			expect(values('--tool-call-parser')).toEqual([parser]);
			expect(values('--reasoning-parser')).toEqual(reasoning ? [reasoning] : []);
			expect(values('--default-chat-template-kwargs')).toEqual(
				checkpoint === HY41_MODEL ? ['{"reasoning_effort":"no_think"}'] : []
			);
			expect(args.includes('--enable-auto-tool-choice')).toBe(engine === 'vllm');
		}
	);

	test('saved cloud-init resolves the latest stable release at each boot', async () => {
		const config = await boot(`${recipeCloudInitPath(QWEN3_MODEL, 0)}&omp=1`);
		const installer = config.write_files.at(-1)?.content ?? '';
		for (const tag of ['v19.8.99', 'v20.0.0']) {
			const home = mkdtempSync(join(tmpdir(), 'hotaisle-omp-'));
			try {
				const result = installOmp(installer, home, {
					tag,
					manifest: `${'0'.repeat(64)}  omp-linux-arm64\n${OMP_DIGEST}  omp-linux-x64`,
				});
				expect(result.exitCode).toBe(0);
				expect(result.stdout.toString()).toBe('/usr/local/bin/omp');
			} finally {
				rmSync(home, { recursive: true, force: true });
			}
		}
	});

	test.each([
		{ reason: 'prerelease tag', tag: 'v20.0.0-rc.1' },
		{ reason: 'missing release tag', tag: '' },
		{ reason: 'missing x64 binary', manifest: `${OMP_DIGEST}  omp-linux-arm64` },
		{ reason: 'malformed checksum', manifest: 'invalid  omp-linux-x64' },
		{ reason: 'checksum mismatch', manifest: `${'0'.repeat(64)}  omp-linux-x64` },
	])('stops before installing omp on $reason', async (release) => {
		const config = await boot(`${recipeCloudInitPath(QWEN3_MODEL, 0)}&omp=1`);
		const home = mkdtempSync(join(tmpdir(), 'hotaisle-omp-'));
		try {
			const result = installOmp(config.write_files.at(-1)?.content ?? '', home, release);
			expect(result.exitCode).not.toBe(0);
			expect(result.stdout.toString()).toBe('');
			expect(readdirSync(home)).toEqual([]);
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	});
});

describe('Generated inference startup execution', () => {
	test.each(
		BLOCKED_IDS.flatMap((id) =>
			[false, true].flatMap((omp) => ['GET', 'HEAD'].map((method) => ({ id, omp, method })))
		)
	)('returns no boot document for $method $id, OMP: $omp', async ({ id, omp, method }) => {
		const url = new URL(recipeCloudInitPath(id, 0), 'https://hotaisle.xyz');
		if (omp) {
			url.searchParams.set('omp', '1');
		}
		const response = handleFitCloudInit(new Request(url, { method }), url.searchParams);
		expect(response.status).toBe(422);
		expect(await response.text()).toEqual(
			method === 'GET' ? expect.stringContaining('GPU memory fault') : ''
		);
	});

	test.each(MANUAL_IDS)('rejects direct cloud-init for %s with or without omp', (id) => {
		const url = new URL(recipeCloudInitPath(id, 0), 'https://hotaisle.xyz');
		expect(handleFitCloudInit(new Request(url), url.searchParams).status).toBe(400);
		url.searchParams.set('omp', '1');
		expect(handleFitCloudInit(new Request(url), url.searchParams).status).toBe(400);
	});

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
			const input = id === 'Qwen/Qwen3.8' ? '10.0.0.4\neth1\n' : 'hf_fixture_read_only\n';
			const result = execute(config.write_files[0].content, runtime, runtime, input);
			expect(result.exitCode).toBe(0);
			const args = result.stdout.toString().trimStart().split('\0');
			expect(args[0]).toBe(runtime);
			expect(args).toContain('--revision');
			if (id === OPEN_QWEN4_MODEL) {
				expect(config.runcmd).toBeUndefined();
				expect(args).toContain('HF_HOME=/models');
				expect(args).not.toContain('-v');
				expect(args).not.toContain('--mount');
				expect(args).not.toContain('HF_TOKEN_PATH=/run/hf-token');
				expect(args).toContain('--security-opt=no-new-privileges');
				expect(args).toContain('--device=/dev/dri/renderD128');
				expect(args).toContain('--trust-remote-code');
			} else {
				expect(args).toContain('hotaisle-models:/models');
			}
			if (id === 'GLM/GLM-5.4' || id === 'zai-org/GLM-5.4-FP8') {
				expect(args[args.indexOf('--entrypoint') + 2]).toBe(`sha256:built-by-${runtime}`);
				expect(args).toContain('zai-org/GLM-5.4-FP8');
			}
			if (TEMPLATES[id]) {
				expectTemplate(config, args, TEMPLATES[id]);
			}
			if (id === 'deepseek-ai/DeepSeek-R1-0528-r1_0528') {
				const template = 'examples/tool_chat_template_deepseekr1.jinja';
				const setup = args[args.indexOf('-c') + 1];
				expect(setup).toContain(
					`https://raw.githubusercontent.com/vllm-project/vllm/v0.36.0/${template}`
				);
				expect(setup).toContain(
					'fe055ac311d9124c659636da3104f3dd39a19f36b8c2cc11b9bc0affb4e052f5'
				);
				expect(args[args.indexOf('--chat-template') + 1]).toBe(template);
				expect(args[args.indexOf('--tensor-parallel-size') + 1]).toBe('4');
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
