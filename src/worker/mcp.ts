import { INVALID_INQUIRY, MCP_INQUIRY_TOOL, parseAgentInquiry } from '@/lib/agent-inquiry.ts';
import { AGENT_TOOLS, callAgentTool } from '@/lib/agent-tools.ts';
import { INQUIRY_RECIPIENT, isInvestorIntent } from '@/lib/inquiry.ts';
import { SITE_ORIGINS } from '@/lib/site-counts.ts';
import { isRecord, readBoundedJson } from '@/worker/form-request.ts';
import type { InquiryBindings } from '@/worker/inquiry.ts';
import { deliverInquiry } from '@/worker/inquiry.ts';

const TOOLS = [...AGENT_TOOLS, MCP_INQUIRY_TOOL];

const MAX_BODY_BYTES = 16_384;
const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const MODERN = '2026-07-28';
const LEGACY = ['2025-11-25', '2025-06-18'];
const VERSIONS = [MODERN, ...LEGACY];
const VERSION_FORMAT = /^\d{4}-\d{2}-\d{2}$/u;
const ENCODED_NAME = /^=\?base64\?(?<base64>.+)\?=$/u;
const HEADER_SAFE = /^[ -~]+$/u;
const UNACCEPTABLE = /;\s*q\s*=\s*0(?:\.0*)?\s*(?:;|$)/iu;
const SERVER = { name: 'hotaisle', title: 'Hot Aisle', version: '1.0.0' };
const DESCRIPTION = {
	capabilities: { tools: {} },
	instructions:
		'Use only public model names. No credentials. For contact or investor inquiries, show the exact draft and get approval before calling hotaisle_send_inquiry. Review configurations and get approval before spending or deleting resources.',
};
const COMPLETE = {
	resultType: 'complete',
	_meta: { 'io.modelcontextprotocol/serverInfo': SERVER },
};
const CACHEABLE = { ...COMPLETE, ttlMs: 300_000, cacheScope: 'public' };

type RequestId = string | number;

interface McpContext {
	env?: McpBindings;
	onAccepted?: (investor: boolean) => void;
	request: Request;
}

export interface McpBindings extends InquiryBindings {
	MCP_RATE_LIMIT?: { limit: (options: { key: string }) => Promise<{ success: boolean }> };
}

const empty = (status: number) => new Response(null, { status, headers: HEADERS });
const result = (id: RequestId, value: unknown) =>
	Response.json({ jsonrpc: '2.0', id, result: value }, { headers: HEADERS });

function rpcError(
	id: RequestId | undefined,
	code: number,
	message: string,
	status = 200,
	data?: unknown
) {
	return Response.json(
		{ jsonrpc: '2.0', id, error: { code, message, data } },
		{ status, headers: HEADERS }
	);
}

async function checkTransport(request: Request, env?: McpBindings) {
	const { headers } = request;
	const { origin, search } = new URL(request.url);
	const production = SITE_ORIGINS.includes(origin);
	const sender = headers.get('Origin');
	const site = headers.get('Sec-Fetch-Site');
	if (
		(!production && origin !== env?.INQUIRY_DEV_ORIGIN) ||
		(sender !== null && sender !== origin) ||
		(site !== null && (site !== 'same-origin' || !sender))
	) {
		return empty(403);
	}
	if (request.method !== 'POST') {
		return new Response(null, { status: 405, headers: { ...HEADERS, Allow: 'POST' } });
	}
	if (
		search ||
		headers.has('Authorization') ||
		headers.has('Cookie') ||
		headers.has('X-API-Key')
	) {
		return empty(400);
	}
	if (headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
		return empty(415);
	}
	const accept = headers
		.get('Accept')
		?.toLowerCase()
		.split(',')
		.filter((value) => !UNACCEPTABLE.test(value))
		.map((value) => value.split(';')[0].trim());
	if (!(accept?.includes('application/json') && accept.includes('text/event-stream'))) {
		return empty(406);
	}
	return await checkRateLimit(headers, production, env);
}

async function checkRateLimit(headers: Headers, production: boolean, env?: McpBindings) {
	if (!(production || env?.MCP_RATE_LIMIT)) {
		return;
	}
	const key = headers.get('CF-Connecting-IP');
	if (!(key && env?.MCP_RATE_LIMIT)) {
		return empty(503);
	}
	try {
		const { success } = await env.MCP_RATE_LIMIT.limit({ key });
		if (!success) {
			return empty(429);
		}
	} catch {
		return empty(503);
	}
}

function matchesName(value: string | null, name: unknown) {
	if (!(value && HEADER_SAFE.test(value)) || typeof name !== 'string') {
		return false;
	}
	const encoded = ENCODED_NAME.exec(value)?.groups?.base64;
	if (!encoded) {
		return value === name;
	}
	try {
		const bytes = Uint8Array.fromBase64(encoded);
		return new TextDecoder('utf-8', { fatal: true }).decode(bytes) === name;
	} catch {
		return false;
	}
}

function initialize(id: RequestId, params: Record<string, unknown>) {
	const { protocolVersion: version, capabilities, clientInfo } = params;
	if (
		typeof version !== 'string' ||
		!isRecord(capabilities) ||
		!isRecord(clientInfo) ||
		typeof clientInfo.name !== 'string' ||
		typeof clientInfo.version !== 'string'
	) {
		return rpcError(id, -32_602, 'Invalid initialization parameters');
	}
	return result(id, {
		protocolVersion: LEGACY.includes(version) ? version : LEGACY[0],
		...DESCRIPTION,
		serverInfo: SERVER,
	});
}

async function sendInquiry(input: Record<string, unknown>, context: McpContext) {
	const { confirmed, ...draft } = input;
	if (confirmed !== true) {
		return {
			error: 'Show the complete draft and get explicit user approval before sending. Nothing was sent.',
		};
	}
	const inquiry = parseAgentInquiry(draft);
	if (!inquiry) {
		return { error: INVALID_INQUIRY };
	}
	const investor = isInvestorIntent(inquiry.topic);
	const status = await deliverInquiry(context.request, context.env, investor, inquiry);
	if (status === 422) {
		return {
			error: 'Could not verify a public mail route for the reply email. Nothing was sent. Ask the user to check their email address. Do not retry automatically.',
		};
	}
	if (status === 429) {
		return { error: 'Too many inquiries. Nothing was sent. Do not retry automatically.' };
	}
	if (status !== 200) {
		return { error: 'Delivery could not be confirmed. Do not retry automatically.' };
	}
	context.onAccepted?.(investor);
	return { accepted: true, recipient: INQUIRY_RECIPIENT, topic: inquiry.topic };
}

async function callTool(
	id: RequestId,
	params: Record<string, unknown>,
	modern: boolean,
	context: McpContext
) {
	const { name, arguments: input = {} } = params;
	if (typeof name !== 'string' || !isRecord(input) || 'task' in params) {
		return rpcError(id, -32_602, 'Invalid tool call');
	}
	if (!TOOLS.some((tool) => tool.name === name)) {
		return rpcError(id, -32_602, 'Unknown tool');
	}
	try {
		const output =
			name === MCP_INQUIRY_TOOL.name
				? await sendInquiry(input, context)
				: callAgentTool(name, input);
		const isError = typeof output.error === 'string';
		return result(id, {
			...(modern && COMPLETE),
			isError,
			content: [{ type: 'text', text: isError ? output.error : JSON.stringify(output) }],
			structuredContent: isError ? undefined : output,
		});
	} catch {
		return rpcError(id, -32_603, 'Internal error');
	}
}

// Legacy clients negotiate at initialization; modern clients identify each request independently.
function protocolVersion(
	headers: Headers,
	id: RequestId | undefined,
	method: string,
	params: Record<string, unknown>
) {
	const version = headers.get('MCP-Protocol-Version');
	const modern = version === MODERN;
	const meta = params._meta;
	if (meta !== undefined && !isRecord(meta)) {
		return rpcError(id, -32_602, 'Invalid metadata', 400);
	}
	const declared = meta?.['io.modelcontextprotocol/protocolVersion'];
	const unsupported = version !== null && !VERSIONS.includes(version);
	if (unsupported && VERSION_FORMAT.test(version)) {
		return rpcError(id, -32_022, 'Unsupported protocol version', 400, {
			requested: version,
			supported: VERSIONS,
		});
	}
	if (modern && !(declared && isRecord(meta?.['io.modelcontextprotocol/clientCapabilities']))) {
		return rpcError(id, -32_602, 'Missing MCP request metadata', 400);
	}
	if (
		unsupported ||
		(version === null && method !== 'initialize') ||
		(declared !== undefined && declared !== version) ||
		(modern && headers.get('Mcp-Method') !== method) ||
		(modern && method === 'tools/call' && !matchesName(headers.get('Mcp-Name'), params.name))
	) {
		return rpcError(id, -32_020, 'Missing or mismatched MCP headers', 400);
	}
	return version;
}

function dispatch(
	id: RequestId,
	method: string,
	params: Record<string, unknown>,
	modern: boolean,
	context: McpContext
) {
	if (modern && method === 'server/discover') {
		return result(id, { ...CACHEABLE, ...DESCRIPTION, supportedVersions: VERSIONS });
	}
	if (!modern && method === 'initialize') {
		return initialize(id, params);
	}
	if (!modern && method === 'ping') {
		return result(id, {});
	}
	if (method === 'tools/list') {
		if ('cursor' in params) {
			return rpcError(id, -32_602, 'Invalid cursor');
		}
		return result(id, { ...(modern && CACHEABLE), tools: TOOLS });
	}
	if (method === 'tools/call') {
		return callTool(id, params, modern, context);
	}
	return rpcError(id, -32_601, 'Method not found', modern ? 404 : 200);
}

function handleMessage(context: McpContext, body: unknown) {
	if (!isRecord(body)) {
		return rpcError(undefined, -32_600, 'Invalid request', 400);
	}
	const { id, method, params = {} } = body;
	if (
		id !== undefined &&
		typeof id !== 'string' &&
		!(typeof id === 'number' && Number.isSafeInteger(id))
	) {
		return rpcError(undefined, -32_600, 'Invalid request', 400);
	}
	if (
		body.jsonrpc !== '2.0' ||
		typeof method !== 'string' ||
		'result' in body ||
		'error' in body
	) {
		return rpcError(id, -32_600, 'Invalid request', 400);
	}
	if (!isRecord(params)) {
		return rpcError(id, -32_602, 'Invalid params', 400);
	}
	const version = protocolVersion(context.request.headers, id, method, params);
	if (version instanceof Response) {
		return version;
	}
	if (id === undefined) {
		return empty(method.startsWith('notifications/') ? 202 : 400);
	}
	return dispatch(id, method, params, version === MODERN, context);
}

export async function handleMcp(
	request: Request,
	env?: McpBindings,
	onAccepted?: McpContext['onAccepted']
): Promise<Response> {
	const denied = await checkTransport(request, env);
	if (denied) {
		return denied;
	}
	let body: unknown;
	try {
		body = await readBoundedJson(request, MAX_BODY_BYTES);
	} catch (error) {
		return error instanceof RangeError
			? empty(413)
			: rpcError(undefined, -32_700, 'Parse error', 400);
	}
	return await handleMessage({ request, env, onAccepted }, body);
}
