import { estimateModel, getRecipe, searchModels } from '@/lib/agent-catalog.ts';
import { DEFAULT_FIT_SETTINGS, MAX_SEQUENCES } from '@/lib/model-fit.ts';
import { isRecord } from '@/worker/form-request.ts';

const MODEL = {
	type: 'string',
	description: 'Model slug or full checkpoint ID returned by hotaisle_search_models.',
	minLength: 1,
	maxLength: 193,
};
const ENGINES = ['vllm', 'sglang'];
const RECIPE_ENGINES = [...ENGINES, 'llama.cpp', 'pytorch', 'demo'];
const QUERY_LIMIT = 128;

function tool(
	name: string,
	description: string,
	properties: Record<string, unknown>,
	required: string[] = []
) {
	return {
		name,
		description,
		inputSchema: { type: 'object', properties, required, additionalProperties: false },
		annotations: { readOnlyHint: true, openWorldHint: false },
	};
}

const SEARCH = tool(
	'hotaisle_search_models',
	'Search the public MI300X catalog for models, engines and private demos. Omit query to browse. Continue with nextOffset when present. Do not send private data.',
	{
		query: { type: 'string', maxLength: QUERY_LIMIT, description: 'Public model name or ID.' },
		offset: { type: 'integer', minimum: 0 },
	}
);
const ESTIMATE = tool(
	'hotaisle_estimate_fit',
	'Estimate MI300X memory and GPU count for a model with canEstimate=true.',
	{
		model: MODEL,
		engine: { type: 'string', enum: ENGINES, default: DEFAULT_FIT_SETTINGS.engine },
		precision: {
			type: 'string',
			enum: ['bf16', 'fp8'],
			default: DEFAULT_FIT_SETTINGS.precision,
		},
		context: {
			type: 'integer',
			description: 'Tokens per request, e.g. 8192 or 32768.',
			minimum: 512,
			default: DEFAULT_FIT_SETTINGS.context,
		},
		sequences: {
			type: 'integer',
			description: 'Concurrent requests.',
			minimum: 1,
			maximum: MAX_SEQUENCES,
			default: DEFAULT_FIT_SETTINGS.sequences,
		},
	},
	['model']
);
const RECIPE = tool(
	'hotaisle_get_recipe',
	'Choose an engine from recipeEngines to get setup links for a catalog recipe or private demo. Review cloud-init and get approval before renting. Nothing runs here.',
	{ model: MODEL, engine: { type: 'string', enum: RECIPE_ENGINES } },
	['model', 'engine']
);
export const AGENT_TOOLS = [SEARCH, ESTIMATE, RECIPE];

function search({ query = '', offset = 0 }: Record<string, unknown>) {
	if (
		typeof query === 'string' &&
		query.length <= QUERY_LIMIT &&
		typeof offset === 'number' &&
		Number.isSafeInteger(offset) &&
		offset >= 0
	) {
		return searchModels(query.trim(), offset);
	}
	return { error: 'Use a short model name and a nonnegative integer offset.' };
}

// Both transports accept untrusted JSON. Never interpret a tool name as a property path,
// pass arbitrary fields to the calculator, or reflect rejected input to the agent.
export function callAgentTool(name: string, input: unknown): Record<string, unknown> {
	const selected = AGENT_TOOLS.find((entry) => entry.name === name);
	if (!selected) {
		return { error: 'Unknown Hot Aisle tool.' };
	}
	if (
		!isRecord(input) ||
		selected.inputSchema.required.some((key) => !Object.hasOwn(input, key)) ||
		Object.keys(input).some((key) => !Object.hasOwn(selected.inputSchema.properties, key))
	) {
		return { error: 'Pass only the fields in the tool schema. Never include credentials.' };
	}
	if (selected === SEARCH) {
		return search(input);
	}
	const { model, ...options } = input;
	if (typeof model !== 'string' || !model.trim() || model.length > MODEL.maxLength) {
		return { error: 'Choose a model from hotaisle_search_models.' };
	}
	if (selected === ESTIMATE) {
		return estimateModel(model, options);
	}
	const { engine } = options;
	if (
		engine !== 'vllm' &&
		engine !== 'sglang' &&
		engine !== 'llama.cpp' &&
		engine !== 'pytorch' &&
		engine !== 'demo'
	) {
		return { error: 'Choose vllm, sglang, llama.cpp, pytorch or demo.' };
	}
	return getRecipe(model, engine);
}
