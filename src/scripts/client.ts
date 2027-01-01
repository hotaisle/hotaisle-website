import { initializeBlogImageModalScript } from '@/scripts/blog-image-modal.ts';
import { initializeCopyCommandScript } from '@/scripts/copy-command.ts';
import { initializeMachineStatusScript } from '@/scripts/machine-status.ts';
import { initializeMobileNavScript } from '@/scripts/mobile-nav.ts';
import { prepareRentalLinks } from '@/scripts/rental-attribution.ts';
import { initializeSearchScript } from '@/scripts/search.ts';
import { initializeSiteCounts } from '@/scripts/site-counts.ts';
import { initializeVideoModalScript } from '@/scripts/video-modal.ts';
import { initializeWebMcpScript } from '@/scripts/webmcp.ts';

const CLIENT_CONFIG_ID = 'hotaisle-client-config';
const POINTER_FOCUS = 'data-pointer-focus';
const MODIFIER_KEYS = new Set(['Shift', 'Alt', 'Control', 'Meta']);

interface ClientConfig {
	apiBasePath: string;
	enableWebSocket: boolean;
	searchIndexUrl: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null;

const readClientConfig = (): ClientConfig => {
	const configElement = document.querySelector(`#${CLIENT_CONFIG_ID}`);
	if (!(configElement instanceof HTMLScriptElement)) {
		throw new Error(`Missing client configuration element: #${CLIENT_CONFIG_ID}`);
	}

	const parsedConfig: unknown = JSON.parse(configElement.textContent ?? '');
	if (!isRecord(parsedConfig)) {
		throw new Error('Client configuration must be an object.');
	}

	const { apiBasePath, enableWebSocket, searchIndexUrl } = parsedConfig;
	if (
		typeof apiBasePath !== 'string' ||
		typeof enableWebSocket !== 'boolean' ||
		typeof searchIndexUrl !== 'string'
	) {
		throw new Error('Client configuration has an invalid shape.');
	}

	return { apiBasePath, enableWebSocket, searchIndexUrl };
};

// Chrome can start matching :focus-visible on a clicked control when Shift alone is pressed.
document.addEventListener('focusin', ({ target }) => {
	if (target instanceof Element && !target.matches(':focus-visible')) {
		target.setAttribute(POINTER_FOCUS, '');
	}
});
// Clicking a control again after keyboard navigation doesn't fire another focusin.
document.addEventListener(
	'pointerdown',
	({ target }) => {
		const active = document.activeElement;
		if (
			target instanceof Element &&
			active?.contains(target) &&
			active.matches(':focus-visible:not(input, textarea, [contenteditable])')
		) {
			active.setAttribute(POINTER_FOCUS, '');
		}
	},
	true
);
document.addEventListener('focusout', ({ target }) => {
	if (target instanceof Element) {
		target.removeAttribute(POINTER_FOCUS);
	}
});
document.addEventListener(
	'keydown',
	({ key, target }) => {
		if (target instanceof Element && !MODIFIER_KEYS.has(key)) {
			target.removeAttribute(POINTER_FOCUS);
		}
	},
	true
);
initializeBlogImageModalScript();
initializeVideoModalScript();
initializeCopyCommandScript();
initializeMobileNavScript();
void initializeWebMcpScript();
void prepareRentalLinks(document);
initializeSiteCounts(document);

try {
	const { apiBasePath, enableWebSocket, searchIndexUrl } = readClientConfig();
	initializeMachineStatusScript({ apiBasePath, enabled: enableWebSocket });
	initializeSearchScript({ searchIndexUrl });
} catch (error: unknown) {
	console.error('Unable to initialize configured client features.', error);
}
