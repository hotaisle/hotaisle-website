import { INQUIRY_FIELDS } from '@/lib/agent-inquiry.ts';
import { AGENT_TOOLS, callAgentTool } from '@/lib/agent-tools.ts';
import { PRIVATE_INFERENCE } from '@/lib/inference-recipes.ts';
import { isInvestorIntent } from '@/lib/inquiry.ts';
import { webInquiryTool } from '@/scripts/webmcp-inquiry.ts';
import { isRecord } from '@/worker/form-request.ts';

const PAGES = {
	about: '/about',
	apiDocs: '/docs/api',
	blog: '/blog',
	cluster: '/cluster',
	compute: '/compute',
	contact: '/contact',
	datacenter: '/datacenter',
	home: '/',
	investors: '/investors',
	mi300x: '/mi300x',
	mi355x: '/mi355x',
	networking: '/networking',
	partnerships: '/partners',
	pricing: '/pricing',
	quickStart: '/quick-start',
	recipes: PRIVATE_INFERENCE.href,
	willItFit: '/will-it-fit',
};
const API_REFERENCE = 'https://admin.hotaisle.app/api/docs/';
const NO_ARGUMENTS = { type: 'object', properties: {}, additionalProperties: false };

export interface WebMcpTool {
	annotations?: { readOnlyHint: boolean };
	description: string;
	execute: (
		input: unknown,
		options?: { signal?: AbortSignal }
	) => Promise<Record<string, unknown>>;
	inputSchema: Record<string, unknown>;
	name: string;
}

function isPage(key: unknown): key is keyof typeof PAGES {
	return typeof key === 'string' && Object.hasOwn(PAGES, key);
}

function inquiryPage(topic: string) {
	if (isInvestorIntent(topic)) {
		return PAGES.investors;
	}
	if (topic === 'recipes') {
		return PAGES.recipes;
	}
	return topic === 'will_it_fit' ? PAGES.willItFit : PAGES.contact;
}

export function webMcpTools(doc: Document): WebMcpTool[] {
	const form = doc.querySelector<HTMLFormElement>('form[data-inquiry]');

	function navigate(path: string) {
		const url = new URL(path, doc.location.origin).href;
		doc.location.assign(url);
		return Promise.resolve({ content: `Navigating to ${url}.` });
	}

	return [
		...AGENT_TOOLS.map((tool) => ({
			...tool,
			execute: (input: unknown) => Promise.resolve(callAgentTool(tool.name, input)),
		})),
		...(form ? [webInquiryTool(form)] : []),
		{
			name: 'hotaisle_navigate_page',
			description: 'Open a Hot Aisle page in this tab.',
			inputSchema: {
				type: 'object',
				properties: { page: { type: 'string', enum: Object.keys(PAGES) } },
				required: ['page'],
				additionalProperties: false,
			},
			execute(input) {
				if (!(isRecord(input) && isPage(input.page)) || Object.keys(input).length !== 1) {
					return Promise.resolve({ error: 'Choose a listed Hot Aisle page.' });
				}
				return navigate(PAGES[input.page]);
			},
		},
		{
			name: 'hotaisle_open_api_reference',
			description: 'Open the live Hot Aisle API reference in this tab.',
			inputSchema: NO_ARGUMENTS,
			execute: () => navigate(API_REFERENCE),
		},
		{
			name: 'hotaisle_contact_team',
			description:
				'Open the Hot Aisle form for a topic, then use hotaisle_fill_inquiry on that page. Do not pass personal details here.',
			inputSchema: {
				type: 'object',
				properties: { topic: INQUIRY_FIELDS.topic },
				additionalProperties: false,
			},
			execute: (input) => {
				if (!isRecord(input) || Object.keys(input).some((key) => key !== 'topic')) {
					return Promise.resolve({ error: 'Pass only the inquiry topic.' });
				}
				const topic = input.topic ?? 'other';
				if (typeof topic !== 'string' || !INQUIRY_FIELDS.topic.enum.includes(topic)) {
					return Promise.resolve({ error: 'Choose a listed inquiry topic.' });
				}
				if (form?.querySelector(`input[value="${topic}"]`)) {
					form.scrollIntoView({ block: 'center' });
					return Promise.resolve({ content: 'Use hotaisle_fill_inquiry on this page.' });
				}
				return navigate(inquiryPage(topic));
			},
		},
	];
}
