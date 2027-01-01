import matrix from '@/data/recipes/inferencex.json';
import published from '@/data/recipes/inferencex-results.json';
import type { BenchmarkReplay, ServingRecipe } from '@/lib/serving-recipes.ts';
import { DEEPSEEK_MODEL } from '@/lib/serving-recipes.ts';
import {
	dockerPrefix,
	LINE,
	MODEL_CACHE,
	pinnedImage,
	pinnedRevision,
	singleQuote,
} from '@/worker/recipe-commands.ts';
import { withRecipeTest } from '@/worker/recipe-tests.ts';

const SAFE_WORD = /^[\w./,:=-]+$/u;
const OFFLINE = new Set(['HF_HUB_OFFLINE', 'TRANSFORMERS_OFFLINE']);
const SOURCE = `https://github.com/SemiAnalysisAI/InferenceX/blob/${matrix.commit}`;
const CLIENT = `https://raw.githubusercontent.com/SemiAnalysisAI/InferenceX/${matrix.commit}/inferencex-e2e/infx/bench_serving`;
const AGENTX = 'agentx-harness==1.0.15';
const TRACES = 'semianalysis_cc_traces_weka_062126';
const IMAGE_VERSION = /:v(?<release>[\d.]+)-rocm|:nightly-rocm\d+-(?<commit>[a-f0-9]{40})@/u;

export type InferenceXLaunch = (typeof matrix.recipes)[number];
export const INFERENCEX = new Map(matrix.recipes.map((item) => [item.id, item]));
export const publishedPoints = new Map(
	published.results.map((row) => [`${row.recipeId}:${row.concurrency}`, row])
);

export function inferenceXSource({ id, path }: InferenceXLaunch) {
	return `${SOURCE}/${path}?recipe=${id}`;
}

function word(value: string) {
	return SAFE_WORD.test(value) ? value : singleQuote(value);
}

// Slurm provides an already populated snapshot. Download it before enabling
// offline mode, then point both SGLang loaders at that same immutable directory.
function offlineSetup(checkpoint: string, revision: string) {
	return `import os, sys
from huggingface_hub import snapshot_download
path = snapshot_download(${JSON.stringify(checkpoint)}, revision=${JSON.stringify(revision)})
os.environ.update({"HF_HUB_OFFLINE":"1", "TRANSFORMERS_OFFLINE":"1"})
args = sys.argv[1:]
args[args.index("--model-path") + 1] = path
os.execvp(args[0], args)`;
}

export function inferenceXServer({
	args,
	checkpoint,
	engine,
	env,
	gpus,
	image,
}: Pick<InferenceXLaunch, 'args' | 'checkpoint' | 'engine' | 'gpus' | 'image'> & {
	env: Record<string, string | undefined>;
}) {
	const sglang = engine === 'SGLang';
	const port = sglang ? 30_000 : 8000;
	const revision = pinnedRevision(checkpoint);
	const environment = gpus === 4 ? ['-e ROCR_VISIBLE_DEVICES=0,1,2,3'] : [];
	// DeepSeek V4.1 took over 12 minutes to register with the Rust frontend on TP8.
	if (env.VLLM_USE_RUST_FRONTEND === '1' && !env.VLLM_ENGINE_READY_TIMEOUT_S) {
		environment.push('-e VLLM_ENGINE_READY_TIMEOUT_S=5400');
	}
	for (const [name, value] of Object.entries(env)) {
		if (value !== undefined && !OFFLINE.has(name)) {
			environment.push(`-e ${word(`${name}=${value}`)}`);
		}
	}
	const prefix = dockerPrefix(
		pinnedImage(image),
		port,
		environment,
		sglang ? 'python3' : 'vllm',
		{
			hostIpc: true,
			setup: env.HF_HUB_OFFLINE ? offlineSetup(checkpoint, revision) : undefined,
		}
	);
	const command = [
		`${prefix} ${sglang ? '-m sglang.launch_server --model-path' : 'serve'} ${word(checkpoint)}`,
		`--revision ${revision}`,
		`--served-model-name ${word(checkpoint)}`,
	];
	for (const arg of args) {
		if (arg.startsWith('--')) {
			command.push(word(arg));
		} else {
			command[command.length - 1] += ` ${word(arg)}`;
		}
	}
	command.push('--host 0.0.0.0', `--port ${port}`);
	return { command: command.join(LINE), port };
}

function fixedClient({ checkpoint, image }: InferenceXLaunch, url: string) {
	const snapshot = `/models/hub/models--${checkpoint.replace('/', '--')}/snapshots/${pinnedRevision(checkpoint)}`;
	return `mkdir -p "$out/infx/bench_serving"
for file in __init__ backend_request_func benchmark_outcome benchmark_serving benchmark_utils encoding_dsv4 encoding_dsv41; do
  curl -fsSL "${CLIENT}/$file.py" -o "$out/infx/bench_serving/$file.py"
done
docker run --rm --network host --user "$(id -u):$(id -g)" ${MODEL_CACHE}${LINE}-v "$out:/results" -w /results --entrypoint python3 ${image}${LINE}-m infx.bench_serving.benchmark_serving --backend vllm --base-url ${url}${LINE}--model ${checkpoint} --tokenizer ${snapshot}${LINE}--dataset-name random --random-input-len 8192 --random-output-len 1024${LINE}--random-range-ratio 0.8 --request-rate inf --ignore-eos${LINE}--max-concurrency "$CONC" --num-prompts "$((10 * CONC))" --num-warmups "$((2 * CONC))"${LINE}--percentile-metrics ttft,tpot,itl,e2el --save-result --result-dir /results --result-filename result.json`;
}

function agentClient({ checkpoint, engine }: InferenceXLaunch, url: string) {
	const timeout = engine === 'SGLang' ? 'AIPERF_HTTP_TCP_USER_TIMEOUT=900000 ' : '';
	const tokenizer = `from huggingface_hub import snapshot_download; print(snapshot_download("${checkpoint}", revision="${pinnedRevision(checkpoint)}", allow_patterns=["*.json", "*.py", "*.jinja", "*.model", "*.tiktoken"]))`;
	return `python3 -m venv "$out/venv"
"$out/venv/bin/python" -m pip install '${AGENTX}' 'pyarrow<27'
"$out/venv/bin/python" -m pip freeze > "$out/packages.txt"
tokenizer=$("$out/venv/bin/python" -c ${singleQuote(tokenizer)})
${timeout}AIPERF_REQUIRED_SERVER_METRIC_PREFIX=${engine.toLowerCase()}:${LINE}"$out/venv/bin/agentx" profile --url ${url} --endpoint /v1/chat/completions${LINE}--model ${checkpoint} --tokenizer "$tokenizer" --tokenizer-trust-remote-code${LINE}--concurrency "$CONC" --random-seed 42${LINE}--public-dataset ${TRACES}${LINE}--server-metrics ${url}/metrics --output-artifact-dir "$out/aiperf_artifacts"`;
}

function replay(item: InferenceXLaunch, port: number): BenchmarkReplay {
	const fixed = item.checkpoint === DEEPSEEK_MODEL;
	const url = `http://127.0.0.1:${port}`;
	const client = fixed ? fixedClient(item, url) : agentClient(item, url);
	return {
		task: fixed ? 'fixed-seq-len' : 'agentic-coding',
		unit: fixed ? 'requests' : 'session trees',
		instructions: fixed
			? 'Run the pinned InferenceX client with Docker and curl. Use the same HF_CACHE as the server. Input and output lengths vary from 80% to 100% of 8,192 and 1,024 tokens.'
			: 'Allow one hour per point plus warm-up. Use Python 3.11–3.13 with venv. AgentX downloads public coding traces and trusts the pinned tokenizer code. SemiAnalysis simulated draft acceptance with output parsers off. This server verifies real tokens, so rates aren’t directly comparable.',
		client: `out=$(mktemp -d "$PWD/${item.id}-c$CONC-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
printf 'Results: %s\\n' "$out"
${client}`,
		points: item.points.map(({ concurrency }) => {
			const ref = publishedPoints.get(`${item.id}:${concurrency}`);
			const throughput = ref?.metrics.find(
				(metric) => metric.name === 'outputThroughputPerGpu'
			);
			if (
				!(
					ref &&
					throughput &&
					ref.evidence.image === item.image &&
					ref.evidence.model === item.checkpoint &&
					ref.evidence.gpus === item.gpus &&
					ref.evidence.framework === item.engine.toLowerCase() &&
					ref.evidence.precision === item.precision.toLowerCase() &&
					ref.evidence.dataset === (fixed ? 'random' : TRACES)
				)
			) {
				throw new Error(
					`Missing matching InferenceX reference: ${item.id} C${concurrency}`
				);
			}
			return {
				concurrency,
				url: ref.url,
				date: ref.measuredAt,
				outputPerGpu: throughput.value,
			};
		}),
	};
}

function launchNote({ checkpoint, points, gpus, engine }: InferenceXLaunch) {
	const hostCache = 'hostCache' in points[0] ? points[0].hostCache : undefined;
	const info = ['Unofficial port of SemiAnalysis InferenceX. Use SPX mode.'];
	if (gpus === 4) {
		info.push('Uses GPUs 0–3.');
	}
	if (hostCache) {
		info.push(
			`Allow extra system RAM for HiCache. SemiAnalysis reported ${hostCache} of host cache.`
		);
	} else if (engine === 'vLLM' && gpus === 4) {
		info.push('Engram tables are offloaded to host RAM.');
	}
	if (checkpoint !== DEEPSEEK_MODEL) {
		info.push('Use the separate benchmark command for AgentX coding traces.');
	}
	return info.join(' ');
}

export function inferenceXExample(item: InferenceXLaunch): ServingRecipe {
	const { checkpoint, gpus, engine, image, points, precision } = item;
	const { command, port } = inferenceXServer(item);
	const version = IMAGE_VERSION.exec(image)?.groups;
	const point = points.length === 1 ? ` C${points[0].concurrency}` : '';
	return withRecipeTest({
		checkpoint,
		gpus,
		engine: engine === 'SGLang' ? 'SGLang' : 'vLLM',
		precision,
		runtime: 'Docker',
		launchVersion: version?.release ?? version?.commit?.slice(0, 9),
		variant: `InferenceX TP${gpus}${point}`,
		source: inferenceXSource(item),
		port,
		spx: gpus === 8,
		trustRemoteCode: item.args.includes('--trust-remote-code'),
		commands: [command],
		checkCommand: `curl --fail --ipv4 --noproxy '*' --connect-timeout 5 --max-time 15 localhost:${port}/v1/models`,
		note: launchNote(item),
		replay: replay(item, port),
	});
}
