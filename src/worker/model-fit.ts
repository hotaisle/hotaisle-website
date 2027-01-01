import { LAUNCH_BLOCKED, launchBlocked, recipeBlocked } from '@/lib/fit-launch.ts';
import type { LookupModel } from '@/lib/fit-models.ts';
import { MODEL_REFRESH_MESSAGE, repositoryId } from '@/lib/fit-models.ts';
import { openUncensoredModel } from '@/lib/open-uncensored.ts';
import { isPenance } from '@/lib/penance.ts';
import { withRecipeMemory } from '@/lib/recipe-snapshots.ts';
import type { RecipeLink, ServingRecipe } from '@/lib/serving-recipes.ts';
import { parseRecipeURL, SGLANG_ROOT } from '@/lib/serving-recipes.ts';
import { GGUF_UNAVAILABLE, ggufVariant, STEP_FLASH, STEP_GGUF } from '@/lib/step-gguf.ts';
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

// Refuse known stock commands before contacting the live API. GLM-5.3 also
// has a separate, unaffected BF16 selection on the same page.
function checkStockLaunch(link: RecipeLink) {
	if (link.engine !== 'vLLM' || link.template) {
		return;
	}
	const variant = link.page.searchParams.get('variant');
	if (
		ggufVariant(link.id) ||
		(link.id === STEP_FLASH && STEP_GGUF.some((spec) => spec.variant === variant))
	) {
		throw new ModelLookupError(GGUF_UNAVAILABLE);
	}
	const checkpoint = variant === 'fp8' ? `${link.id}-FP8` : link.id;
	if (
		(!variant || variant === 'default' || variant === 'fp8') &&
		launchBlocked(checkpoint, 'vLLM')
	) {
		throw new ModelLookupError(LAUNCH_BLOCKED);
	}
}

async function lookupRecipe(body: Record<string, unknown>, hubFetch: HubFetch) {
	const link = parseRecipeURL(body.recipe);
	if (!link) {
		throw new ModelLookupError(
			'Paste a model page link from vLLM Recipes or the SGLang Cookbook.'
		);
	}
	checkStockLaunch(link);
	if (body.example === true || link.template) {
		const example =
			link.engine === 'vLLM' && !link.template
				? VLLM_EXAMPLE_IDS.get(link.page.href)
				: link.id;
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
		return recipe.manualOnly ? recipe : { ...recipe, example };
	}
	requireLiveCheckpoint(link.id);
	const live =
		link.engine === 'SGLang' ? loadSglangRecipe(link) : await loadVllmRecipe(link, hubFetch);
	requireLiveCheckpoint(live.checkpoint);
	return live;
}

function requireLiveCheckpoint(id: string) {
	if (isPenance(id)) {
		throw new ModelLookupError('Choose the paired Penance recipe from the model menu.');
	}
	if (openUncensoredModel(id)) {
		throw new ModelLookupError('Choose the OpenUncensored checkpoint from the model menu.');
	}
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

async function recipeResult(body: Record<string, unknown>, hubFetch: HubFetch) {
	const resolved = await lookupRecipe(body, hubFetch);
	if (resolved.engine === 'vLLM' && ggufVariant(resolved.checkpoint)) {
		return result(422, { error: GGUF_UNAVAILABLE });
	}
	if (recipeBlocked(resolved)) {
		return result(422, { error: LAUNCH_BLOCKED });
	}
	const recipe = withRecipeMemory(resolved);
	if (recipe.memory?.layout?.window && body.supportsWindow !== true) {
		return result(422, { error: MODEL_REFRESH_MESSAGE });
	}
	return result(200, { recipe });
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
			return await recipeResult(body, hubFetch);
		}
		const gguf = typeof body.model === 'string' && ggufVariant(body.model);
		const id = gguf && 'file' in gguf ? gguf.checkpoint : repositoryId(body.model);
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
