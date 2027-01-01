import type { LaunchSetup, LaunchSpec } from './experimental_launch.ts';
import { asset, quote } from './experimental_launch.ts';

type Digests = Record<string, string>;
interface Overlay {
	overlaySha256: string;
	stockSha256: string;
	target: string;
}
interface Inkling {
	overlay: { sha256: string; target: string };
	shards: number;
	sourceSha256: string;
}
interface ModelPins {
	configSource?: string;
	ernie?: {
		mountedPython: Digests;
		indexSha256: string;
		shards: number;
		shardSizesSha256: string;
	};
	hyNative?: {
		sourceSha256: Digests;
		overlaySha256: Digests;
		headerSha256: string;
		shards: number;
	};
	hyShared?: Overlay;
	inkBlock?: Inkling;
	inkLarge?: Inkling;
	inkling?: Inkling;
	intern?: { originalSha256: string; overlaySha256: string; reviewedPython: Digests };
	ling?: {
		originalSha256: Digests;
		layoutSha256: string;
		processorSha256: string;
		shards: number;
	};
	mrope?: Overlay;
}

const WEIGHTS = `download "$model" "$revision" '*.safetensors' '*.json' '*.jinja'`;
const VLLM = '/usr/local/lib/python3.14/dist-packages/vllm';
const LICENSE = 'model/LICENSE-APACHE-2.0';
const ISOLATED = 'docker run --rm --network=none --security-opt=no-new-privileges --cap-drop=ALL';

// Run the converter as the downloading user, with no network, credentials or GPU.
// It replaces snapshot links in the disposable cache, never the Hub blobs.
function snapshot(kind: string, metadata: object) {
	return `${asset('model/snapshot.py')}
${ISOLATED} --user "$(id -u):$(id -g)" -v "$work:/setup:ro" -v "$cache:/models" \\
  --entrypoint python3 "$image" -I /setup/model/snapshot.py "/models/\${snapshot#"$cache"/}" ${kind} ${quote(JSON.stringify(metadata))}`;
}

function overlay(pin: Overlay, path: string, patch?: string) {
	const { target, stockSha256, overlaySha256 } = pin;
	if (target !== `${VLLM}/${path}`) {
		throw new Error(`Unexpected vLLM overlay target: ${target}`);
	}
	const file = patch ? 'model/moe.py' : 'model/bailing_mrope.py';
	const prepare = [
		asset(LICENSE),
		`${ISOLATED} --entrypoint cat "$image" ${quote(target)} > ${file}`,
		`sha256sum --check <<< ${quote(`${stockSha256}  ${file}`)}`,
	];
	if (patch) {
		prepare.push(
			asset(`model/${patch}.patch`),
			`patch -s -f -F 0 ${file} < model/${patch}.patch`
		);
	} else {
		// Ling Air uses the complete upstream Bailing M-RoPE module.
		prepare.push(asset(file));
	}
	prepare.push(`sha256sum --check <<< ${quote(`${overlaySha256}  ${file}`)}`);
	return { prepare: prepare.join('\n'), docker: [`-v "$work/${file}:${target}:ro"`] };
}

function inkling(pin: Inkling, patch: string, fix: string): LaunchSetup {
	const moe = overlay(
		{
			target: pin.overlay.target,
			stockSha256: pin.sourceSha256,
			overlaySha256: pin.overlay.sha256,
		},
		'models/inkling/amd/moe.py',
		patch
	);
	return {
		note: `Requires the patch utility. Verifies the tensor layout and patches vLLM’s AMD expert loader so it ${fix}. Keep the tested GPU count and eager execution.`,
		download: WEIGHTS,
		prepare: `${snapshot('inkling', { shards: pin.shards })}\n${moe.prepare}`,
		docker: moe.docker,
	};
}

function nemotron(configSource?: string): LaunchSetup {
	// The NVIDIA FP8 auto_map points at the BF16 repository, not its own snapshot.
	const source = 'nvidia/NVIDIA-Nemotron-Nano-9B-v2';
	const config = 'configuration_nemotron_h.py';
	const sha = '18186204622431c336a7c2813a80f0d37937dde962b8aebddf24caf5bffa03f7';
	const prepare: string[] = [];
	let root = '$snapshot';
	if (configSource) {
		prepare.push(
			`config_revision=${quote(configSource)}`,
			`download ${source} "$config_revision" ${config}`
		);
		root = '$cache/hub/models--nvidia--NVIDIA-Nemotron-Nano-9B-v2/snapshots/$config_revision';
	}
	prepare.push(
		`(cd "${root}" && sha256sum --check <<< ${quote(`${sha}  ${config}`)})`,
		asset('model/nemotron_json.py')
	);
	return {
		note: `Uses --trust-remote-code only for the hash-checked configuration${configSource ? ' from the pinned BF16 checkpoint' : ''}. The mounted JSON tool parser requires stream=false for tool calls.`,
		download: configSource ? WEIGHTS : `${WEIGHTS} ${config} recipe.yaml`,
		prepare: prepare.join('\n'),
		docker: ['-v "$work/model/nemotron_json.py:/opt/nemotron_json.py:ro"'],
	};
}

// File digests from the pinned ModelScope manifest. Do not fetch the pickled
// mask, execute publisher code, or send a Hugging Face token to ModelScope.
function weVis(): LaunchSetup {
	return {
		note: 'Downloads the eight verified model, processor and tokenizer files from the pinned ModelScope revision instead of Hugging Face. No publisher Python is loaded.',
		download: `mkdir -p "$snapshot" "$snapshot/../../refs"
while read -r hash name; do
  curl --proto '=https' -fsSL -o "$snapshot/$name" \\
    "https://www.modelscope.cn/api/v1/models/$model/repo?Revision=$revision&FilePath=$name"
  printf '%s  %s\\n' "$hash" "$snapshot/$name" | sha256sum --check --status
done <<'FILES'
3636d0f0bd6bef02654cdffdc447b79cb2cef8ab02cc75267345946291a489e4 chat_template.jinja
69da45bf7cdb6776dc3949034ff9c4ab711abddc696adc272a8cf18bc5399697 config.json
625c81a3527ce4f7a739854b431f380a987dc4af5e07e099b568e50e2e3b248c configuration.json
5583d8b7fa1515aaabdfbca2cf412d99a86c98d9dd57dd66cfb132504f1fa4ad generation_config.json
002c3ac0783af7c86dc28b282c84dd4bcd0c29dcb3b5e0d584492fe3212acb4a model.safetensors
d89ef49ce9cd37fbf510158e13c1ef063d9286411c1ec9049932dbe0487143b1 processor_config.json
3bb172429b952469b51c64783f52fa01c26d1b30f1f31a4693e385a43f9cfc5e tokenizer.json
af3b0fe802740ae544beb2b395b9b498fc942d8df2323cd0117bf1dfdec1d943 tokenizer_config.json
FILES
printf '%s' "$revision" > "$snapshot/../../refs/main"`,
	};
}

export function modelSetup(spec: LaunchSpec): LaunchSetup {
	if (spec.selection.startsWith('vllm-meta-llama-')) {
		const base = spec.model.checkpoint.endsWith('-8B');
		const api = base ? ' Use /v1/completions for this base model, not chat.' : '';
		return {
			note: `Request access on Hugging Face before renting. Export a read-only HF_TOKEN for the download. The server runs offline without the token.${api}`,
			download: `download "$model" "$revision" 'model*.safetensors' '*.json' '*.jinja' tokenizer.model`,
		};
	}
	const { argv, settings } = spec.launch;
	const pins = (settings.pins ?? {}) as ModelPins;
	if (pins.ernie) {
		const { mountedPython, indexSha256, shards, shardSizesSha256 } = pins.ernie;
		const offload = argv.includes('--cpu-offload-gb')
			? ' Downloads BF16 weights, quantizes to FP8 at load time and allows 50 GiB of CPU offload per GPU.'
			: '';
		return {
			note: `Uses --trust-remote-code for the checked ERNIE configuration and a processor that accepts decoded media only. Send up to four inline images and two videos per prompt.${offload}`,
			download: `${WEIGHTS} tokenizer.model configuration_ernie4_5_vl.py`,
			prepare: [
				asset(LICENSE),
				asset('model/ernie_processing.py'),
				snapshot('ernie', { mountedPython, indexSha256, shards, shardSizesSha256 }),
			].join('\n'),
		};
	}
	if (pins.hyNative) {
		const { sourceSha256, overlaySha256, headerSha256, shards } = pins.hyNative;
		const prepare = snapshot('hunyuan', { sourceSha256, overlaySha256, headerSha256, shards });
		const note =
			'Converts the pinned metadata for native Hunyuan support without loading publisher Python.';
		if (!pins.hyShared) {
			return { note, download: WEIGHTS, prepare };
		}
		const moe = overlay(
			pins.hyShared,
			'model_executor/models/transformers/moe.py',
			'hunyuan-fp8'
		);
		return {
			note: `${note} Requires the patch utility. Rebuilds the fast tokenizer from hy.tiktoken, keeps routers in BF16 and patches vLLM to fuse only routed experts.`,
			download: `${WEIGHTS} hy.tiktoken`,
			prepare: `${prepare}\n${moe.prepare}`,
			docker: moe.docker,
		};
	}
	if (pins.inkBlock) {
		return inkling(
			pins.inkBlock,
			'inkling-block',
			'splits 128×128 FP8 scale blocks into 64×128 blocks for eight GPUs'
		);
	}
	if (pins.inkLarge) {
		return inkling(
			pins.inkLarge,
			'inkling-dynamic',
			'replicates the FP8 output scales across eight GPUs'
		);
	}
	if (pins.inkling) {
		return inkling(
			pins.inkling,
			'inkling-small',
			'keeps the routers in BF16 and loads the FP8 experts across two GPUs'
		);
	}
	if (pins.intern) {
		const { originalSha256, overlaySha256, reviewedPython } = pins.intern;
		return {
			note: 'Uses --trust-remote-code only for the checked configuration and tokenizer. Selects the native Qwen3-VL processor instead of the publisher’s URI reader. Use inline media.',
			download: `${WEIGHTS} merges.txt 'tokenizer_*.model' configuration_interns2_preview.py tokenization_interns1.py`,
			prepare: snapshot('intern', { originalSha256, overlaySha256, reviewedPython }),
		};
	}
	if (pins.ling) {
		const { originalSha256, layoutSha256, processorSha256, shards } = pins.ling;
		const prepare = [
			asset('model/ling_processor.py'),
			snapshot('ling', { originalSha256, layoutSha256, processorSha256, shards }),
		];
		const note =
			'Uses --trust-remote-code for a local processor, not publisher Python. Send up to four inline images and one video per prompt (14 sampled frames).';
		if (!pins.mrope) {
			return { note, download: WEIGHTS, prepare: prepare.join('\n') };
		}
		const mrope = overlay(
			pins.mrope,
			'model_executor/layers/rotary_embedding/bailing_mrope.py'
		);
		return {
			note: `${note} Mounts a pinned vLLM Bailing M-RoPE fix for AMD.`,
			download: WEIGHTS,
			prepare: [...prepare, mrope.prepare].join('\n'),
			docker: mrope.docker,
		};
	}
	if (spec.selection.startsWith('vllm-nvidia-nvidia-nemotron-nano-9b-v2-')) {
		return nemotron(pins.configSource);
	}
	if (spec.selection === 'vllm-tencent-wevisone-vl-4b-modelscope') {
		return weVis();
	}
	throw new Error(`Unsupported model setup: ${spec.selection}`);
}
