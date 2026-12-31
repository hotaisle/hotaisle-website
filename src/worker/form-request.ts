import { INQUIRY_LIMITS } from '@/lib/inquiry.ts';

const ORIGINS = new Set(['https://hotaisle.xyz', 'https://www.hotaisle.xyz']);
export const LINE_BREAK = /[\r\n\u2028\u2029]/u;
const EMAIL = /^[\w.!#$%&'*+/=?^`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/u;
const BLOCKED_INQUIRY_DOMAIN = /[.@]grokbot\.com$/iu;

export const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

export const validEmail = (value: unknown): value is string =>
	typeof value === 'string' && value.length <= INQUIRY_LIMITS.email && EMAIL.test(value);

export function inquiryDetails(
	name: unknown,
	email: unknown,
	organization: unknown = '',
	message: unknown = ''
) {
	if (
		typeof name !== 'string' ||
		name.length > INQUIRY_LIMITS.name ||
		LINE_BREAK.test(name) ||
		!validEmail(email) ||
		BLOCKED_INQUIRY_DOMAIN.test(email)
	) {
		return null;
	}
	if (
		typeof organization !== 'string' ||
		organization.length > INQUIRY_LIMITS.organization ||
		LINE_BREAK.test(organization) ||
		typeof message !== 'string' ||
		message.length > INQUIRY_LIMITS.message
	) {
		return null;
	}
	const sender = name.trim();
	return sender
		? { name: sender, email, organization: organization.trim(), message: message.trim() }
		: null;
}

export function formRequestError(request: Request, devOrigin?: string): number | null {
	const { origin } = new URL(request.url);
	if (request.method !== 'POST') {
		return 405;
	}
	if (
		(!ORIGINS.has(origin) && origin !== devOrigin) ||
		request.headers.get('Origin') !== origin
	) {
		return 403;
	}
	if (
		request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !==
		'application/json'
	) {
		return 415;
	}
	return null;
}

// Limit the actual bytes read even when there's no Content-Length.
export async function readBoundedJson(source: Request | Response, limit: number): Promise<unknown> {
	if (!source.body) {
		return null;
	}
	const decoder = new TextDecoder('utf-8', { fatal: true });
	let size = 0;
	let text = '';
	await source.body.pipeTo(
		new WritableStream<Uint8Array>({
			write(value) {
				size += value.byteLength;
				if (size > limit) {
					throw new RangeError('JSON body too large');
				}
				text += decoder.decode(value, { stream: true });
			},
		})
	);
	return JSON.parse(text + decoder.decode());
}
