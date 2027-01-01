import revisions from '@/data/recipes/revisions.json';
import { MODEL_REVISION, presetModel } from '@/lib/fit-models.ts';
import { ggufVariant } from '@/lib/step-gguf.ts';

const IMAGE_DIGEST = /@sha256:[0-9a-f]{64}$/u;
export const HF_HOME = '-e HF_HOME=/models';
export const MODEL_CACHE = `-v "\${HF_CACHE:-hotaisle-models}:/models" ${HF_HOME}`;
export const LINE = ' \\\n  ';

export interface ContainerOptions {
	build?: { source: string; steps: string[] };
	hostIpc: boolean;
	isolatedSetup?: boolean;
	privateSnapshot?: boolean;
	setup?: string;
}

export function singleQuote(value: string) {
	return `'${value.replaceAll("'", "'\\''")}'`;
}

export function hasKey<T extends object>(catalog: T, key: string): key is keyof T & string {
	return Object.hasOwn(catalog, key);
}

export function pinnedRevision(checkpoint: string) {
	const gguf = ggufVariant(checkpoint);
	if (gguf && 'file' in gguf) {
		return gguf.revision;
	}
	const revision = hasKey(revisions, checkpoint)
		? revisions[checkpoint]
		: presetModel(checkpoint)?.revision;
	if (!(revision && MODEL_REVISION.test(revision))) {
		throw new Error(`Missing pinned revision for ${checkpoint}`);
	}
	return revision;
}

export function pinnedImage(image: string) {
	if (!IMAGE_DIGEST.test(image)) {
		throw new Error(`Missing image digest for ${image}`);
	}
	return image;
}

// Distributed ranks and disaggregated workers need host networking.
export function dockerRun(port: number | null, options?: ContainerOptions) {
	const network = port === null ? '--network host' : `-p 127.0.0.1:${port}:${port}`;
	const memory = options?.hostIpc ? '--ipc host --ulimit memlock=-1:-1' : '--shm-size=16g';
	const dri = options?.privateSnapshot ? '/dev/dri/renderD128' : '/dev/dri';
	return [
		`docker run --rm --device=/dev/kfd --device=${dri} --group-add video`,
		`${memory} ${network}`,
	].join(LINE);
}

// Only reviewed examples supply container options, never third-party recipe JSON.
export function dockerPrefix(
	image: string,
	port: number | null,
	env: string[],
	program: 'python3' | 'vllm',
	options?: ContainerOptions
) {
	const build = options?.build;
	const target = build ? '"$image"' : image;
	const isolated = options?.privateSnapshot || options?.isolatedSetup;
	const python = isolated ? '-I -B -S -c' : '-c';
	const entrypoint = options?.setup
		? `--entrypoint python3 ${target}${LINE}${python} ${singleQuote(options.setup)}${LINE}${program}`
		: `--entrypoint ${program} ${target}`;
	const docker = dockerRun(port, options);
	// A reviewed local tokenizer must not see shared weights, modules or Hub credentials.
	const cache = options?.privateSnapshot ? HF_HOME : MODEL_CACHE;
	const security = isolated ? '--security-opt=no-new-privileges --ulimit memlock=-1:-1 ' : '';
	const run = options ? `${docker}${LINE}${security}${cache}` : docker;
	const launch = [run, ...env, entrypoint].join(LINE);
	if (!build) {
		return launch;
	}
	// Capture the built image ID rather than running a mutable local tag.
	return [
		"image=$(docker build --network=none --quiet - <<'DOCKERFILE'",
		`FROM ${pinnedImage(build.source)} AS upstream`,
		`FROM ${image}`,
		...build.steps,
		'DOCKERFILE',
		') &&',
		launch,
	].join('\n');
}
