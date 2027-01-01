import { readFileSync } from 'node:fs';
import type { LaunchSetup, LaunchSpec } from './experimental_launch.ts';
import { asset, quote } from './experimental_launch.ts';

interface Example {
	endpoint:
		| '/v1/audio/speech'
		| '/v1/images/generations'
		| '/v1/images/edits'
		| '/v1/videos/sync';
	fields: Record<string, unknown>;
	reference?: 'special.wav' | 'omni-source.png';
}

type Files = Record<string, [number, string]>;
interface Snapshot {
	files: Files;
	revision: string;
	source?: string;
}
interface Model extends Snapshot {
	auxiliary?: string[];
	example: Example;
	image: string;
	mossConfig?: string;
	vae?: { components: string[]; sources: Files };
	view?: { config?: object; mounts?: Record<string, string>; supplement?: Files };
}
interface Overlay {
	name: string;
	overlaySha256: string;
	stockSha256: string;
	target: string;
}

// The video checkpoint and the image model's encoder share a revision but not
// an inventory. Keep auxiliary snapshots separate from primary snapshots.
const lock: { models: Record<string, Model>; auxiliary: Record<string, Snapshot> } = JSON.parse(
	readFileSync('public/assets/will-it-fit/experiments/omni/snapshots.json', 'utf8')
);
const app = '/app/vllm-omni';
const codec = 'OpenMOSS-Team/MOSS-Audio-Tokenizer';
const repository = (model: string) => `hub/models--${model.replace('/', '--')}`;
const snapshot = (model: string, revision = lock.auxiliary[model].revision) =>
	`${repository(model)}/snapshots/${revision}`;
const int8Commit = '862d35130c4c732492b9e26977edfd3846f94974';

function qwenPatch(overlay: Overlay, audit: boolean) {
	const { name, target, stockSha256, overlaySha256 } = overlay;
	const path = audit
		? 'diffusion/models/qwen_image/pipeline_qwen_image.py'
		: 'quantization/int8_config.py';
	if (
		name !== (audit ? 'qwen-audit' : '10708-rocm-int8') ||
		target !== `${app}/vllm_omni/${path}`
	) {
		throw new Error(`Unreviewed Omni overlay: ${name}`);
	}
	const file = `omni/${name}.py`;
	const source = `https://raw.githubusercontent.com/vllm-project/vllm-omni/${int8Commit}/vllm_omni/${path}`;
	return [
		`docker run --rm --network=none --security-opt=no-new-privileges --entrypoint cat "$image" ${quote(target)} > ${file}`,
		`sha256sum --check <<< ${quote(`${stockSha256}  ${file}`)}`,
		audit
			? `${asset('omni/qwen-audit.patch')}\npatch -s -f -F 0 ${file} < omni/qwen-audit.patch`
			: `curl -q --proto '=https' -fsS ${quote(source)} -o ${file}`,
		`sha256sum --check <<< ${quote(`${overlaySha256}  ${file}`)}`,
	].join('\n');
}

function sample({ endpoint, fields, reference }: Example, port: number) {
	const ext = {
		'/v1/audio/speech': 'wav',
		'/v1/videos/sync': 'mp4',
		'/v1/images/edits': 'png',
		'/v1/images/generations': 'png',
	}[endpoint];
	const edit = endpoint === '/v1/images/edits';
	const lines = ['(', 'set -euo pipefail', 'work=$(mktemp -d)', `trap 'rm -rf -- "$work"' EXIT`];
	if (reference) {
		lines.push(asset(`omni/${reference}`));
	}
	const args = [`curl -q -fsS --noproxy '*' --connect-timeout 5 --max-time 1860`];
	if (ext === 'mp4' || edit) {
		for (const [name, value] of Object.entries(fields)) {
			args.push(`--form-string ${quote(`${name}=${value}`)}`);
		}
		if (edit) {
			args.push('--form "image=@$work/omni/omni-source.png;type=image/png"');
		}
	} else {
		args.push(`-H 'Content-Type: application/json'`);
		const body = JSON.stringify(fields);
		if (reference) {
			// Keep the long inline WAV out of argv. MOSS checks these exact bytes.
			const prefix = `${body.slice(0, -1)},"ref_audio":"data:audio/wav;base64,`;
			lines.push(
				`printf '%s' ${quote(prefix)} > "$work/body"`,
				`base64 < "$work/omni/special.wav" | tr -d '\\r\\n' >> "$work/body"`,
				`printf '%s' '"}' >> "$work/body"`
			);
			args.push('--data-binary "@$work/body"');
		} else {
			args.push(`--data-binary ${quote(body)}`);
		}
	}
	args.push(`-o "$work/result" http://127.0.0.1:${port}${endpoint}`);
	lines.push(args.join(' \\\n  '));
	if (ext === 'png') {
		lines.push(
			`jq -er '.data[0].b64_json | select(type == "string" and length > 0)' "$work/result" | base64 -d > "$work/sample"`
		);
	} else {
		lines.push('mv "$work/result" "$work/sample"');
	}
	lines.push(
		'test -s "$work/sample"',
		`output=$(mktemp -d ./omni-XXXXXXXX)/sample.${ext}`,
		'mv "$work/sample" "$output"',
		`printf 'Saved %s\\n' "$output"`,
		')'
	);
	return {
		check: lines.join('\n'),
		label: ext === 'png' ? 'PNG (requires jq)' : ext.toUpperCase(),
	};
}

function guidance(spec: LaunchSpec, model: Model) {
	const { checkpoint } = spec.model;
	const { argv, environment } = spec.launch;
	if (model.mossConfig) {
		let prompt = 'Only the supplied synthetic WAV is accepted as a reference.';
		if (!model.example.reference) {
			prompt = checkpoint.endsWith('SoundEffect')
				? 'Use ambient_sound and an empty input.'
				: 'Use instructions to describe the voice.';
		}
		return `The stage enables code trust. A native MOSS adapter mounts the separate codec and disables publisher auto-dispatch. ${prompt}`;
	}
	if (checkpoint.startsWith('Qwen/Qwen3-TTS-')) {
		return `The ${model.example.fields.task_type} stage enables code trust, but no Hub scripts are fetched.${model.example.reference ? ' Base requires matching reference audio and text.' : ''}`;
	}
	switch (checkpoint) {
		case 'MiniMaxAI/MiniMax-H3':
			return 'Four GPUs on one host. Loads only the reviewed FL2VA video and audio decoder code over the frozen snapshot. The sample requests four seconds of video with audio.';
		case 'MiniMaxAI/MiniMax-H3-Image':
			return argv.includes('--diffusion-offload-config')
				? 'Layer offload for the transformer and separate H3 text encoder requires substantial host RAM.'
				: 'Uses four GPUs on one host and downloads the separate H3 text encoder.';
		case 'IFM/PAN2':
			return 'Installs pinned PAN2 and CLIP modules and both safety models. Text and video guardrails stay enabled. Send a structured JSON caption as a multipart field.';
		case 'zai-org/GLM-TTS':
			return 'Adds a reviewed tokenizer, vocoder, CosyVoice frontend and three pinned wheels. Uses matching reference audio and text.';
		case 'IndexTeam/IndexTTS-2.5':
			return 'Mounts extra speech weights, four auxiliary models and three pinned wheels. MaskGCT is noncommercial (CC BY-NC 4.0). Supply reference audio.';
		case 'bosonai/higgs-audio-v3-tts-4b':
			return 'Uses the renamed Higgs checkpoint and separate v2 tokenizer. Code trust is enabled, but no Hub scripts are fetched.';
		case 'openbmb/VoxCPM2':
			return 'Adds a reviewed tokenizer module and audio VAE in a read-only model directory.';
		case 'mistralai/Voxtral-4B-TTS-2603':
			return 'Noncommercial (CC BY-NC 4.0). Mounts all 20 voice embeddings; the sample uses casual_female. The stage enables code trust but fetches no Hub scripts.';
		case 'meituan-longcat/LongCat-Image-Edit':
			return 'Upload a PNG as a multipart image field. The example edits a synthetic blue square.';
		case 'fishaudio/s2-pro':
		case 'zai-org/GLM-Image':
			return 'Code trust is enabled, but no Hub scripts are fetched.';
		case 'Qwen/Qwen-Image':
			if (environment.HA_QWEN_EXPECT) {
				const mode =
					environment.HA_QWEN_EXPECT === 'int8'
						? 'Adds the pinned ROCm INT8 fix.'
						: 'FP8 excludes the image MLPs, which stay in BF16.';
				return `Requires patch. ${mode} Checks all 60 transformer blocks on the first request.`;
			}
			return '';
		case 'Qwen/Qwen-Image-2.1':
			return argv.includes('--diffusion-quantization-config')
				? 'Quantizes the full checkpoint at startup, excluding image MLPs from FP8.'
				: '';
		default:
			return '';
	}
}

function reviewedModel(spec: LaunchSpec) {
	const { checkpoint, revision } = spec.model;
	const { argv, environment, settings } = spec.launch;
	const model = lock.models[checkpoint];
	const cache = settings.cache as { repository?: string; revision: string };
	if (
		!model ||
		model.revision !== revision ||
		model.image !== spec.engine.image ||
		cache.revision !== revision ||
		(cache.repository ?? checkpoint) !== (model.source ?? checkpoint) ||
		settings.workdir !== app ||
		environment.HF_HOME !== '/models' ||
		environment.HF_HUB_OFFLINE !== '1' ||
		environment.TORCH_FORCE_WEIGHTS_ONLY_LOAD !== '1' ||
		argv[2] !== (model.vae ? './MiniMax-H3' : checkpoint)
	) {
		throw new Error(`Unreviewed Omni launch: ${spec.selection}`);
	}
	const auxiliary = settings.auxiliary as { checkpoint: string; revision: string }[] | undefined;
	const names = model.auxiliary ?? [];
	if (
		(auxiliary?.length ?? 0) !== names.length ||
		names.some(
			(name, i) =>
				auxiliary?.[i].checkpoint !== name ||
				auxiliary[i].revision !== lock.auxiliary[name].revision
		)
	) {
		throw new Error(`Unexpected Omni auxiliary models: ${spec.selection}`);
	}
	return model;
}

export function omniSetup(spec: LaunchSpec): LaunchSetup {
	const model = reviewedModel(spec);
	const { checkpoint, revision } = spec.model;
	const { argv, settings } = spec.launch;
	const port = argv.includes('--port') ? Number(argv[argv.indexOf('--port') + 1]) : 8000;
	const { check, label } = sample(model.example, port);
	const download = [asset('omni/prepare.py'), asset('omni/snapshots.json')];
	const docker: string[] = [];
	const env: Record<string, string> = {};
	const dependencies = model.auxiliary ?? [];
	const targets = [checkpoint, ...dependencies].map((name) => `/models/${repository(name)}`);
	const mount = (source: string, target: string) => {
		targets.push(target);
		docker.push(`-v "${source}:${target}:ro"`);
	};
	const base = snapshot(checkpoint, revision);
	if (model.view) {
		const dir = `${app}/${checkpoint}`;
		mount('$cache/omni/view', dir);
		for (const [folder, name] of Object.entries(model.view.mounts ?? {})) {
			mount(`$cache/${snapshot(name)}`, `${dir}/${folder}`);
		}
		if (model.view.config) {
			mount('$cache/omni/tts', '/opt/tts');
			env.XDG_CACHE_HOME = '/tmp/ha-tts-cache';
		}
	}
	if (model.mossConfig) {
		// The successful replays all used the same reviewed adapter, including
		// the three selections whose original launches predated its final hash.
		download.push(asset('omni/LICENSE'), asset('omni/moss_tts.py'));
		mount('$cache/omni/moss-config.json', `/models/${base}/config.json`);
		mount(
			'$work/omni/moss_tts.py',
			`${app}/vllm_omni/entrypoints/openai/tts_adapters/moss_tts.py`
		);
		mount(`$cache/${base}`, '/opt/moss_text');
		mount(`$cache/${snapshot(codec)}`, '/opt/moss_codec');
	}
	if (model.vae) {
		const dir = `${app}/MiniMax-H3`;
		mount(`$cache/${base}`, dir);
		for (const component of model.vae.components) {
			mount(`$cache/omni/vae/${component}`, `${dir}/${component}`);
		}
	}
	if (checkpoint === 'IFM/PAN2') {
		mount('$cache/omni/panguard', '/opt/panguard');
	}
	const pins = settings.pins as { qwenOverlays?: Overlay[] } | undefined;
	if (pins?.qwenOverlays) {
		download.push(asset('omni/LICENSE'));
		for (const [i, overlay] of pins.qwenOverlays.entries()) {
			download.push(qwenPatch(overlay, i === 0));
			mount(`$work/omni/${overlay.name}.py`, overlay.target);
		}
		env.PYTHONPYCACHEPREFIX = '/tmp/qwen-bytecode';
	}
	const mounts = settings.mounts as { target: string; readOnly: boolean }[];
	if (
		mounts.length !== targets.length ||
		mounts.some((m, i) => !m.readOnly || m.target !== targets[i])
	) {
		throw new Error(`Unexpected Omni mounts: ${spec.selection}`);
	}
	download.push(`docker run --rm --user "$(id -u):$(id -g)" --cap-drop=ALL --security-opt=no-new-privileges \\
  -v "$cache:/models" -v "$work:/setup:ro" --entrypoint python3 "$image" \\
  -I -S /setup/omni/prepare.py ${quote(checkpoint)} "$model" "$revision" "$image"`);
	const inventories = [
		model.files,
		model.view?.supplement,
		model.vae?.sources,
		...dependencies.map((name) => lock.auxiliary[name].files),
	];
	const bytes = inventories.reduce(
		(sum, files) => sum + Object.values(files ?? {}).reduce((n, [size]) => n + size, 0),
		0
	);
	const note = [
		guidance(spec, model),
		`Allow ${Math.ceil(bytes / 2 ** 30)} GiB for model files plus image and scratch space.`,
		`The check saves a sample ${label} in a new local folder.`,
	]
		.filter(Boolean)
		.join(' ');
	// The pinned Omni stage configs can opt into code trust without a CLI
	// flag. All four speech views did so, as did these other speech models.
	const trustRemoteCode =
		argv.includes('--trust-remote-code') ||
		!!model.view ||
		!!model.mossConfig ||
		checkpoint.startsWith('Qwen/Qwen3-TTS-') ||
		checkpoint === 'fishaudio/s2-pro';
	return {
		note,
		download: download.join('\n'),
		docker,
		environment: env,
		port,
		check,
		trustRemoteCode,
	};
}
