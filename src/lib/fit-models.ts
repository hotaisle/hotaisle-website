import type glm from '@/data/recipes/glm.json';
import presets from '@/data/recipes/models.json';

export const MODEL_LOOKUP_PATH = '/api/model-fit';
export const MODEL_REFRESH_MESSAGE =
	'This calculator can’t read the model data. Refresh the page and load the model again.';

// Only accept a repository root. This ID is used in both a fixed-origin Hub request
// and a shell command, so don't allow paths, flags, escapes or revision syntax.
const REPOSITORY =
	/^(?:https:\/\/huggingface\.co\/)?(?<id>[a-zA-Z0-9][\w.-]{0,95}\/[a-zA-Z0-9][\w.-]{0,95})\/?$/u;
const INVALID_PART = /\.\.|--|[.-](?:\/|$)|\.git$/u;
export const MODEL_REVISION = /^[0-9a-f]{40}$/u;

export function repositoryId(input: unknown): string | undefined {
	if (typeof input !== 'string') {
		return;
	}
	const id = REPOSITORY.exec(input.trim())?.groups?.id;
	return id && !INVALID_PART.test(id) ? id : undefined;
}

interface ModelShape {
	gated?: boolean;
	headDim: number;
	heads: number;
	hidden: number;
	id: string;
	kvHeads: number;
	layers: number;
	maxContext: number;
	revision: string;
	tied: boolean;
	vocab: number;
}

export interface ParameterModel extends ModelShape {
	checkpoint?: never;
	parameters: number;
}

export interface RecurrentState {
	stateBytesPerRequest: number;
	stateHeads: number;
}

export interface HybridCache extends RecurrentState {
	bytesPerTokenPerGpu: number;
}

export interface CacheLayout {
	hybrid?: HybridCache;
	linear?: RecurrentState & { convolutionOnly?: boolean };
	mlaBytesPerTokenPerGpu?: number;
	// The top-level KV dimensions describe only layers retaining the full context.
	window?: Pick<ModelShape, 'headDim' | 'kvHeads' | 'layers'> & { tokens: number };
}

interface CheckpointModel extends ModelShape {
	checkpoint: CacheLayout & {
		bytes: number;
		precision: string;
		sglang?: keyof typeof glm.profiles;
	};
}

export type FitModel = ParameterModel | CheckpointModel;

// File sizes alone can't establish a cache layout or a launch configuration.
export interface WeightSummary {
	id: string;
	revision: string;
	weightBytes: number;
}

export type LookupModel = FitModel | WeightSummary;

// Snapshots of the Hugging Face safetensors totals and transformer configs.
// Use total parameters, including inactive MoE experts, for resident weights.
export const FIT_MODELS: readonly ParameterModel[] = presets.shapes.flatMap(
	({ models, ...shape }) =>
		models.map(({ id, revision, gated }: Pick<ParameterModel, 'id' | 'revision' | 'gated'>) => {
			if (!MODEL_REVISION.test(revision)) {
				throw new Error(`Missing pinned revision for ${id}`);
			}
			return { id, revision, ...presets.defaults, ...shape, ...(gated && { gated }) };
		})
);

export function presetModel(id: string) {
	return FIT_MODELS.find((model) => model.id.toLowerCase() === id.toLowerCase());
}
