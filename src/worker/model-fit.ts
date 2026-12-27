import type { LookupModel } from '@/lib/fit-models.ts';
import { MODEL_REFRESH_MESSAGE, repositoryId } from '@/lib/fit-models.ts';
import { withRecipeMemory } from '@/lib/recipe-snapshots.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import { parseRecipeURL, SGLANG_ROOT } from '@/lib/serving-recipes.ts';
import { fitExample, VLLM_EXAMPLE_IDS } from '@/worker/fit-examples.ts';
import { formRequestError, isRecord, readBoundedJson } from '@/worker/form-request.ts';
import type { HubFetch } from '@/worker/hugging-face.ts';
import { loadFitModel, ModelLookupError } from '@/worker/hugging-face.ts';
import { loadSglangRecipe } from '@/worker/sglang-recipes.ts';
import { loadVllmRecipe } from '@/worker/vllm-recipes.ts';

export interface ModelFitBindings {
	INQUIRY_DEV_ORIGIN?: string;
	MODEL_FIT_LIMITS?: { getByName: (name: string) => FetcherLike };
}

function result(
	status: number,
	body?: { model: LookupModel } | { recipe: ServingRecipe } | { error: string }
) {
	return Response.json(body ?? { accepted: false }, {
		status,
		headers: { 'Cache-Control': 'no-store' },
	});
}

async function checkLimit(env: ModelFitBindings, ip: string) {
	if (!env.MODEL_FIT_LIMITS) {
		return result(503);
	}
	const bytes = new TextEncoder().encode(ip.toLowerCase());
	const digest = await crypto.subtle.digest('SHA-256', bytes);
	const limiter = env.MODEL_FIT_LIMITS.getByName(`ip:${new Uint8Array(digest).toHex()}`);
	const { status } = await limiter.fetch('https://model-fit.internal/');
	if (status !== 204) {
		return result(status === 429 ? 429 : 503);
	}
}

async function lookupRecipe(body: Record<string, unknown>, hubFetch: HubFetch) {
	const link = parseRecipeURL(body.recipe);
	if (!link) {
		throw new ModelLookupError(
			'Paste a model page link from vLLM Recipes or the SGLang Cookbook.'
		);
	}
	if (body.example === true || link.template) {
		const example = link.engine === 'vLLM' ? VLLM_EXAMPLE_IDS.get(link.page.href) : link.id;
		const recipe = fitExample(example);
		// The cookbook menu uses a default selector, but must never borrow a
		// template's installer just because the URL has the same model ID.
		const cookbook = link.engine === 'SGLang' && !link.template;
		if (
			recipe?.engine !== link.engine ||
			(cookbook ? !recipe.source.startsWith(SGLANG_ROOT) : recipe.source !== link.page.href)
		) {
			throw new ModelLookupError('Choose a recipe from the model menu.');
		}
		return { ...recipe, example };
	}
	return link.engine === 'SGLang' ? loadSglangRecipe(link) : await loadVllmRecipe(link, hubFetch);
}

// Older calculators would treat replicated, windowed or recurrent caches as standard KV heads.
function supportsModel(body: Record<string, unknown>, model: LookupModel) {
	if ('weightBytes' in model) {
		return body.supportsWeightsOnly === true;
	}
	const { checkpoint } = model;
	return (
		!checkpoint ||
		(body.supportsCheckpoints === true &&
			(!checkpoint.linear || body.supportsLinear === true) &&
			(!checkpoint.window || body.supportsWindow === true) &&
			(!checkpoint.mlaBytesPerTokenPerGpu || body.supportsMla === true))
	);
}

export async function handleModelFit(
	request: Request,
	env?: ModelFitBindings,
	hubFetch: HubFetch = fetch
): Promise<Response> {
	const status = formRequestError(request, env?.INQUIRY_DEV_ORIGIN);
	if (status) {
		return result(status);
	}
	if (!env) {
		return result(503);
	}
	try {
		const ip = request.headers.get('CF-Connecting-IP') ?? 'unavailable';
		const denied = await checkLimit(env, ip);
		if (denied) {
			return denied;
		}
		const body = await readBoundedJson(request, 2048).catch(() => null);
		if (!isRecord(body)) {
			return result(400);
		}
		if ('recipe' in body) {
			const recipe = withRecipeMemory(await lookupRecipe(body, hubFetch));
			if (recipe.memory?.layout?.window && body.supportsWindow !== true) {
				return result(422, { error: MODEL_REFRESH_MESSAGE });
			}
			return result(200, { recipe });
		}
		const id = repositoryId(body.model);
		if (!id) {
			return result(400);
		}
		const model = await loadFitModel(id, hubFetch);
		return supportsModel(body, model)
			? result(200, { model })
			: result(422, { error: MODEL_REFRESH_MESSAGE });
	} catch (error) {
		if (error instanceof ModelLookupError) {
			return result(error.status, { error: error.message });
		}
		return result(503);
	}
}
