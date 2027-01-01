import { CLOUD_INIT_PATH } from '@/lib/fit-cloud-init.ts';
import { MODEL_LOOKUP_PATH } from '@/lib/fit-models.ts';
import { INQUIRY_PATHS } from '@/lib/inquiry.ts';
import { parseMachineStatusEvent } from '@/lib/machine-status.ts';
import { legacyDemoYamlPath, legacyRecipesUrl } from '@/lib/recipes.ts';
import { METRICS_PATH, SITE_ORIGINS } from '@/lib/site-counts.ts';
import { countCloudInit } from '@/worker/cloud-init-counts.ts';
import { handleFitCloudInit } from '@/worker/fit-cloud-init.ts';
import type { InquiryBindings } from '@/worker/inquiry.ts';
import { handleInquiry } from '@/worker/inquiry.ts';
import type { McpBindings } from '@/worker/mcp.ts';
import { handleMcp } from '@/worker/mcp.ts';
import type { ModelFitBindings } from '@/worker/model-fit.ts';
import { handleModelFit } from '@/worker/model-fit.ts';
import type { AttributionBindings } from '@/worker/rental-attribution.ts';
import {
	countAcceptedInquiry,
	handlePageCounts,
	handleRentalAttribution,
} from '@/worker/rental-attribution.ts';
import { handleTerminalRequest } from '@/worker/terminal.ts';

const BAD_REQUEST_STATUS = 400;
const FORBIDDEN_STATUS = 403;
const INTERNAL_SERVER_ERROR_STATUS = 500;
const METHOD_NOT_ALLOWED_STATUS = 405;
const NO_CONTENT_STATUS = 204;
const SWITCHING_PROTOCOLS_STATUS = 101;
const UPGRADE_REQUIRED_STATUS = 426;
const API_BASE_PATH = '/api';
const HOTAISLE_SECRET_HEADER = 'x-hotaisle-auth';
const HUB_OBJECT_NAME = 'global-machine-status-hub';
const HUB_SOCKET_TAG = 'machine-status-client';
const HUB_BROADCAST_PATH = '/broadcast';
const HUB_CONNECT_PATH = '/connect';
const MACHINE_STATUS_PATH = `${API_BASE_PATH}/machine-status`;
const WEBSOCKET_PATH = `${API_BASE_PATH}/ws`;
const TERMINAL_PATH = `${API_BASE_PATH}/terminal`;

interface Env extends InquiryBindings, AttributionBindings, McpBindings, ModelFitBindings {
	ASSETS: FetcherLike;
	HOTAISLE_WEBSITE_SECRET?: string;
	MACHINE_STATUS_HUB: DurableObjectNamespaceLike;
}

interface ExecutionContextLike {
	passThroughOnException?: () => void;
	waitUntil: (promise: Promise<unknown>) => void;
}

const worker = {
	async fetch(request: Request, env?: Env, _ctx?: ExecutionContextLike): Promise<Response> {
		const requestUrl = new URL(request.url);
		const destination = legacyRecipesUrl(requestUrl);
		if (destination) {
			return Response.redirect(destination, 301);
		}

		const countInquiry = (investor: boolean) => {
			if (SITE_ORIGINS.includes(requestUrl.origin)) {
				_ctx?.waitUntil(countAcceptedInquiry(env, investor));
			}
		};
		if (requestUrl.pathname === '/api/mcp') {
			return await handleMcp(request, env, countInquiry);
		}

		if (requestUrl.pathname === CLOUD_INIT_PATH) {
			const reply = handleFitCloudInit(request, requestUrl.searchParams);
			_ctx?.waitUntil(countCloudInit(request, requestUrl, reply, env));
			return reply;
		}

		if (requestUrl.pathname === MODEL_LOOKUP_PATH) {
			return await handleModelFit(request, env);
		}

		if (requestUrl.pathname === METRICS_PATH) {
			return await handlePageCounts(request, env);
		}

		if (requestUrl.pathname === '/api/attribution') {
			return await handleRentalAttribution(request, env);
		}

		if (
			requestUrl.pathname === INQUIRY_PATHS.contact ||
			requestUrl.pathname === INQUIRY_PATHS.investor
		) {
			const reply = await handleInquiry(request, env);
			if (reply.status === 200) {
				countInquiry(requestUrl.pathname === INQUIRY_PATHS.investor);
			}
			return reply;
		}

		if (requestUrl.pathname === MACHINE_STATUS_PATH) {
			return await handleEventRequest(request, env);
		}

		if (requestUrl.pathname === WEBSOCKET_PATH) {
			return await handleWebSocketRequest(request, env);
		}

		if (requestUrl.pathname === TERMINAL_PATH) {
			return handleTerminalRequest(request, env);
		}

		if (!env?.ASSETS) {
			return new Response('Static asset binding is unavailable', {
				status: INTERNAL_SERVER_ERROR_STATUS,
			});
		}

		const path = legacyDemoYamlPath(requestUrl.pathname);
		let assetRequest = request;
		if (path !== requestUrl.pathname) {
			requestUrl.pathname = path;
			assetRequest = new Request(requestUrl, request);
		}
		const asset = await env.ASSETS.fetch(assetRequest);
		if (requestUrl.pathname.endsWith('.yaml')) {
			_ctx?.waitUntil(countCloudInit(request, requestUrl, asset, env));
		}
		return asset;
	},
};

export default worker;
export { ModelFitLimiter } from '@/worker/model-fit-limiter.ts';

export class MachineStatusHub {
	private readonly state: DurableObjectState;

	constructor(state: DurableObjectState, _env: Env) {
		this.state = state;
	}

	async fetch(request: Request): Promise<Response> {
		const requestUrl = new URL(request.url);

		if (requestUrl.pathname === HUB_CONNECT_PATH) {
			return this.handleConnectionRequest(request);
		}

		if (requestUrl.pathname === HUB_BROADCAST_PATH) {
			return await this.handleBroadcastRequest(request);
		}

		return new Response('Not found', { status: 404 });
	}

	webSocketClose(webSocket: WebSocket, _code: number, _reason: string, _wasClean: boolean): void {
		this.discardSocket(webSocket);
	}

	webSocketError(webSocket: WebSocket, _error: unknown): void {
		this.discardSocket(webSocket);
	}

	webSocketMessage(_webSocket: WebSocket, _message: string | ArrayBuffer): void {
		// Clients do not send messages to the hub.
	}

	private handleConnectionRequest(request: Request): Response {
		if (request.method !== 'GET') {
			return createMethodNotAllowedResponse('GET');
		}

		const upgradeHeader = request.headers.get('Upgrade');
		if (upgradeHeader?.toLowerCase() !== 'websocket') {
			return new Response('Expected Upgrade: websocket', { status: UPGRADE_REQUIRED_STATUS });
		}

		const webSocketPair = new WebSocketPair();
		const [clientSocket, serverSocket] = webSocketPair;

		this.state.acceptWebSocket(serverSocket, [HUB_SOCKET_TAG]);

		return new Response(null, {
			status: SWITCHING_PROTOCOLS_STATUS,
			webSocket: clientSocket,
		});
	}

	private async handleBroadcastRequest(request: Request): Promise<Response> {
		if (request.method !== 'POST') {
			return createMethodNotAllowedResponse('POST');
		}

		const payload = await parseJsonBody(request);
		const event = parseMachineStatusEvent(payload);
		if (!event) {
			return new Response('Invalid machine status payload', { status: BAD_REQUEST_STATUS });
		}

		const message = JSON.stringify(event);

		for (const socket of this.state.getWebSockets(HUB_SOCKET_TAG)) {
			if (socket.readyState !== WebSocket.OPEN) {
				continue;
			}

			try {
				socket.send(message);
			} catch {
				socket.close(1011, 'Broadcast failed');
			}
		}

		return new Response(null, { status: NO_CONTENT_STATUS });
	}

	private discardSocket(webSocket: WebSocket): void {
		try {
			webSocket.close();
		} catch {
			// Ignore already-closed sockets.
		}
	}
}

async function handleEventRequest(request: Request, env?: Env): Promise<Response> {
	if (request.method !== 'POST') {
		return createMethodNotAllowedResponse('POST');
	}

	if (!env) {
		return new Response('Missing worker environment', { status: INTERNAL_SERVER_ERROR_STATUS });
	}

	const machineStatusSecret = env.HOTAISLE_WEBSITE_SECRET;
	if (!machineStatusSecret) {
		return new Response('Missing HOTAISLE_WEBSITE_SECRET binding', {
			status: INTERNAL_SERVER_ERROR_STATUS,
		});
	}

	const providedSecret = request.headers.get(HOTAISLE_SECRET_HEADER);
	if (providedSecret !== machineStatusSecret) {
		return new Response('Forbidden', { status: FORBIDDEN_STATUS });
	}

	const payload = await parseJsonBody(request);
	const event = parseMachineStatusEvent(payload);
	if (!event) {
		return new Response('Invalid machine status payload', { status: BAD_REQUEST_STATUS });
	}

	const hubObjectId = env.MACHINE_STATUS_HUB.idFromName(HUB_OBJECT_NAME);
	const hubObject = env.MACHINE_STATUS_HUB.get(hubObjectId);

	return await hubObject.fetch(`https://machine-status.internal${HUB_BROADCAST_PATH}`, {
		body: JSON.stringify(event),
		headers: {
			'content-type': 'application/json',
		},
		method: 'POST',
	});
}

async function handleWebSocketRequest(request: Request, env?: Env): Promise<Response> {
	if (request.method !== 'GET') {
		return createMethodNotAllowedResponse('GET');
	}

	if (!env) {
		return new Response('Missing worker environment', { status: INTERNAL_SERVER_ERROR_STATUS });
	}

	const hubObjectId = env.MACHINE_STATUS_HUB.idFromName(HUB_OBJECT_NAME);
	const hubObject = env.MACHINE_STATUS_HUB.get(hubObjectId);

	return await hubObject.fetch(`https://machine-status.internal${HUB_CONNECT_PATH}`, {
		headers: request.headers,
		method: request.method,
	});
}

function createMethodNotAllowedResponse(allowedMethod: string): Response {
	return new Response('Method not allowed', {
		headers: {
			allow: allowedMethod,
		},
		status: METHOD_NOT_ALLOWED_STATUS,
	});
}

async function parseJsonBody(request: Request): Promise<unknown> {
	try {
		return await request.json();
	} catch {
		return null;
	}
}
