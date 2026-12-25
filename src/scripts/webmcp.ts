import type { WebMcpTool } from '@/scripts/webmcp-tools.ts';

interface ModelContext {
	provideContext?: (context: { tools: WebMcpTool[] }) => void | Promise<void>;
	registerTool?: (tool: WebMcpTool) => void | Promise<void>;
	waitForToolsUntil?: (ready: Promise<void>) => void;
}

interface WebMcpHost {
	modelContext?: ModelContext;
}

async function registerTools(doc: Document, context: ModelContext) {
	try {
		// WebMCP is an optional browser API. Keep its tools and model catalog out of the
		// shared page bundle on platforms that cannot use them.
		const { webMcpTools } = await import('@/scripts/webmcp-tools.ts');
		const tools = webMcpTools(doc);
		if (!context.registerTool) {
			await context.provideContext?.({ tools });
			return;
		}
		await Promise.all(
			tools.map(async (tool) => {
				try {
					await context.registerTool?.(tool);
				} catch {
					console.warn(`WebMCP could not register ${tool.name}.`);
				}
			})
		);
	} catch {
		console.warn('WebMCP tools are unavailable.');
	}
}

export function initializeWebMcpScript(doc: Document = document) {
	const context =
		(doc as Document & WebMcpHost).modelContext ??
		(doc.defaultView?.navigator as (Navigator & WebMcpHost) | undefined)?.modelContext;
	if (!(context?.registerTool || context?.provideContext)) {
		return;
	}
	const ready = registerTools(doc, context);
	context.waitForToolsUntil?.(ready);
	return ready;
}
