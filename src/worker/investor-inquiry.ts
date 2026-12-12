const ORIGINS = new Set(['https://hotaisle.xyz', 'https://www.hotaisle.xyz']);
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/u;
const ONE_LINE = /[\r\n\u2028\u2029]/u;
const MAX_BODY = 12_288;
const CREATIVE = /^week(?:0[1-9]|10)_[a-z0-9_]{1,36}$/u;
const ALLOWED_SOURCES = new Set(['twitter', 'linkedin', 'x']);
const ALLOWED_MEDIA = new Set(['paid_social', 'organic_social']);
const ALLOWED_TERMS = new Set(['investor_keywords', 'infra_followers', 'week01_engagers']);

interface InvestorMessage {
	from: string;
	subject: string;
	text: string;
	to: string;
}
export interface InquiryBindings {
	INVESTOR_DEV_ORIGIN?: string;
	INVESTOR_EMAIL?: { send: (email: InvestorMessage) => Promise<{ messageId: string }> };
	INVESTOR_RATE_LIMIT?: { limit: (item: { key: string }) => Promise<{ success: boolean }> };
}

function result(status: number): Response {
	return Response.json(
		{ accepted: status === 200 },
		{ status, headers: { 'Cache-Control': 'no-store' } }
	);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

function attribution(value: unknown): string {
	if (!isRecord(value) || value.utm_campaign !== 'lead_investor') {
		return '';
	}
	const { utm_content: spot, utm_medium: medium, utm_source: source, utm_term: term } = value;
	if (
		typeof source !== 'string' ||
		!ALLOWED_SOURCES.has(source) ||
		typeof medium !== 'string' ||
		!ALLOWED_MEDIA.has(medium) ||
		typeof spot !== 'string' ||
		!CREATIVE.test(spot)
	) {
		return '';
	}
	const group = typeof term === 'string' && ALLOWED_TERMS.has(term) ? term : '';
	return [source, medium, 'lead_investor', spot, group].filter(Boolean).join(' / ');
}

function messageFor(body: unknown): InvestorMessage | null {
	if (!isRecord(body) || body.fax) {
		return null;
	}
	const { intent, name, email, firm = '', note = '' } = body;
	if (intent !== 'lead' && intent !== 'introduction') {
		return null;
	}
	if (typeof name !== 'string' || !name.trim() || name.length > 100 || ONE_LINE.test(name)) {
		return null;
	}
	if (typeof email !== 'string' || email.length > 254 || !EMAIL.test(email)) {
		return null;
	}
	if (
		typeof firm !== 'string' ||
		firm.length > 150 ||
		ONE_LINE.test(firm) ||
		typeof note !== 'string' ||
		note.length > 1200
	) {
		return null;
	}
	const source = attribution(body.campaign);
	return {
		from: 'support@hotaisle.app',
		to: 'hello@hotaisle.ai',
		subject:
			intent === 'lead'
				? 'Hot Aisle | Interest in leading the round'
				: 'Hot Aisle | Potential lead introduction',
		text: [
			'Investor inquiry from hotaisle.xyz',
			`Name  ${name.trim()}`,
			`Contact  ${email}`,
			firm.trim() && `Firm  ${firm.trim()}`,
			source && `Campaign  ${source}`,
			note.trim() && `\nMessage from visitor\n${note.trim()}`,
		]
			.filter(Boolean)
			.join('\n'),
	};
}

// Read a bounded body even if the request uses chunked transfer encoding.
async function readInquiry(request: Request): Promise<unknown> {
	const stream = request.body;
	if (!stream) {
		return null;
	}
	const decoder = new TextDecoder('utf-8', { fatal: true });
	let size = 0;
	let text = '';
	await stream.pipeTo(
		new WritableStream<Uint8Array>({
			write(value) {
				size += value.byteLength;
				if (size > MAX_BODY) {
					throw new RangeError('Inquiry too large');
				}
				text += decoder.decode(value, { stream: true });
			},
		})
	);
	return JSON.parse(text + decoder.decode());
}

export async function handleInvestorInquiry(
	request: Request,
	env?: InquiryBindings
): Promise<Response> {
	const { origin } = new URL(request.url);
	if (request.method !== 'POST') {
		return result(405);
	}
	if (
		(!ORIGINS.has(origin) && origin !== env?.INVESTOR_DEV_ORIGIN) ||
		request.headers.get('Origin') !== origin
	) {
		return result(403);
	}
	if (
		request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !==
		'application/json'
	) {
		return result(415);
	}
	if (!(env?.INVESTOR_EMAIL && env.INVESTOR_RATE_LIMIT)) {
		console.error('Investor inquiry bindings unavailable.', {
			email: !!env?.INVESTOR_EMAIL,
			rateLimit: !!env?.INVESTOR_RATE_LIMIT,
		});
		return result(503);
	}
	const key = request.headers.get('CF-Connecting-IP') ?? 'unavailable';
	try {
		const { success } = await env.INVESTOR_RATE_LIMIT.limit({ key });
		if (!success) {
			return result(429);
		}
	} catch {
		console.error('Investor inquiry rate limit check failed.');
		return result(503);
	}
	const message = messageFor(await readInquiry(request).catch(() => null));
	if (!message) {
		return result(400);
	}
	try {
		const receipt = await env.INVESTOR_EMAIL.send(message);
		if (receipt.messageId) {
			return result(200);
		}
		console.error('Investor inquiry email delivery returned no receipt.');
	} catch (error) {
		console.error('Investor inquiry email delivery failed.', {
			code: error instanceof Error && 'code' in error ? error.code : undefined,
		});
	}
	return result(503);
}
