import type { LaunchSetup, LaunchSpec } from './experimental_launch.ts';
import { asset, quote } from './experimental_launch.ts';

const TARGETS = {
	'router_flint.py': 'models/flint/model.py',
	'router_laguna.py': 'model_executor/models/laguna.py',
	'quantfix/laguna_int4.py': 'model_executor/models/laguna.py',
	'quantfix/gemma_scales.py':
		'model_executor/layers/quantization/compressed_tensors/schemes/compressed_tensors_wNa8o8.py',
	'quantfix/gemma_int2.py': 'model_executor/kernels/linear/mixed_precision/triton_w4a16.py',
};

type Overlay = keyof typeof TARGETS;
type RouterPins = Record<
	Overlay,
	{ stockSha256: string; overlaySha256: string; target: string }
> & {
	weightTracking: {
		required: Overlay[];
		configSha256: string;
		indexSha256?: string;
		referenceIndexSha256?: string;
	};
};

// Only configuration_laguna.py was present in the reviewed S/XS snapshots, not
// modeling_laguna.py. vLLM provides the model implementation in the image.
const LAGUNA_CONFIG: Record<string, string> = {
	'Laguna-S-2.1': '9446b4fca6f895bd0ed79d861f33447f8c231ba42b7c89cb4b4d25af3958c1fd',
	'Laguna-XS-2.1': '403780a055babd84007313d07c994006b900d91a5bb6d0dfeea352d18b7ec0ea',
	'Laguna-XS.2': '394db5679b9b92880f3170a55682b8924e9426e8961170128616bf9375536f52',
};
const QUANT_SUFFIX = /-(?:FP8|INT4)$/u;
const TEMPLATE = 'examples/tool_chat_template_gemma4.jinja';
const TEMPLATE_SHA256 = 'afdbb2abe3667ccde95cc2f86919f05370339399bab5f750950a4390523b8927';
const VLLM_COMMIT = '770a0d5eab903ce8c34f7fd24334cb190dabae94';

function description(required: Overlay[], trusted: boolean): string {
	switch (required.join(',')) {
		case 'router_flint.py':
			return 'Enables ROCm normalization and eager Triton attention for Flint. Requires BF16 weights and a BF16 KV cache.';
		case 'quantfix/gemma_scales.py,quantfix/gemma_int2.py':
			return 'Adds INT2 support for MI300X, preserves separate calibration scales for fused projections and installs the pinned Gemma 4 tool template.';
		case 'quantfix/laguna_int4.py':
			return 'Checks the router biases and reconstructs missing expert dimensions from packed tensors. This INT4 patch requires one GPU.';
		case 'router_laguna.py':
			return trusted
				? 'Loads and verifies the expert router biases.'
				: 'Loads and verifies the router biases and uses full attention across all 70 layers.';
		default:
			throw new Error(`Unsupported vLLM overlay set: ${required.join(', ')}`);
	}
}

export function routerSetup(spec: LaunchSpec): LaunchSetup {
	const { argv, settings } = spec.launch;
	const pins = settings.pins as RouterPins;
	const { required, configSha256, indexSha256, referenceIndexSha256 } = pins.weightTracking;
	const trusted = argv.includes('--trust-remote-code');
	let note = `Requires the patch utility. ${description(required, trusted)}`;
	let download = `download "$model" "$revision" '*.safetensors' '*.json' '*.jinja'`;
	const checks = [
		`${configSha256}  config.json`,
		`${indexSha256 ?? referenceIndexSha256}  model.safetensors.index.json`,
	];
	if (trusted) {
		const family = spec.model.checkpoint.split('/')[1].replace(QUANT_SUFFIX, '');
		if (!Object.hasOwn(LAGUNA_CONFIG, family)) {
			throw new Error(`Unreviewed remote code for ${spec.selection}`);
		}
		download += ' configuration_laguna.py';
		checks.push(`${LAGUNA_CONFIG[family]}  configuration_laguna.py`);
		note += ' Uses --trust-remote-code for the hash-checked Laguna configuration only.';
	}

	const prepare = [
		`(cd "$snapshot" && sha256sum --check <<< ${quote(checks.join('\n'))})`,
		asset('router/LICENSE.txt'),
	];
	const docker: string[] = [];
	for (const name of required) {
		const { stockSha256, overlaySha256, target } = pins[name];
		if (target !== `/usr/local/lib/python3.14/dist-packages/vllm/${TARGETS[name]}`) {
			throw new Error(`Unexpected vLLM mount for ${name}`);
		}
		const file = `router/${name.replace('quantfix/', '')}`;
		prepare.push(
			asset(`${file}.patch`),
			`docker run --rm --network=none --security-opt=no-new-privileges --entrypoint cat "$image" ${quote(target)} > ${file}`,
			`sha256sum --check <<< ${quote(`${stockSha256}  ${file}`)}`,
			`patch -s -f -F 0 ${file} < ${file}.patch`,
			`sha256sum --check <<< ${quote(`${overlaySha256}  ${file}`)}`
		);
		docker.push(`-v "$work/${file}:${target}:ro"`);
	}
	if (required.includes('quantfix/gemma_scales.py')) {
		prepare.push(
			'mkdir -p examples',
			`curl --proto '=https' -fsSL 'https://raw.githubusercontent.com/vllm-project/vllm/${VLLM_COMMIT}/${TEMPLATE}' -o ${TEMPLATE}`,
			`sha256sum --check <<< ${quote(`${TEMPLATE_SHA256}  ${TEMPLATE}`)}`
		);
		docker.push(`-v "$work/${TEMPLATE}:/app/${TEMPLATE}:ro"`);
	}
	return { note, download, prepare: prepare.join('\n'), docker };
}
