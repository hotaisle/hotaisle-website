import revisions from '@/data/recipes/revisions.json';
import { MODEL_REVISION, presetModel } from '@/lib/fit-models.ts';

const IMAGE_DIGEST = /@sha256:[0-9a-f]{64}$/u;
export const MODEL_CACHE = `-v "\${HF_CACHE:-hotaisle-models}:/models" -e HF_HOME=/models`;
export const LINE = ' \\\n  ';

export interface ContainerOptions {
	hostIpc: boolean;
	setup?: string;
}

export function singleQuote(value: string) {
	return `'${value.replaceAll("'", "'\\''")}'`;
}

export function hasKey<T extends object>(catalog: T, key: string): key is keyof T & string {
	return Object.hasOwn(catalog, key);
}

export function pinnedRevision(checkpoint: string) {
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

// Only distributed ranks need host networking. They bind their API to loopback.
export function dockerRun(port: number | null, hostIpc = false) {
	const network = port === null ? '--network host' : `-p 127.0.0.1:${port}:${port}`;
	const memory = hostIpc ? '--ipc host --ulimit memlock=-1:-1' : '--shm-size=16g';
	return [
		'docker run --rm --device=/dev/kfd --device=/dev/dri --group-add video',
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
	const entrypoint = options?.setup
		? `--entrypoint python3 ${image}${LINE}-c ${singleQuote(options.setup)}${LINE}${program}`
		: `--entrypoint ${program} ${image}`;
	const docker = dockerRun(port, options?.hostIpc);
	// The patched checkpoints need hundreds of GB outside the disposable container.
	const run = options?.setup ? `${docker}${LINE}${MODEL_CACHE}` : docker;
	return [run, ...env, entrypoint].join(LINE);
}
