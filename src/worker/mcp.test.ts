/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import type { InquiryMessage } from '@/worker/inquiry.ts';
import type { Zone } from '@/worker/mail-route-fixture.ts';
import { MAIL_DNS, mailResolver } from '@/worker/mail-route-fixture.ts';
import type { McpBindings } from '@/worker/mcp.ts';
import { handleMcp } from '@/worker/mcp.ts';

const DEV = 'https://localhost:4175';
const SITE = 'https://hotaisle.xyz';
const IP = '192.0.2.1';
const VERSION = 'MCP-Protocol-Version';
const LEGACY = { [VERSION]: '2025-11-25' };
const MODERN = '2026-07-28';
const META = {
	'io.modelcontextprotocol/protocolVersion': MODERN,
	'io.modelcontextprotocol/clientCapabilities': {},
};
const SEARCH = 'hotaisle_search_models';
const INQUIRY = 'hotaisle_send_inquiry';
const APPROVED = {
	topic: 'partnerships',
	name: 'Ada Example',
	email: 'ada+reply@hotaisle.ai',
	organization: 'Example Co',
	message: 'Can we discuss a partnership?',
	confirmed: true,
};
const CALL = { [VERSION]: MODERN, 'Mcp-Method': 'tools/call', 'Mcp-Name': SEARCH };
const PING = { jsonrpc: '2.0', id: 0, method: 'ping' };
const rpc = (method: string, params?: unknown) => ({ jsonrpc: '2.0', id: 'abc', method, params });

function post(message: unknown, headers: Record<string, string>, origin = DEV) {
	return new Request(`${origin}/api/mcp`, {
		method: 'POST',
		headers: {
			Accept: 'application/json, text/event-stream',
			'Content-Type': 'application/json; charset=utf-8',
			...headers,
		},
		body: typeof message === 'string' ? message : JSON.stringify(message),
	});
}

const send = (message: unknown, headers: Record<string, string> = LEGACY) =>
	handleMcp(post(message, headers), { INQUIRY_DEV_ORIGIN: DEV });

describe('MCP Streamable HTTP', () => {
	test.each([
		['2025-06-18', '2025-06-18'],
		['2025-11-25', '2025-11-25'],
		['2099-12-31', '2025-11-25'],
	])('negotiates %s without issuing a session', async (protocolVersion, negotiated) => {
		const reply = await send(
			rpc('initialize', {
				protocolVersion,
				capabilities: {},
				clientInfo: { name: 'client', version: '1.0' },
			}),
			{}
		);
		expect(reply.headers.has('Mcp-Session-Id')).toBe(false);
		expect(await reply.json()).toMatchObject({
			id: 'abc',
			result: {
				protocolVersion: negotiated,
				capabilities: { tools: {} },
				instructions: expect.stringContaining('No credentials'),
			},
		});
	});

	test('accepts initialized without a body and preserves a zero ping id', async () => {
		const notice = await send({ jsonrpc: '2.0', method: 'notifications/initialized' });
		expect(notice.status).toBe(202);
		expect(await notice.text()).toBe('');
		const reply = await send(PING, { ...LEGACY, Origin: DEV, 'Mcp-Session-Id': 'untrusted' });
		expect(reply.headers.has('Mcp-Session-Id')).toBe(false);
		expect(await reply.json()).toEqual({ jsonrpc: '2.0', id: 0, result: {} });
	});

	test('distinguishes sending an inquiry from read-only planning tools at discovery', async () => {
		const get = (method: string) =>
			send(rpc(method, { _meta: META }), { [VERSION]: MODERN, 'Mcp-Method': method });
		const discovery = await get('server/discover');
		expect(await discovery.json()).toMatchObject({
			result: {
				resultType: 'complete',
				supportedVersions: expect.arrayContaining([MODERN, '2025-11-25']),
				capabilities: { tools: {} },
				instructions: expect.stringContaining('get approval'),
			},
		});
		const list = await get('tools/list');
		const { result } = (await list.json()) as { result: { tools: { name: string }[] } };
		expect(result).toMatchObject({ cacheScope: 'public', ttlMs: expect.any(Number) });
		expect(result.tools).toContainEqual(expect.objectContaining({ name: SEARCH }));
		expect(result.tools.find(({ name }) => name === INQUIRY)).toMatchObject({
			annotations: { readOnlyHint: false, idempotentHint: false, openWorldHint: true },
			inputSchema: { required: expect.arrayContaining(['confirmed']) },
		});
		for (const tool of result.tools) {
			if (tool.name !== INQUIRY) {
				expect(tool).toMatchObject({ annotations: { readOnlyHint: true } });
			}
		}
	});

	test('returns the same catalog results to text-only and structured clients', async () => {
		const reply = await send(rpc('tools/call', { name: SEARCH, arguments: { query: 'Qwen' } }));
		const { result } = (await reply.json()) as {
			result: { content: unknown[]; structuredContent: unknown };
		};
		expect(result.structuredContent).toMatchObject({
			models: expect.arrayContaining([
				expect.objectContaining({ slug: expect.stringContaining('qwen') }),
			]),
		});
		expect(result.content).toEqual([
			{ type: 'text', text: JSON.stringify(result.structuredContent) },
		]);
	});

	test('returns the manual llama.cpp guide without a provisioning action', async () => {
		const reply = await send(
			rpc('tools/call', {
				name: 'hotaisle_get_recipe',
				arguments: { model: 'stepfun-ai/Step-3.5-Flash-GGUF-Q8_0', engine: 'llama.cpp' },
			})
		);
		expect(await reply.json()).toMatchObject({
			result: {
				structuredContent: {
					gpus: 2,
					tested: true,
					manualOnly: true,
					automaticStart: false,
					cloudInitUrl: null,
					calculatorUrl:
						'https://recipes.hotaisle.app/?model=llama-cpp-step-3-5-flash-int8',
				},
			},
		});
	});

	test('decodes a mirrored tool name and accepts omitted empty arguments', async () => {
		const reply = await send(rpc('tools/call', { name: SEARCH, _meta: META }), {
			...CALL,
			'Mcp-Name': `=?base64?${btoa(SEARCH)}?=`,
		});
		expect(await reply.json()).toMatchObject({
			result: {
				resultType: 'complete',
				structuredContent: {
					models: expect.arrayContaining([
						expect.objectContaining({ checkpoint: expect.any(String) }),
					]),
				},
			},
		});
	});

	test.each([
		{ 'Mcp-Method': 'tools/list' },
		{ 'Mcp-Name': 'hotaisle_get_recipe' },
		{ 'Mcp-Name': '=?base64?%?=' },
		{ [VERSION]: '2025-11-25' },
	])('blocks inconsistent request routing: %o', async (headers) => {
		const message = rpc('tools/call', { name: SEARCH, _meta: META });
		const reply = await send(message, { ...CALL, ...headers });
		expect(reply.status).toBe(400);
		expect(await reply.json()).toMatchObject({ id: 'abc', error: { code: -32_020 } });
	});

	test('returns retryable version information rather than a tool result', async () => {
		const reply = await send(PING, { [VERSION]: '2099-12-31' });
		expect(reply.status).toBe(400);
		expect(await reply.json()).toMatchObject({
			error: { code: -32_022, data: { supported: expect.arrayContaining([MODERN]) } },
		});
	});

	test.each([
		{ message: '{', code: -32_700 },
		{ message: [PING, PING], code: -32_600 },
		{ message: { ...PING, id: null }, code: -32_600 },
		{ message: { ...PING, id: 1.5 }, code: -32_600 },
		{ message: rpc('tools/list', { cursor: 'stale' }), code: -32_602 },
		{ message: rpc('tools/call', { name: '__proto__' }), code: -32_602 },
		{ message: rpc('tools/call', { name: SEARCH, arguments: null }), code: -32_602 },
		{ message: rpc('resources/list'), code: -32_601 },
	])('rejects malformed or unsupported RPCs: $message', async ({ message, code }) => {
		const reply = await send(message);
		expect(await reply.json()).toMatchObject({ jsonrpc: '2.0', error: { code } });
	});

	test('reports a tool input error without disclosing the submitted credential', async () => {
		const input = { token: 'private-value' };
		const reply = await send(rpc('tools/call', { name: SEARCH, arguments: input }));
		const body = await reply.text();
		expect(body).not.toContain(input.token);
		expect(JSON.parse(body)).toMatchObject({ id: 'abc', result: { isError: true } });
	});
});

function inquiryInbox(dns = mailResolver()) {
	const queries: string[] = [];
	const mail: InquiryMessage[] = [];
	const accepted: boolean[] = [];
	const env: McpBindings = {
		INQUIRY_DEV_ORIGIN: DEV,
		INQUIRY_DNS: {
			fetch(url, init) {
				queries.push(url.href);
				return dns.fetch(url, init);
			},
		},
		INQUIRY_RATE_LIMIT: { limit: () => Promise.resolve({ success: true }) },
		INQUIRY_EMAIL: {
			send(email) {
				mail.push(email);
				return Promise.resolve({ messageId: 'private-receipt' });
			},
		},
	};
	const submit = (fields: Record<string, unknown>) =>
		handleMcp(
			post(
				rpc('tools/call', { name: INQUIRY, arguments: { ...APPROVED, ...fields } }),
				LEGACY
			),
			env,
			(investor) => accepted.push(investor)
		);
	return { mail, accepted, env, submit, queries };
}

describe('MCP inquiries', () => {
	test.each([
		{ topic: 'partnerships', subject: 'Partnerships', investor: false },
		{ topic: 'investment', subject: 'Interest in investing in Hot Aisle', investor: true },
		{ topic: 'lead', subject: 'Interest in leading the round', investor: true },
		{ topic: 'introduction', subject: 'Potential lead introduction', investor: true },
		{ topic: 'support', subject: 'Customer support', investor: false },
		{ topic: 'compute', subject: 'Compute and deployment', investor: false },
		{ topic: 'other', subject: 'Other', investor: false },
		{ topic: 'will_it_fit', subject: 'Recipes feedback', investor: false },
		{ topic: 'recipes', subject: 'Private inference demo feedback', investor: false },
	])(
		'routes approved $topic inquiries without returning private details',
		async ({ topic, subject, investor }) => {
			const { submit, mail, accepted } = inquiryInbox();
			const response = await submit({ topic });
			expect(mail).toHaveLength(1);
			expect(mail[0]).toMatchObject({
				from: 'support@hotaisle.app',
				to: 'hello@hotaisle.ai',
				replyTo: APPROVED.email,
				subject: `Hot Aisle | ${subject}`,
			});
			expect(mail[0].text).toContain(APPROVED.message);
			expect(mail[0].text).toContain(
				`${investor ? 'Firm' : 'Company'}  ${APPROVED.organization}`
			);
			expect(accepted).toEqual([investor]);
			const output = await response.text();
			expect(JSON.parse(output)).toMatchObject({
				result: { isError: false, structuredContent: { accepted: true, topic } },
			});
			for (const personal of [
				APPROVED.email,
				APPROVED.message,
				APPROVED.name,
				APPROVED.organization,
				'private-receipt',
			]) {
				expect(output).not.toContain(personal);
			}
		}
	);

	test.each([
		{ confirmed: undefined },
		{ confirmed: false },
		{ confirmed: 'true' },
		{ topic: 'constructor' },
		{ topic: 'unspecified' },
		{ name: ' ' },
		{ name: 'Ada\nOther' },
		{ organization: 'Co\rBcc: other@example.org' },
		{ email: 'bad-address' },
		{ email: 'ada@grokbot.com' },
		{ email: 'ada@reply.GrokBot.COM' },
		{ topic: 'investment', message: ' ' },
		{ message: 'a'.repeat(1201) },
		{ to: 'untrusted@example.org' },
		{ campaign: 'external' },
		{ token: 'private' },
	])('rejects unapproved or invalid input without sending: %o', async (fields) => {
		const { submit, mail, accepted, queries } = inquiryInbox();
		const response = await submit(fields);
		expect(await response.json()).toMatchObject({ result: { isError: true } });
		expect(queries).toEqual([]);
		expect(mail).toHaveLength(0);
		expect(accepted).toHaveLength(0);
	});

	test.each([
		'reply-only@mailbox.hotaisle-verify.invalid',
		'ada@private.InVaLiD',
		'ada@local.test',
		'ada@site.example',
		'ada@host.localhost',
		'ada@printer.local',
		'ada@example.com',
		'ada@inbox.EXAMPLE.NET',
		'ada@example.org',
		'ada@127.0.0.1',
		'ada@-bad.ai',
		'ada@bad-.ai',
		`ada@${'a'.repeat(64)}.ai`,
		'.ada@hotaisle.ai',
		'ada..reply@hotaisle.ai',
		'ada.@hotaisle.ai',
		`${'a'.repeat(65)}@hotaisle.ai`,
	])('rejects %s before DNS, delivery or conversion', async (email) => {
		const { submit, queries, mail, accepted } = inquiryInbox();
		const reply = await submit({ topic: 'investment', email });
		const output = await reply.text();
		expect(JSON.parse(output)).toMatchObject({
			result: {
				isError: true,
				content: [{ text: expect.stringContaining('Nothing was sent') }],
			},
		});
		expect(output).not.toContain(email);
		expect(queries).toEqual([]);
		expect(mail).toEqual([]);
		expect(accepted).toEqual([]);
	});

	test.each([
		{ reason: 'no records', zone: {} },
		{
			reason: 'null MX even when the domain has a web server',
			zone: {
				'hotaisle.ai MX': [{ type: 15, data: '0 .' }],
				'hotaisle.ai A': [{ type: 1, data: '1.1.1.1' }],
			},
		},
		{
			reason: 'malformed MX data despite a public address',
			zone: {
				'hotaisle.ai MX': [{ type: 15, data: 'malformed' }],
				'hotaisle.ai A': [{ type: 1, data: '1.1.1.1' }],
			},
		},
		{
			reason: 'unresolvable MX despite an address on the domain',
			zone: {
				'hotaisle.ai MX': MAIL_DNS['hotaisle.ai MX'],
				'hotaisle.ai A': [{ type: 1, data: '1.1.1.1' }],
			},
		},
		{
			reason: 'private, loopback and documentation addresses only',
			zone: {
				...MAIL_DNS,
				'mail.hotaisle.ai A': [
					{ type: 1, data: '127.0.0.1' },
					{ type: 1, data: '10.1.2.3' },
					{ type: 1, data: '192.0.2.5' },
				],
				'mail.hotaisle.ai AAAA': [
					{ type: 28, data: '::1' },
					{ type: 28, data: 'fd00::1' },
					{ type: 28, data: '2001:db8::1' },
				],
			},
		},
	] satisfies { reason: string; zone: Zone }[])('blocks $reason', async ({ zone }) => {
		const { submit, mail, accepted } = inquiryInbox(mailResolver(zone));
		const reply = await submit({});
		expect(await reply.json()).toMatchObject({ result: { isError: true } });
		expect(mail).toEqual([]);
		expect(accepted).toEqual([]);
	});

	test.each([
		{ reason: 'NXDOMAIN', response: () => Response.json({ Status: 3, TC: false }) },
		{ reason: 'SERVFAIL', response: () => Response.json({ Status: 2, TC: false }) },
		{ reason: 'truncated', response: () => Response.json({ Status: 0, TC: true }) },
		{ reason: 'malformed', response: () => new Response('{') },
		{ reason: 'redirect', response: () => Response.redirect(SITE) },
		{ reason: 'unavailable', response: () => new Response(null, { status: 503 }) },
		{
			reason: 'timeout',
			response: () => Promise.reject(new DOMException('Timed out', 'TimeoutError')),
		},
	])('fails closed on DNS $reason without assuming implicit MX', async ({ response }) => {
		const { submit, mail, accepted, queries } = inquiryInbox({
			fetch: () => Promise.resolve(response()),
		});
		const reply = await submit({});
		expect(await reply.json()).toMatchObject({ result: { isError: true } });
		expect(queries).toHaveLength(1);
		expect(mail).toEqual([]);
		expect(accepted).toEqual([]);
	});

	test.each([
		{
			reason: 'an IPv6-only backup MX',
			zone: {
				'hotaisle.ai MX': [
					{ type: 15, data: '20 mail.hotaisle.ai.' },
					{ type: 15, data: '10 missing.hotaisle.ai.' },
				],
				'mail.hotaisle.ai AAAA': [{ type: 28, data: '2606:4700:4700::1111' }],
			},
		},
		{
			reason: 'an implicit MX when the domain has no explicit MX',
			zone: { 'hotaisle.ai A': [{ type: 1, data: '1.1.1.1' }] },
		},
	] satisfies { reason: string; zone: Zone }[])('accepts $reason', async ({ zone }) => {
		const { submit, mail, accepted, queries } = inquiryInbox(mailResolver(zone));
		const reply = await submit({});
		expect(await reply.json()).toMatchObject({ result: { isError: false } });
		expect(mail.map(({ replyTo }) => replyTo)).toEqual([APPROVED.email]);
		expect(accepted).toEqual([false]);
		for (const query of queries) {
			expect(query).not.toContain('ada');
		}
	});

	test('does not report success on throttling, missing receipt or mail failure', async () => {
		const { env, submit, mail, accepted, queries } = inquiryInbox();
		env.INQUIRY_RATE_LIMIT = { limit: () => Promise.resolve({ success: false }) };
		expect(await (await submit({})).json()).toMatchObject({ result: { isError: true } });
		expect(mail).toHaveLength(0);
		expect(queries).toEqual([]);
		env.INQUIRY_RATE_LIMIT = { limit: () => Promise.resolve({ success: true }) };
		env.INQUIRY_EMAIL = { send: () => Promise.resolve({ messageId: '' }) };
		expect(await (await submit({})).json()).toMatchObject({ result: { isError: true } });
		env.INQUIRY_EMAIL = { send: () => Promise.reject(new Error(APPROVED.email)) };
		const failure = await (await submit({})).text();
		expect(JSON.parse(failure)).toMatchObject({ result: { isError: true } });
		expect(failure).not.toContain(APPROVED.email);
		expect(accepted).toHaveLength(0);
	});
});

describe('MCP access controls', () => {
	test.each(['GET', 'DELETE'])('offers no %s stream or session', async (method) => {
		const reply = await handleMcp(new Request(`${SITE}/api/mcp`, { method }));
		expect(reply.status).toBe(405);
		expect(reply.headers.get('Allow')).toBe('POST');
	});

	test.each([
		{ name: 'Origin', value: 'null', status: 403 },
		{ name: 'Origin', value: 'https://localhost.evil.test:4175', status: 403 },
		{ name: 'Sec-Fetch-Site', value: 'cross-site', status: 403 },
		{ name: 'Sec-Fetch-Site', value: 'same-origin', status: 403 },
		{ name: 'Authorization', value: 'Bearer private', status: 400 },
		{ name: 'Cookie', value: 'session=private', status: 400 },
		{ name: 'Content-Type', value: 'text/plain', status: 415 },
		{ name: 'Accept', value: 'text/event-stream', status: 406 },
	])('rejects $name: $value', async ({ name, value, status }) => {
		const reply = await send(PING, { ...LEGACY, [name]: value });
		expect(reply.status).toBe(status);
	});

	test('allows native clients without Origin and only exact same-origin browser requests', async () => {
		const env = { MCP_RATE_LIMIT: { limit: () => Promise.resolve({ success: true }) } };
		const headers = { ...LEGACY, 'CF-Connecting-IP': IP };
		const native = await handleMcp(post(PING, headers, SITE), env);
		expect(await native.json()).toEqual({ jsonrpc: '2.0', id: 0, result: {} });
		const browser = (origin: string) =>
			post(PING, { ...headers, Origin: origin, 'Sec-Fetch-Site': 'same-origin' }, SITE);
		expect((await handleMcp(browser(SITE), env)).status).toBe(200);
		expect((await handleMcp(browser('https://www.hotaisle.xyz'), env)).status).toBe(403);
	});

	test('validates the target even without Origin and never exempts a production origin', async () => {
		const foreign = await handleMcp(post(PING, LEGACY, `${SITE}.evil.test`));
		expect(foreign.status).toBe(403);
		const site = post(PING, { ...LEGACY, 'CF-Connecting-IP': IP }, SITE);
		expect((await handleMcp(site, { INQUIRY_DEV_ORIGIN: SITE })).status).toBe(503);
	});

	test('limits actual bytes even with a misleading Content-Length', async () => {
		const reply = await send(
			{ ...PING, id: 'é'.repeat(9000) },
			{ ...LEGACY, 'Content-Length': '1' }
		);
		expect(reply.status).toBe(413);
	});

	test('uses only the edge IP and fails closed before consuming the body', async () => {
		const env: McpBindings = {
			MCP_RATE_LIMIT: { limit: ({ key }) => Promise.resolve({ success: key === IP }) },
		};
		const request = (ip: string) =>
			post(PING, { ...LEGACY, 'CF-Connecting-IP': ip, 'X-Forwarded-For': IP }, SITE);
		const denied = request('192.0.2.2');
		expect((await handleMcp(denied, env)).status).toBe(429);
		expect(denied.bodyUsed).toBe(false);
		expect((await handleMcp(request(''), env)).status).toBe(503);
		expect((await handleMcp(request(IP), env)).status).toBe(200);
		env.MCP_RATE_LIMIT = { limit: () => Promise.reject(new Error('unavailable')) };
		expect((await handleMcp(request(IP), env)).status).toBe(503);
	});
});
