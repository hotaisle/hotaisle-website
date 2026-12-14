import { rentalCampaign, VISIT_PATTERN } from '@/lib/rental-campaign.ts';

export interface AttributionBindings {
	ATTRIBUTION_LIMIT?: { limit: (options: { key: string }) => Promise<{ success: boolean }> };
	ATTRIBUTION_QUEUE?: { send: (body: unknown) => Promise<void> };
}
const BOT = /bot\b|crawler|spider|headlesschrome|preview|curl\/|wget\//iu;
const TABLET = /iPad|Tablet|Android(?!.*Mobile)/iu;
const MOBILE = /Mobile|iPhone|Android/iu;
const COUNTRY = /^[A-Z]{2}$/u;
const MAX_BODY_BYTES = 512;
const response = (status: number, body: string | null = null) =>
	new Response(body, {
		status,
		headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain' },
	});

async function readBoundedBody(request: Request): Promise<string | null> {
	if (!request.body) {
		return null;
	}
	const bytes = new Uint8Array(MAX_BODY_BYTES);
	let length = 0;
	for await (const chunk of request.body) {
		if (chunk.byteLength > MAX_BODY_BYTES - length) {
			return null;
		}
		bytes.set(chunk, length);
		length += chunk.byteLength;
	}
	return new TextDecoder().decode(bytes.subarray(0, length));
}

function device(agent: string) {
	if (!agent) {
		return 'unknown';
	}
	if (TABLET.test(agent)) {
		return 'tablet';
	}
	return MOBILE.test(agent) ? 'mobile' : 'desktop';
}

export async function handleRentalAttribution(request: Request, env?: AttributionBindings) {
	const h = request.headers;
	const { origin } = new URL(request.url);
	if (
		request.method !== 'POST' ||
		!['https://hotaisle.xyz', 'https://www.hotaisle.xyz'].includes(origin) ||
		h.get('Origin') !== origin ||
		!h.get('Content-Type')?.startsWith('application/x-www-form-urlencoded') ||
		!Number.isSafeInteger(Number(h.get('Content-Length'))) ||
		Number(h.get('Content-Length')) <= 0 ||
		Number(h.get('Content-Length')) > MAX_BODY_BYTES
	) {
		return response(400);
	}
	const agent = h.get('User-Agent') ?? '';
	if (h.get('Sec-GPC') === '1' || h.get('DNT') === '1' || BOT.test(agent)) {
		return response(204);
	}
	if (!(env?.ATTRIBUTION_QUEUE && env.ATTRIBUTION_LIMIT)) {
		return response(503);
	}
	try {
		const key = h.get('CF-Connecting-IP') ?? 'unknown';
		if (!(await env.ATTRIBUTION_LIMIT.limit({ key })).success) {
			return response(429);
		}
		const body = await readBoundedBody(request);
		if (body === null) {
			return response(413);
		}
		const fields = new URLSearchParams(body);
		const kind = fields.get('kind');
		const at = Date.now();
		if (kind === 'console_click') {
			const visit = fields.get('visit') ?? '';
			if (!VISIT_PATTERN.test(visit)) {
				return response(400);
			}
			await env.ATTRIBUTION_QUEUE.send({ v: 1, kind, visit, at });
			return response(204);
		}
		const campaign = rentalCampaign(fields);
		if (kind !== 'landing_view' || !campaign) {
			return response(400);
		}
		const country = (request as Request & { cf?: { country?: string } }).cf?.country ?? '';
		const visit = crypto.randomUUID().replaceAll('-', '');
		await env.ATTRIBUTION_QUEUE.send({
			v: 1,
			kind,
			visit,
			at,
			...campaign,
			country: COUNTRY.test(country) ? country : 'XX',
			device: device(agent),
		});
		return response(200, visit);
	} catch {
		return response(503);
	}
}
