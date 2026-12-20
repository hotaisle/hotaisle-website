import { CONTACT_TOPICS, INQUIRY_LIMITS, INQUIRY_PATHS } from '@/lib/inquiry.ts';
import { investorCampaign } from '@/lib/investor-campaign.ts';

const ORIGINS = new Set(['https://hotaisle.xyz', 'https://www.hotaisle.xyz']);
const EMAIL = /^[\w.!#$%&'*+/=?^`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/u;
const ONE_LINE = /[\r\n\u2028\u2029]/u;
const MAX_BODY = 12_288;

export interface InquiryMessage {
	from: string;
	replyTo: string;
	subject: string;
	text: string;
	to: string;
}
export interface InquiryBindings {
	INQUIRY_DEV_ORIGIN?: string;
	INQUIRY_EMAIL?: { send: (email: InquiryMessage) => Promise<{ messageId: string }> };
	INQUIRY_RATE_LIMIT?: { limit: (item: { key: string }) => Promise<{ success: boolean }> };
}

function result(status: number): Response {
	return Response.json(
		{ accepted: status === 200 },
		{ status, headers: { 'Cache-Control': 'no-store' } }
	);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

function subjectFor(body: Record<string, unknown>, investor: boolean) {
	if (!investor) {
		return CONTACT_TOPICS.find(({ value }) => value === body.topic)?.label;
	}
	switch (body.intent) {
		case 'lead':
			return 'Interest in leading the round';
		case 'introduction':
			return 'Potential lead introduction';
		default:
			return null;
	}
}

function messageFor(body: unknown, investor: boolean): InquiryMessage | null {
	if (!isRecord(body) || body.fax) {
		return null;
	}
	const { name, email, firm = '', company = '', note = '', message } = body;
	const organization = investor ? firm : company;
	const text = investor ? note : message;
	const subject = subjectFor(body, investor);
	if (
		!subject ||
		typeof name !== 'string' ||
		name.length > INQUIRY_LIMITS.name ||
		ONE_LINE.test(name) ||
		typeof email !== 'string' ||
		email.length > INQUIRY_LIMITS.email ||
		!EMAIL.test(email)
	) {
		return null;
	}
	if (
		typeof organization !== 'string' ||
		organization.length > INQUIRY_LIMITS.organization ||
		ONE_LINE.test(organization) ||
		typeof text !== 'string' ||
		text.length > INQUIRY_LIMITS.message
	) {
		return null;
	}
	const sender = name.trim();
	const business = organization.trim();
	const content = text.trim();
	if (!(sender && (investor || content))) {
		return null;
	}
	const campaign = investor ? investorCampaign(body.campaign) : null;
	const source = campaign ? Object.values(campaign).filter(Boolean).join(' / ') : '';
	return {
		from: 'support@hotaisle.app',
		replyTo: email,
		to: 'hello@hotaisle.ai',
		subject: `Hot Aisle | ${subject}`,
		text: [
			investor ? 'Investor inquiry from hotaisle.xyz' : 'Contact inquiry from hotaisle.xyz',
			`Name  ${sender}`,
			`Contact  ${email}`,
			business && `${investor ? 'Firm' : 'Company'}  ${business}`,
			source && `Campaign  ${source}`,
			content && `\nMessage from visitor\n${content}`,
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

export async function handleInquiry(request: Request, env?: InquiryBindings): Promise<Response> {
	const { origin, pathname } = new URL(request.url);
	if (request.method !== 'POST') {
		return result(405);
	}
	if (
		(!ORIGINS.has(origin) && origin !== env?.INQUIRY_DEV_ORIGIN) ||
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
	if (!(env?.INQUIRY_EMAIL && env.INQUIRY_RATE_LIMIT)) {
		console.error('Inquiry bindings unavailable.', {
			email: !!env?.INQUIRY_EMAIL,
			rateLimit: !!env?.INQUIRY_RATE_LIMIT,
		});
		return result(503);
	}
	const key = request.headers.get('CF-Connecting-IP') ?? 'unavailable';
	try {
		const { success } = await env.INQUIRY_RATE_LIMIT.limit({ key });
		if (!success) {
			return result(429);
		}
	} catch {
		console.error('Inquiry rate limit check failed.');
		return result(503);
	}
	const body = await readInquiry(request).catch(() => null);
	const message = messageFor(body, pathname === INQUIRY_PATHS.investor);
	if (!message) {
		return result(400);
	}
	try {
		const receipt = await env.INQUIRY_EMAIL.send(message);
		if (receipt.messageId) {
			return result(200);
		}
		console.error('Inquiry email delivery returned no receipt.');
	} catch (error) {
		console.error('Inquiry email delivery failed.', {
			code: error instanceof Error && 'code' in error ? error.code : undefined,
		});
	}
	return result(503);
}
