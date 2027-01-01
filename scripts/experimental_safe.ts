import launchers from '@/data/recipes/launchers.json';
import type { LaunchSetup, LaunchSpec } from './experimental_launch.ts';
import { asset, quote } from './experimental_launch.ts';
import { fingerprint } from './recipe_history_store.ts';

// Bind each review to the entire effective launch, including cache, mounts, patch
// provenance and numerical evidence. A new image or even a flag change needs review.
const GLM_VLLM =
	'Uses the vLLM 0.36.0 Rust frontend, shared-expert fusion, prefix caching and prompt-token details without remote code.';
const GLM_WARNING =
	'Requires 8 MI300X GPUs (TP8). Stock AITER caused GPU faults. Never omit the verified 16-token flat-kernel table or change the image.';
const reviews: Record<string, { digest: string; note: string }> = {
	'vllm-zai-org-glm-5-fp8': {
		digest: '29f7c9dc4ebe3d45e87c7f5c391b3c6fbc74a1ae07949c6777f2571c41e132ee',
		note: GLM_VLLM,
	},
	'vllm-zai-org-glm-5.1-fp8': {
		digest: '897d71b2003f36a5eecafbddc2e54867a60f6db202124498d4e0b645c3dd2d63',
		note: GLM_VLLM,
	},
	'vllm-zai-org-glm-5.3-default': {
		digest: '4df4e552346d7a87acee9c1dbd952868250be07d45a28cc1566bf1353b90b2a6',
		note: 'Uses vLLM 0.36.0 with the Rust frontend, glm5_next tokenizer, FP8 E4M3 KV cache and tracked weights-only loading. Online tuning is off. Stops on unexpected MoE dispatch or fallback.',
	},
	'sglang-glm-5-1-fp8': {
		digest: '58520423e1490ba01c5774abe21c74dcf2fac7d8e26c427bfebaeacbadd0dfcc',
		note: 'Uses SGLang 1.0.1 with TileLang DSA and EAGLE speculation, without custom all-reduce or remote code.',
	},
	'sglang-glm-5-3': {
		digest: 'ae0861fca4274a198a066f348644c19b214a3b6a3d8b888921159446156a807e',
		note: 'Uses the pinned SGLang 0.5.20 development image with TileLang DSA, 32K prefill chunks and up to 80 requests, without remote code.',
	},
	'sglang-ling-3-1-flash': {
		digest: '304501aad4e6e13ceb26a6057b4a7ba726bec45ccb58ce6a46919294df6ea400',
		note: launchers['sglang-ling-3-1-flash'].guide.note,
	},
	'sglang-minimax-m3-mxfp8': {
		digest: 'a6d645c81dfacf8c467782696be0f43fb66775f16749538418c28348c294384b',
		note: launchers['sglang-minimax-m3-mxfp8'].guide.note,
	},
};

interface GridPins {
	glm53Safe?: { rustSha256: string };
	grid: { mode: string; binary: string; target: string; parity: string };
	numerical: {
		mode: string;
		resultsSha256: string;
		moduleSha256: string;
		measurements: { m: number; passed: boolean; diff: number; worst: number }[];
	};
}

interface LingPins {
	sglangOverlay: {
		changes: Record<
			string,
			{
				patch_sha256: string;
				files: Record<string, { base_sha256: string; patched_sha256: string }>;
			}
		>;
	};
}

interface DecoderPins {
	m3Decoder: { site: string; wheelSha256: string; installedSha256: string };
}

const mount = (file: string, target: string) =>
	`--mount "type=bind,src=$work/safe/${file},dst=${target},readonly"`;
const checksum = (file: string, sha: string) =>
	`printf '%s  %s\\n' ${sha} "${file}" | sha256sum --check --status`;

function glm({ grid, numerical, glm53Safe }: GridPins) {
	const { measurements } = numerical;
	if (
		grid.mode !== numerical.mode ||
		grid.parity !== numerical.resultsSha256 ||
		measurements.length !== 10 ||
		!measurements.every((v, i) => v.m === 8 + i && v.passed && v.diff < 0.01 && v.worst < 0.05)
	) {
		throw new Error('Missing or mismatched GLM flat-kernel numerical proof');
	}
	const prepare = [
		'# ROCm/aiter (MIT): replace the 16-token emsort selection with the tested flat kernel.',
		asset('safe/LICENSE-aiter'),
		asset('safe/flat.csv'),
		checksum('$work/safe/flat.csv', grid.binary),
	];
	if (grid.mode === 'flat') {
		prepare.push(asset('safe/vllm.json'));
	}
	if (glm53Safe) {
		prepare.push(asset('safe/monitor.py'), asset('safe/dispatch.json'));
	}
	return {
		prepare,
		docker: [mount('flat.csv', grid.target)],
		code: [],
		guard: {
			kind: 'glm',
			table: grid.target,
			digest: grid.binary,
			module: numerical.moduleSha256,
			vllm: grid.mode === 'flat',
			monitor: Boolean(glm53Safe),
		},
	};
}

function ling({ sglangOverlay: { changes } }: LingPins) {
	const prepare = [
		'# SGLang Team (Apache-2.0): PRs 60656 and 60887 adapted to the pinned 1.0.1 source.',
		asset('safe/LICENSE-sglang'),
		'(',
		'cid=$(docker create --network=none --pull=never --entrypoint=/bin/true "$image")',
		`trap 'docker rm -v "$cid" >/dev/null' EXIT`,
		'mkdir "$work/safe/overlay"',
		'cd "$work/safe/overlay"',
	];
	const files: Record<string, string> = {};
	const docker: string[] = [];
	for (const [id, change] of Object.entries(changes)) {
		const patch = `$work/safe/${id}.patch`;
		prepare.push(asset(`safe/${id}.patch`), checksum(patch, change.patch_sha256));
		for (const [name, { base_sha256, patched_sha256 }] of Object.entries(change.files)) {
			const target = `/sgl-workspace/sglang/${name}`;
			prepare.push(
				`mkdir -p ${quote(name.slice(0, name.lastIndexOf('/')))}`,
				`docker cp "$cid:${target}" ${quote(name)}`,
				checksum(name, base_sha256)
			);
			files[target] = patched_sha256;
			docker.push(mount(`overlay/${name}`, target));
		}
		prepare.push(`patch --batch --forward --fuzz=0 -p1 -i "${patch}"`);
		for (const [name, file] of Object.entries(change.files)) {
			prepare.push(checksum(name, file.patched_sha256));
		}
	}
	prepare.push(')');
	return {
		prepare,
		docker,
		code: ['configuration_bailing_moe_v3.py'],
		guard: { kind: 'ling', files },
	};
}

function miniMax({ m3Decoder: { site, wheelSha256, installedSha256 } }: DecoderPins) {
	const wheel =
		'https://files.pythonhosted.org/packages/df/56/c32c85e48a691aafd037902d9333bbbf870650c1fa32d6057e23eb2f24a9/decord2-3.4.0-cp312-cp312-manylinux_2_28_x86_64.whl';
	return {
		prepare: [
			asset('safe/decord2.json'),
			asset('safe/decode.py'),
			`curl --fail --silent --show-error --proto '=https' -o "$work/safe/decoder.whl" ${quote(wheel)}`,
			checksum('$work/safe/decoder.whl', wheelSha256),
			'mkdir "$work/safe/decoder"',
			`docker run --rm --network=none --pull=never --security-opt=no-new-privileges --user "$(id -u):$(id -g)" \\
  -v "$work/safe:/safe:ro" -v "$work/safe/decoder:/decoder" --entrypoint python3 "$image" \\
  -I -B /safe/decode.py ${wheelSha256} ${installedSha256}`,
		],
		docker: ['decord', 'decord2.libs'].map((name) =>
			mount(`decoder/${name}`, `${site}/${name}`)
		),
		code: [
			'configuration_minimax_m3_vl.py',
			'image_processor.py',
			'processing_minimax.py',
			'video_processor.py',
		],
		guard: { kind: 'minimax', site, installedSha256 },
	};
}

function overlay(selection: string, pins: unknown) {
	switch (selection) {
		case 'sglang-minimax-m3-mxfp8':
			return miniMax(pins as DecoderPins);
		case 'sglang-ling-3-1-flash':
			return ling(pins as LingPins);
		default:
			return glm(pins as GridPins);
	}
}

export function safeSetup(spec: LaunchSpec): LaunchSetup {
	const {
		selection,
		engine: { id, image, version },
		model: { checkpoint, revision },
		accelerator: { count },
		launch: { argv, environment, settings },
	} = spec;
	const review = reviews[selection];
	if (
		!review ||
		review.digest !==
			fingerprint([
				selection,
				id,
				image,
				version,
				checkpoint,
				revision,
				count,
				argv,
				environment,
				settings,
			])
	) {
		throw new Error(`No matching safety review for ${selection}`);
	}
	const { prepare, docker, code, guard } = overlay(selection, settings.pins);
	const policy = JSON.stringify({
		...guard,
		checkpoint,
		revision,
		count,
		env: Object.keys(environment),
		command: fingerprint([argv, environment]),
	});
	const allow = ['*.safetensors', '*.json', '*.jinja', '*.txt', ...code];
	return {
		note: guard.kind === 'glm' ? `${GLM_WARNING} ${review.note}` : review.note,
		download: `[[ "$image" == ${quote(image)} ]]\ndownload "$model" "$revision" ${allow.map(quote).join(' ')}`,
		prepare: [asset('safe/guard.py'), asset(`safe/${revision}.json`), ...prepare].join('\n'),
		docker,
		argv: ['python3', '-I', '-B', '/setup/safe/guard.py', policy, ...argv],
	};
}
