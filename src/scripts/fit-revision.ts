import type { RevisionSource } from '@/lib/fit-history.ts';
import { checkpointUrl } from '@/lib/recipe-memory.ts';

const REPOSITORY = /^[\w-]+\/[\w-][\w.-]*$/u;
const PINNED_REVISION = /^[\da-f]{7,64}$/iu;

export function appendRevision(
	target: HTMLElement,
	{ checkpoint, revision, modelScope }: RevisionSource,
	compact = false
) {
	if (!(REPOSITORY.test(checkpoint) && PINNED_REVISION.test(revision))) {
		target.append(revision);
		return;
	}
	const link = target.ownerDocument.createElement('a');
	link.className =
		'inline-block max-w-[14ch] truncate align-bottom font-mono text-sm underline underline-offset-4 hover:text-hot-orange-contrast @md:max-w-none';
	link.title = revision;
	link.href = modelScope
		? `https://modelscope.cn/models/${checkpoint}/files?Revision=${revision}`
		: `${checkpointUrl(checkpoint)}/tree/${revision}`;
	link.target = '_blank';
	link.rel = 'noopener';
	link.textContent = compact ? revision.slice(0, 10) : revision;
	link.setAttribute('aria-label', `${checkpoint} revision ${revision} (opens in a new tab)`);
	target.append(link);
}
