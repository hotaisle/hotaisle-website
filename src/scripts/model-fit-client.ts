import { initializeModelFit } from '@/scripts/model-fit.ts';

initializeModelFit(document);

// These side-effect imports patch DOM APIs only on browsers missing native support.
if (!('popover' in HTMLElement.prototype)) {
	await import('@oddbird/popover-polyfill');
}
if (!('interestForElement' in HTMLButtonElement.prototype)) {
	await import('interestfor');
}
