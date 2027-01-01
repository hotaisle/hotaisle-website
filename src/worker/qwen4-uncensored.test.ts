/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'bun';
import { fitSelectionId, MODEL_PAGES } from '@/lib/fit-catalog.ts';
import { OPEN_QWEN4_MODEL } from '@/lib/serving-recipes.ts';
import { qwen4Setup } from '@/worker/qwen4-uncensored.ts';
import { pinnedRevision } from '@/worker/recipe-commands.ts';
import { latestRecipeTest } from '@/worker/recipe-tests.ts';

const CHECKPOINT = 'OpenUncensored/Qwen4-35B-A3B-Uncensored';
const SOURCE = `https://huggingface.co/${CHECKPOINT}`;
const REVISION = '4bca3b992a93299a11376a709667af8681d673f7';
const VERSION = '0.36.0rc1.dev901+g145e89dc1.rocm101';
const MANIFEST = readFileSync(
	new URL(
		'../../public/assets/will-it-fit/qwen4-35b-a3b-uncensored-4bca3b99.sha256',
		import.meta.url
	),
	'utf8'
);

function guide() {
	const page = MODEL_PAGES.find(({ checkpoint }) => checkpoint === CHECKPOINT);
	if (!page) {
		throw new Error('Missing OpenUncensored Qwen4 guide');
	}
	return page;
}

describe('OpenUncensored Qwen4 BF16 guide', () => {
	test('matches the BF16 guide to the one-GPU text-chat run, not a GGUF variant or base model', () => {
		const { recipes, url } = guide();
		const [{ recipe, selection }] = recipes;
		expect(url).toBe(
			'https://recipes.hotaisle.app/models/openuncensored-qwen4-35b-a3b-uncensored'
		);
		expect(selection).toBe(SOURCE);
		expect(fitSelectionId(selection)).toBe('vllm-openuncensored-qwen4-35b-a3b-uncensored');
		expect(recipe).toMatchObject({
			checkpoint: CHECKPOINT,
			source: SOURCE,
			precision: 'BF16',
			launchVersion: VERSION,
			trustRemoteCode: true,
			port: 8000,
		});
		const run = {
			checkpoint: CHECKPOINT,
			source: SOURCE,
			engine: 'vLLM',
			gpu: 'MI300X',
			gpus: 1,
			revision: REVISION,
			testedVersion: VERSION,
			testedAt: '2026-12-29T08:32:20Z',
			workload: 'random-512-in-128-out-v1',
		};
		expect(latestRecipeTest([run], recipe, pinnedRevision(OPEN_QWEN4_MODEL))).toBe(run);
		expect(() => qwen4Setup('main')).toThrow('Unreviewed tokenizer revision');
	});

	// Parse the copyable command without starting Docker.
	const [command] = guide().recipes[0].recipe.commands;
	const shell = spawnSync(['bash', '-c', `set -- ${command}\nprintf '%s\\0' "$@"`]);
	const args = shell.stdout.toString().split('\0').slice(0, -1);
	const setup = args[args.indexOf('-c') + 1];

	test('the copyable command uses the isolated image, tokenizer and text-chat arguments', () => {
		expect(shell.exitCode).toBe(0);
		expect(args.slice(0, 3)).toEqual(['docker', 'run', '--rm']);
		expect(args).not.toContain('-v');
		expect(args).not.toContain('--mount');
		expect(args).toContain('127.0.0.1:8000:8000');
		expect(args.filter((_, i) => args[i - 1] === '-e')).toEqual([
			'HF_HOME=/models',
			'VLLM_NO_USAGE_STATS=1',
			'OMP_NUM_THREADS=4',
			'VLLM_ROCM_USE_AITER=1',
		]);
		expect(args.slice(args.indexOf('--entrypoint') + 1, args.indexOf('-c'))).toEqual([
			'python3',
			'vllm/vllm-openai-rocm@sha256:bffd5d4f9db492e9f024ad5344f41d580f63835116264de3b5322c76d60d70be',
			'-I',
			'-B',
			'-S',
		]);
		expect(args.slice(args.indexOf('-c') + 2).join(' ')).toBe(
			`vllm serve ${CHECKPOINT} --revision ${REVISION} --tokenizer-revision ${REVISION} ` +
				`--code-revision ${REVISION} --enable-prefix-caching --tensor-parallel-size 1 ` +
				'--max-model-len 8192 --enable-auto-tool-choice --tool-call-parser qwen4 ' +
				'--reasoning-parser qwen4 --port 8000 --trust-remote-code --host 0.0.0.0'
		);
	});

	// Serve tiny inert bytes for the real manifest's names. Neither the network,
	// model code nor vLLM is used; check the assembled snapshot at the exec boundary.
	const VERIFY = String.raw`import hashlib, io, json, os, sys, tempfile, urllib.request
from pathlib import Path
script, manifest, revision, fault = json.load(sys.stdin)
def sha(data):
    return hashlib.sha256(data).hexdigest()
files = dict(line.split()[::-1] for line in manifest.splitlines())
assert len(files) == 45
assert {name: digest for name, digest in files.items() if name.endswith(".py")} == {
    "encoding_qwen4.py": "65b904c1196040fce39387469b9c94a80d005a031eef441fdcdc282f2ee50ad7",
    "tokenization_qwen4.py": "ce4252e2cbc736892abbb28b20270c3aa72246c42699367d926de1128e6eaa18"
}
fixture = "".join(f"{sha(name.encode())}  {name}\n" for name in files).encode()
script = script.replace(sha(manifest.encode()), sha(fixture))
requested = []
def receive(url, timeout):
    if url == "https://hotaisle.xyz/assets/will-it-fit/qwen4-35b-a3b-uncensored-4bca3b99.sha256":
        return io.BytesIO(fixture + (b"extra.py" if fault == "manifest" else b""))
    name = url.split("/")[-1]
    assert url == f"${SOURCE}/resolve/{revision}/{name}" and name in files
    requested.append(name)
    return io.BytesIO(b"corrupt" if fault == name else name.encode())
def verify(program, argv):
    assert program == "vllm" and argv == ["vllm", "serve", "${CHECKPOINT}"]
    assert len(requested) == len(files) and set(requested) == files.keys()
    repo = home / "hub/models--OpenUncensored--Qwen4-35B-A3B-Uncensored"
    assert (repo / "refs/main").read_text() == revision
    snapshot = repo / "snapshots" / revision
    assert {p.name: p.read_bytes() for p in snapshot.iterdir()} == {n: n.encode() for n in files}
    assert os.environ["HF_HUB_CACHE"] == str(home / "hub")
    assert os.environ["HF_MODULES_CACHE"] == str(home / "modules")
    assert os.environ["TIKTOKEN_CACHE_DIR"] == ""
    for key in ("HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "HF_HUB_DISABLE_IMPLICIT_TOKEN",
                "HF_HUB_DISABLE_TELEMETRY", "PYTHONDONTWRITEBYTECODE"):
        assert os.environ[key] == "1"
    print("verified")
urllib.request.urlopen = receive
os.execvp = verify
sys.argv = ["-c", "vllm", "serve", "${CHECKPOINT}"]
with tempfile.TemporaryDirectory() as folder:
    home = Path(folder)
    os.environ["HF_HOME"] = folder
    if fault == "cache":
        (home / "modules").mkdir()
    exec(script, {})`;

	test.each([
		['', 'verified'],
		['cache', 'Expected an empty private model cache'],
		['manifest', 'Unexpected Qwen4 file list checksum'],
		...[
			'config.json',
			'model-00033-of-00033.safetensors',
			'encoding_qwen4.py',
			'tokenization_qwen4.py',
		].map((name) => [name, `Checksum mismatch: ${name}`]),
	])('guards the private snapshot before serving (fault: %s)', (fault, expected) => {
		const input = JSON.stringify([setup, MANIFEST, REVISION, fault]);
		const result = spawnSync(['python3', '-I', '-B', '-S', '-c', VERIFY], {
			stdin: new TextEncoder().encode(input),
		});
		expect(result.stderr.toString().trim()).toBe(fault ? expected : '');
		expect(result.stdout.toString().trim()).toBe(fault ? '' : expected);
		expect(result.exitCode).toBe(fault ? 1 : 0);
	});
});
