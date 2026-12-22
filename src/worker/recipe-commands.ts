import revisions from '@/data/recipes/revisions.json';
import { MODEL_REVISION, presetModel } from '@/lib/fit-models.ts';

const IMAGE_DIGEST = /@sha256:[0-9a-f]{64}$/u;
export const LINE = ' \\\n  ';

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
export function dockerRun(port: number | null) {
	const network = port === null ? '--network host' : `-p 127.0.0.1:${port}:${port}`;
	return [
		'docker run --rm --device=/dev/kfd --device=/dev/dri --group-add video',
		`--shm-size=16g ${network}`,
	].join(LINE);
}

export function checkModels(port: number) {
	return `curl --fail --connect-timeout 5 --max-time 15 http://127.0.0.1:${port}/v1/models`;
}
