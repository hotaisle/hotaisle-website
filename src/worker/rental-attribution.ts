import { FIT_ACTIONS, FIT_COUNTERS, RECIPE_COUNTERS } from '@/lib/fit-analytics.ts';
import { recipeMetrics } from '@/lib/recipe-metrics.ts';
import { rentalCampaign, VISIT_PATTERN } from '@/lib/rental-campaign.ts';
import { METRICS_PATH, SITE_COUNTERS } from '@/lib/site-counts.ts';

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

function fitAction(fields: URLSearchParams) {
	const visit = fields.get('visit') ?? '';
	const placement = fields.get('placement');
	const first = fields.get('start') === '1';
	const action = FIT_ACTIONS.find((value) => value === fields.get('action'));
	if (
		fields.size !== (first ? 5 : 4) ||
		!VISIT_PATTERN.test(visit) ||
		!(placement === 'homepage' || placement === 'standalone') ||
		!action
	) {
		return null;
	}
	return { visit, placement, action, ...(first ? { start: crypto.randomUUID() } : {}) };
}

interface AttributionRequest extends Request {
	cf?: {
		country?: string;
		verifiedBotCategory?: string;
		botManagement?: { verifiedBot?: boolean };
	};
}

// Some verified crawlers execute the calculator with a normal mobile browser UA.
// Read the edge's classification only, never a caller-supplied bot header.
function automated({ cf, headers }: AttributionRequest) {
	return Boolean(
		cf?.verifiedBotCategory?.trim() ||
			cf?.botManagement?.verifiedBot ||
			BOT.test(headers.get('User-Agent') ?? '')
	);
}

function excluded(request: Request) {
	const h = request.headers;
	return h.get('Sec-GPC') === '1' || h.get('DNT') === '1' || automated(request);
}

function validRequest(request: Request) {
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
		return false;
	}
	return true;
}

// A separate, identifier-free tally for all page activity. Never accept any
// attribution or opt-out fields, even on a browser with storage enabled.
function counterValues(fields: URLSearchParams) {
	const placement = fields.get('placement');
	if (fields.has('recipe')) {
		const recipe = recipeMetrics.get(fields.get('recipe') ?? '');
		const action = RECIPE_COUNTERS.find((key) => key === fields.get('action'));
		const valid =
			placement === 'homepage' ||
			placement === 'standalone' ||
			(placement === 'site' && action === 'search');
		if (fields.size !== 3 || !recipe || !action || !valid) {
			return null;
		}
		return { kind: 'recipe_count', placement, action, ...recipe };
	}
	const metrics = fields.getAll('metric');
	if (
		fields.size !== 1 + metrics.length ||
		!metrics.length ||
		new Set(metrics).size !== metrics.length
	) {
		return null;
	}
	if (
		placement === 'site' &&
		metrics.length <= 2 &&
		metrics.every((metric) => SITE_COUNTERS.some((key) => key === metric))
	) {
		return { placement, metrics, kind: 'site_count' };
	}
	if (
		(placement === 'homepage' || placement === 'standalone') &&
		metrics.length <= 8 &&
		metrics.every((metric) => FIT_COUNTERS.some((key) => key === metric))
	) {
		return { placement, metrics, kind: 'fit_count', rentAvailable: true };
	}
	return null;
}

// Only the inquiry handler can record an accepted message. Keep the request
// and email receipt out of the queue. A metric failure cannot change the response.
export async function countAcceptedInquiry(
	env: AttributionBindings | undefined,
	investor: boolean
) {
	try {
		const minute = 60_000;
		await env?.ATTRIBUTION_QUEUE?.send({
			v: 1,
			kind: 'site_count',
			placement: 'site',
			delivery: crypto.randomUUID(),
			at: Math.floor(Date.now() / minute) * minute,
			metrics: [investor ? 'investor_accepted' : 'contact_accepted'],
		});
	} catch {
		// Delivery already succeeded.
	}
}

export async function handlePageCounts(request: Request, env?: AttributionBindings) {
	const url = new URL(request.url);
	const h = request.headers;
	if (
		!validRequest(request) ||
		url.pathname !== METRICS_PATH ||
		url.search ||
		h.has('Cookie') ||
		h.has('Referer') ||
		h.has('Authorization')
	) {
		return response(400);
	}
	if (automated(request)) {
		return response(204);
	}
	if (!(env?.ATTRIBUTION_QUEUE && env.ATTRIBUTION_LIMIT)) {
		return response(503);
	}
	try {
		// Use the edge limiter only. No IP, user agent, campaign, or visit enters a counter.
		const key = `page-count:${h.get('CF-Connecting-IP') ?? 'unknown'}`;
		if (!(await env.ATTRIBUTION_LIMIT.limit({ key })).success) {
			return response(429);
		}
		const body = await readBoundedBody(request);
		if (body === null) {
			return response(413);
		}
		const counts = counterValues(new URLSearchParams(body));
		if (!counts) {
			return response(400);
		}
		const minute = 60_000;
		// A fresh receipt identifies one queue delivery only, so a retry cannot inflate totals.
		await env.ATTRIBUTION_QUEUE.send({
			v: 1,
			at: Math.floor(Date.now() / minute) * minute,
			delivery: crypto.randomUUID(),
			...counts,
		});
		return response(204);
	} catch {
		return response(503);
	}
}

function paidClick(fields: URLSearchParams, campaign: { medium: string; source: string }) {
	return fields.get('x_click') === '1' &&
		campaign.medium === 'paid_social' &&
		(campaign.source === 'twitter' || campaign.source === 'x')
		? { xClick: true }
		: {};
}

export async function handleRentalAttribution(request: Request, env?: AttributionBindings) {
	if (!validRequest(request)) {
		return response(400);
	}
	const h = request.headers;
	if (excluded(request)) {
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
		if (kind === 'model_fit') {
			const fit = fitAction(fields);
			if (!fit) {
				return response(400);
			}
			await env.ATTRIBUTION_QUEUE.send({ v: 1, kind, at, ...fit });
			return response(204);
		}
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
		const country = (request as AttributionRequest).cf?.country ?? '';
		const visit = crypto.randomUUID().replaceAll('-', '');
		await env.ATTRIBUTION_QUEUE.send({
			v: 1,
			kind,
			visit,
			at,
			...campaign,
			...paidClick(fields, campaign),
			country: COUNTRY.test(country) ? country : 'XX',
			device: device(h.get('User-Agent') ?? ''),
		});
		return response(200, visit);
	} catch {
		return response(503);
	}
}
