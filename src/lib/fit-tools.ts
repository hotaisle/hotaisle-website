import { supportsCloudInit } from '@/lib/fit-cloud-init.ts';
import { recipeBlocked } from '@/lib/fit-launch.ts';
import type { FitEstimate } from '@/lib/model-fit.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import { HY41_MODEL, QWEN3_MODEL } from '@/lib/serving-recipes.ts';

export const TOOL_PARSER = '--tool-call-parser';
export const AUTO_TOOLS = '--enable-auto-tool-choice';
export const TOOL_LABELS = {
	enabled: 'Tool calling enabled',
	omp: 'Tool calling with omp',
} as const;
export type ToolCalling = keyof typeof TOOL_LABELS;

// Match reviewed chat templates, not model families: Qwen3 Coder emits XML,
// while the original Qwen3 checkpoints use JSON inside <tool_call>.
export function toolParsers(checkpoint: string, engine: ServingRecipe['engine']) {
	const qwen = engine === 'vLLM' ? 'hermes' : 'qwen';
	switch (checkpoint) {
		case 'meta-llama/Llama-3.3-70B-Instruct':
			return { tool: engine === 'vLLM' ? 'llama3_json' : 'llama3' };
		case 'Qwen/Qwen3-Coder-30B-A3B-Instruct':
			return { tool: 'qwen3_coder' };
		case 'Qwen/Qwen2.5-72B-Instruct':
		case 'Qwen/Qwen3-235B-A22B-Instruct-2507':
			return { tool: qwen };
		case 'Qwen/Qwen3-8B':
		case 'Qwen/Qwen3-14B':
		case 'Qwen/Qwen3-32B':
		case QWEN3_MODEL:
			return { tool: qwen, reasoning: 'qwen3' };
		case HY41_MODEL:
			// High reasoning can emit a plain-text tool tag instead of a structured call.
			return { tool: 'hy_v4', reasoning: 'hy_v4', reasoningEffort: 'no_think' };
		default:
			return;
	}
}

export function presetTools(checkpoint: string, fit: FitEstimate): ToolCalling | undefined {
	if (fit.command && supportsCloudInit(fit.gpus) && toolParsers(checkpoint, fit.engineName)) {
		return 'omp';
	}
}

export function recipeTools(recipe: ServingRecipe): ToolCalling | undefined {
	if (recipe.manualOnly || recipeBlocked(recipe)) {
		return;
	}
	const { checkpoint, commands, engine, example, gpus } = recipe;
	const [head] = commands;
	const parser = head.includes(TOOL_PARSER);
	if (parser && (engine === 'SGLang' || head.includes(AUTO_TOOLS))) {
		return 'enabled';
	}
	// Only a reviewed VM configuration can gain flags through the omp option.
	if (example && supportsCloudInit(gpus) && (parser || toolParsers(checkpoint, engine))) {
		return 'omp';
	}
}
