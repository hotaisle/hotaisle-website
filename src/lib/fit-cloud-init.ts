import type { ParameterModel } from '@/lib/fit-models.ts';
import { MODEL_LOOKUP_PATH } from '@/lib/fit-models.ts';
import type { FitSettings } from '@/lib/model-fit.ts';

export const CLOUD_INIT_PATH = `${MODEL_LOOKUP_PATH}/cloud-init.yaml`;
export const FIT_ORIGIN = 'https://hotaisle.xyz';
export const REMOTE_CODE_START =
	'This model runs code from its publisher. Review the code at the pinned revision, then run `sudo hotaisle-fit` over SSH to start the server.';
const CLOUD_INIT_INTRO =
	'Cloud-init is a tool that sets up a virtual machine the first time it starts. This YAML file tells it how to prepare your model server.';

export function supportsCloudInit(gpus: number | null) {
	return gpus === 1 || gpus === 2 || gpus === 4;
}

export function cloudInitUsage() {
	return `${CLOUD_INIT_INTRO} Review the file, then paste its URL into Custom cloud-init when you create the VM in the Hot Aisle web console.`;
}

export function cloudInitStart(gated?: boolean) {
	return gated
		? 'After Hugging Face approves access, connect over SSH and run `sudo hotaisle-fit`. Enter a read-only token at the prompt, never in the URL or YAML.'
		: 'Docker or Podman downloads the model and starts the server on boot. Check progress over SSH with `sudo journalctl -fu hotaisle-fit`.';
}

export function modelCloudInitPath(model: ParameterModel, settings: FitSettings) {
	const { engine, precision, context, sequences } = settings;
	const params = new URLSearchParams({
		model: model.id,
		engine,
		precision,
		context: String(context),
		sequences: String(sequences),
	});
	return `${CLOUD_INIT_PATH}?${params}`;
}

export function recipeCloudInitPath(recipe: string, node: number) {
	return `${CLOUD_INIT_PATH}?${new URLSearchParams({ recipe, node: String(node) })}`;
}
