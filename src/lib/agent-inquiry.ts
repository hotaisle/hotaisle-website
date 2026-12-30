import { INQUIRY_LIMITS, INQUIRY_RECIPIENT, INQUIRY_SUBJECTS } from '@/lib/inquiry.ts';
import { inquiryDetails, isRecord } from '@/worker/form-request.ts';

export const INQUIRY_FIELDS = {
	topic: {
		type: 'string',
		enum: Object.keys(INQUIRY_SUBJECTS),
		description:
			'Use partnerships for a partnership, investment for general investor interest, lead only for leading the round and introduction for introducing a potential lead.',
	},
	name: { type: 'string', minLength: 1, maxLength: INQUIRY_LIMITS.name },
	email: {
		type: 'string',
		format: 'email',
		maxLength: INQUIRY_LIMITS.email,
		description: 'The user’s reply address.',
	},
	organization: { type: 'string', maxLength: INQUIRY_LIMITS.organization },
	message: { type: 'string', minLength: 1, maxLength: INQUIRY_LIMITS.message },
};
const REQUIRED = ['topic', 'name', 'email', 'message'];
const DESCRIPTION = `Send an inquiry to Hot Aisle at ${INQUIRY_RECIPIENT} about partnerships, investing, compute, support or feedback. Ask for missing contact details. Draft a short message in the user’s words. Never include secrets or confidential information. Never retry automatically.`;

export const MCP_INQUIRY_TOOL = {
	name: 'hotaisle_send_inquiry',
	description: `${DESCRIPTION} Use the user’s own reply address on a domain that can receive public email. Never invent an address. Before calling, show the recipient, topic, sender details and exact message. Get explicit approval to send that draft.`,
	inputSchema: {
		type: 'object',
		additionalProperties: false,
		properties: {
			...INQUIRY_FIELDS,
			confirmed: {
				type: 'boolean',
				const: true,
				description: 'True only after the user approves this exact inquiry.',
			},
		},
		required: [...REQUIRED, 'confirmed'],
	},
	annotations: {
		readOnlyHint: false,
		destructiveHint: false,
		idempotentHint: false,
		openWorldHint: true,
	},
};

export const INVALID_INQUIRY =
	'Provide a listed topic, your name, a valid reply email and a short message. Organization is optional. Do not include other fields.';

export interface AgentInquiry {
	email: string;
	message: string;
	name: string;
	organization: string;
	topic: string;
}

export function parseAgentInquiry(input: unknown): AgentInquiry | null {
	if (!isRecord(input) || Object.keys(input).some((key) => !Object.hasOwn(INQUIRY_FIELDS, key))) {
		return null;
	}
	const { topic, name, email, organization, message } = input;
	if (typeof topic !== 'string' || !Object.hasOwn(INQUIRY_SUBJECTS, topic)) {
		return null;
	}
	const details = inquiryDetails(name, email, organization, message);
	return details?.message ? { topic, ...details } : null;
}
