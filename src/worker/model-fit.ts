import type { FitModel } from '@/lib/fit-models.ts';
import {
	MODEL_EMAIL_PATH,
	MODEL_REFRESH_MESSAGE,
	presetModel,
	repositoryId,
} from '@/lib/fit-models.ts';
import { parseSettings } from '@/lib/model-fit.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import { parseRecipeURL } from '@/lib/serving-recipes.ts';
import { fitExample } from '@/worker/fit-examples.ts';
import { formRequestError, isRecord, readBoundedJson, validEmail } from '@/worker/form-request.ts';
import type { HubFetch } from '@/worker/hugging-face.ts';
import { loadFitModel, ModelLookupError } from '@/worker/hugging-face.ts';
import type { EmailBinding, InquiryBindings } from '@/worker/inquiry.ts';
import type { SetupMessage } from '@/worker/model-fit-email.ts';
import { setupMessage } from '@/worker/model-fit-email.ts';
import { loadSglangRecipe } from '@/worker/sglang-recipes.ts';
import { loadVllmRecipe } from '@/worker/vllm-recipes.ts';

export interface ModelFitBindings {
	INQUIRY_DEV_ORIGIN?: string;
	MODEL_FIT_EMAIL?: EmailBinding<SetupMessage>;
	MODEL_FIT_EMAIL_LIMIT?: InquiryBindings['INQUIRY_RATE_LIMIT'];
	MODEL_FIT_LIMIT?: InquiryBindings['INQUIRY_RATE_LIMIT'];
}

function result(
	status: number,
	body?: { model: FitModel } | { recipe: ServingRecipe } | { error: string }
) {
	return Response.json(body ?? { accepted: status === 200 }, {
		status,
		headers: { 'Cache-Control': 'no-store' },
	});
}

// Limit repeated deliveries without putting addresses into rate-limit keys.
async function recipientKey(email: string) {
	const bytes = new TextEncoder().encode(email.toLowerCase());
	const digest = await crypto.subtle.digest('SHA-256', bytes);
	return `recipient:${new Uint8Array(digest).toHex()}`;
}

async function emailSetup(id: string, body: Record<string, unknown>, env: ModelFitBindings) {
	// Only local presets are approved for email. Never resolve a recipient's
	// launch commands from client-supplied metadata or a live repository.
	const model = presetModel(id);
	if (!(model && validEmail(body.email)) || body.fax) {
		return result(400);
	}
	if (model.revision !== body.revision) {
		return result(409);
	}
	if (!(env.MODEL_FIT_EMAIL && env.MODEL_FIT_EMAIL_LIMIT)) {
		return result(503);
	}
	const key = await recipientKey(body.email);
	if (!(await env.MODEL_FIT_EMAIL_LIMIT.limit({ key })).success) {
		return result(429);
	}
	const settings = parseSettings(model, body);
	const message = settings && setupMessage(body.email, model, settings);
	if (!message) {
		return result(400);
	}
	const receipt = await env.MODEL_FIT_EMAIL.send(message);
	if (!receipt.messageId) {
		return result(503);
	}
	if (env.INQUIRY_DEV_ORIGIN) {
		console.log('Setup saved locally instead of sent. See .cloudflare/tmp/email/');
	}
	return result(200);
}

async function lookupRecipe(body: Record<string, unknown>, hubFetch: HubFetch) {
	const link = parseRecipeURL(body.recipe);
	if (!link) {
		throw new ModelLookupError(
			'Paste a model page link from vLLM Recipes or the SGLang Cookbook.'
		);
	}
	if (body.example === true) {
		const recipe = fitExample(link.id);
		if (recipe?.engine !== link.engine) {
			throw new ModelLookupError('Choose a recipe from the model menu.');
		}
		return { ...recipe, example: link.id };
	}
	return link.engine === 'SGLang' ? loadSglangRecipe(link) : await loadVllmRecipe(link, hubFetch);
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
	const email = new URL(request.url).pathname === MODEL_EMAIL_PATH;
	const limiter = email ? env?.MODEL_FIT_EMAIL_LIMIT : env?.MODEL_FIT_LIMIT;
	if (!(env && limiter)) {
		return result(503);
	}
	try {
		const key = `ip:${request.headers.get('CF-Connecting-IP') ?? 'unavailable'}`;
		if (!(await limiter.limit({ key })).success) {
			return result(429);
		}
		const body = await readBoundedJson(request, 2048).catch(() => null);
		if (!isRecord(body)) {
			return result(400);
		}
		if (!email && 'recipe' in body) {
			return result(200, { recipe: await lookupRecipe(body, hubFetch) });
		}
		const id = repositoryId(body.model);
		if (!id) {
			return result(400);
		}
		if (email) {
			return await emailSetup(id, body, env);
		}
		const model = await loadFitModel(id, hubFetch);
		// Older calculators would treat a replicated MLA cache as standard KV heads.
		if (
			model.checkpoint &&
			(body.supportsCheckpoints !== true ||
				(model.checkpoint.mlaBytesPerTokenPerGpu && body.supportsMla !== true))
		) {
			return result(422, { error: MODEL_REFRESH_MESSAGE });
		}
		return result(200, { model });
	} catch (error) {
		if (error instanceof ModelLookupError) {
			return result(error.status, { error: error.message });
		}
		return result(503);
	}
}
