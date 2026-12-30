import { cloudInitCatalog } from '@/lib/cloud-init-catalog.ts';
import { CLOUD_INIT_PATH } from '@/lib/fit-cloud-init.ts';
import { SITE_ORIGINS } from '@/lib/site-counts.ts';
import type { AttributionBindings } from '@/worker/rental-attribution.ts';

const MINUTE = 60_000;
const CLOUD_CONFIG = '#cloud-config';
const PREFETCH = /prefetch|prerender/iu;
let catalog: ReturnType<typeof cloudInitCatalog> | undefined;

// Only the deployed handler's bytes identify the file. Never accept a digest
// from a query parameter, a request header or the public metrics endpoint.
async function fingerprint(reply: Response) {
	const bytes = await reply.clone().arrayBuffer();
	if (new TextDecoder().decode(bytes.slice(0, CLOUD_CONFIG.length)) !== CLOUD_CONFIG) {
		return;
	}
	const hash = await crypto.subtle.digest('SHA-256', bytes);
	return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Run only after the existing handler has validated and served the configuration.
// Preserve template variants, but never retain user-supplied strings or settings.
function template(url: URL) {
	if (url.pathname !== CLOUD_INIT_PATH) {
		return { key: url.pathname, file: 'private' };
	}
	const params = url.searchParams;
	const recipe = params.get('recipe');
	const omp = params.get('omp') === '1';
	const key = recipe
		? `recipe:${recipe}`
		: `preset:${params.get('model')?.toLowerCase()}:${params.get('engine')}:${params.get('precision')}`;
	if (params.get('node') === '1') {
		return { key, file: omp ? 'node2_omp' : 'node2' };
	}
	return { key, file: omp ? 'omp' : 'standard' };
}

export async function countCloudInit(
	request: Request,
	url: URL,
	reply: Response,
	env?: AttributionBindings
) {
	try {
		if (
			!(env?.ATTRIBUTION_QUEUE && SITE_ORIGINS.includes(url.origin)) ||
			request.method !== 'GET' ||
			reply.status !== 200 ||
			!reply.body ||
			reply.headers.get('Content-Type')?.startsWith('text/html') ||
			PREFETCH.test(request.headers.get('Sec-Purpose') ?? '') ||
			PREFETCH.test(request.headers.get('Purpose') ?? '')
		) {
			return;
		}
		const { key, file } = template(url);
		catalog ??= cloudInitCatalog();
		if (!Object.hasOwn(catalog, key)) {
			return;
		}
		const at = Math.floor(Date.now() / MINUTE) * MINUTE;
		const sha256 = await fingerprint(reply);
		if (!sha256) {
			return;
		}
		// Command-line and provisioning clients load the same files as browsers.
		// A fresh receipt counts each GET while deduplicating queue redelivery.
		await env.ATTRIBUTION_QUEUE.send({
			v: 1,
			kind: 'cloud_init_count',
			action: 'yaml_load',
			file,
			sha256,
			...catalog[key],
			at,
			delivery: crypto.randomUUID(),
		});
	} catch {
		// Measurement must never delay or break delivery of a boot file.
	}
}
