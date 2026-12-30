import type { AgentInquiry } from '@/lib/agent-inquiry.ts';
import {
	INQUIRY_PATHS,
	INQUIRY_RECIPIENT,
	INQUIRY_SUBJECTS,
	isInvestorIntent,
} from '@/lib/inquiry.ts';
import { investorCampaign } from '@/lib/investor-campaign.ts';
import {
	formRequestError,
	inquiryDetails,
	isRecord,
	readBoundedJson,
} from '@/worker/form-request.ts';
import type { DnsResolver } from '@/worker/mail-route.ts';
import { hasMailRoute } from '@/worker/mail-route.ts';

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
	INQUIRY_DNS?: DnsResolver;
	INQUIRY_EMAIL?: { send: (email: InquiryMessage) => Promise<{ messageId: string }> };
	INQUIRY_RATE_LIMIT?: { limit: (item: { key: string }) => Promise<{ success: boolean }> };
}

function result(status: number): Response {
	return Response.json(
		{ accepted: status === 200 },
		{ status, headers: { 'Cache-Control': 'no-store' } }
	);
}

function parseFormInquiry(body: unknown, investor: boolean) {
	if (!isRecord(body) || body.fax) {
		return null;
	}
	const topic = investor ? body.intent : body.topic;
	if (
		typeof topic !== 'string' ||
		!Object.hasOwn(INQUIRY_SUBJECTS, topic) ||
		isInvestorIntent(topic) !== investor
	) {
		return null;
	}
	const details = inquiryDetails(
		body.name,
		body.email,
		investor ? body.firm : body.company,
		investor ? body.note : body.message
	);
	if (!(details && (investor || details.message))) {
		return null;
	}
	const campaign = investor ? investorCampaign(body.campaign) : null;
	const source = campaign ? Object.values(campaign).filter(Boolean).join(' / ') : '';
	return { topic, ...details, source };
}

function messageFor(
	inquiry: AgentInquiry & { source?: string },
	investor: boolean,
	viaAgent: boolean
): InquiryMessage {
	const { name: sender, email, organization: business, message: content, source } = inquiry;
	const subject = INQUIRY_SUBJECTS[inquiry.topic];
	return {
		from: 'support@hotaisle.app',
		replyTo: email,
		to: INQUIRY_RECIPIENT,
		subject: `Hot Aisle | ${subject}`,
		text: [
			`${investor ? 'Investor' : 'Contact'} inquiry from hotaisle.xyz${viaAgent ? ' via MCP' : ''}`,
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

export async function handleInquiry(request: Request, env?: InquiryBindings): Promise<Response> {
	const { pathname } = new URL(request.url);
	const errorStatus = formRequestError(request, env?.INQUIRY_DEV_ORIGIN);
	if (errorStatus) {
		return result(errorStatus);
	}
	return result(await deliverInquiry(request, env, pathname === INQUIRY_PATHS.investor));
}

export async function deliverInquiry(
	request: Request,
	env: InquiryBindings | undefined,
	investor: boolean,
	agent?: AgentInquiry
): Promise<number> {
	if (!(env?.INQUIRY_EMAIL && env.INQUIRY_RATE_LIMIT)) {
		console.error('Inquiry bindings unavailable.', {
			email: !!env?.INQUIRY_EMAIL,
			rateLimit: !!env?.INQUIRY_RATE_LIMIT,
		});
		return 503;
	}
	const key = request.headers.get('CF-Connecting-IP') ?? 'unavailable';
	try {
		const { success } = await env.INQUIRY_RATE_LIMIT.limit({ key });
		if (!success) {
			return 429;
		}
	} catch {
		console.error('Inquiry rate limit check failed.');
		return 503;
	}
	const inquiry =
		agent ??
		parseFormInquiry(await readBoundedJson(request, MAX_BODY).catch(() => null), investor);
	if (!inquiry) {
		return 400;
	}
	if (!(await hasMailRoute(inquiry.email, env.INQUIRY_DNS))) {
		return 422;
	}
	try {
		const receipt = await env.INQUIRY_EMAIL.send(messageFor(inquiry, investor, !!agent));
		if (receipt.messageId) {
			return 200;
		}
		console.error('Inquiry email delivery returned no receipt.');
	} catch (error) {
		console.error('Inquiry email delivery failed.', {
			code: error instanceof Error && 'code' in error ? error.code : undefined,
		});
	}
	return 503;
}
