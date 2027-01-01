import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import type { GgufVariant } from '@/lib/step-gguf.ts';
import {
	dockerRun,
	LINE,
	pinnedImage,
	pinnedRevision,
	singleQuote,
} from '@/worker/recipe-commands.ts';
import { withRecipeTest } from '@/worker/recipe-tests.ts';

export const LLAMA_IMAGE = pinnedImage(
	'ghcr.io/ggml-org/llama.cpp@sha256:1fc689dfb93c8a0a74d412aded481bf3c3da14e80c723c11bea255f7e09a5fb7'
);
const PORT = 8080;
const LAUNCH_VERSION = '1.2.0-dev (b13741, 96585a55b)';
const PROMPT = 'What is 19 plus 23? Give just the number.';

function ggufDownload(spec: GgufVariant) {
	const { checkpoint, precision, source } = spec;
	const revision = pinnedRevision(checkpoint);
	if ('file' in spec) {
		const download = [
			'curl --fail --location --create-dirs',
			`--output '${precision}/${spec.file}'`,
			`'https://huggingface.co/${spec.repository}/resolve/${revision}/${spec.file}'`,
		].join(LINE);
		return {
			download,
			file: spec.file,
			note: `Start in an empty directory with space for the ${precision} GGUF and the ROCm image. This text-only launch uses one file, without the vision projector or draft model.`,
		};
	}
	const { shards } = spec;
	const last = String(shards).padStart(5, '0');
	const file = (part: string) => `step3p5_flash_${precision}-${part}-of-${last}.gguf`;
	const download = [
		'curl --fail --fail-early --location --parallel --parallel-max 4 --create-dirs',
		`--output '${precision}/${file('#1')}'`,
		`'${source}/resolve/${revision}/${file(`[00001-${last}]`)}'`,
	].join(LINE);
	return {
		download,
		file: file('00001'),
		note: `Start in an empty directory with space for ${shards} ${precision} GGUF shards and the ROCm image. The server loads all shards from the first file.`,
	};
}

export function llamaCppRecipe(spec: GgufVariant): ServingRecipe {
	const { checkpoint, gpus, precision, repository, source } = spec;
	const { file, download, note } = ggufDownload(spec);
	const devices = gpus === 1 ? '0' : '0,1';
	const serve = [
		dockerRun(PORT),
		`-e ROCR_VISIBLE_DEVICES=${devices} -v "$PWD/${precision}:/models:ro"`,
		`--entrypoint /app/llama-server ${LLAMA_IMAGE}`,
		`--model /models/${file}`,
		`--alias ${repository}`,
		`--host 0.0.0.0 --port ${PORT} --cors-origins localhost`,
		'--gpu-layers all --fit off --split-mode layer',
		'--ctx-size 131072 --parallel 64 --kv-unified --verbosity 4',
	].join(LINE);
	const payload = {
		model: repository,
		temperature: 0,
		messages: [{ role: 'user', content: PROMPT }],
		max_tokens: 2048,
	};
	return withRecipeTest({
		engine: 'llama.cpp',
		checkpoint,
		precision,
		variant: `GGUF ${precision}`,
		servedModelName: repository,
		launchVersion: LAUNCH_VERSION,
		gpus,
		manualOnly: true,
		runtime: 'Docker',
		port: PORT,
		source,
		trustRemoteCode: false,
		commands: [`${download} &&\n${serve}`],
		checkCommand: `curl --fail --noproxy '*' http://127.0.0.1:${PORT}/v1/chat/completions${LINE}--json ${singleQuote(JSON.stringify(payload))}`,
		note: `${note} Its 64 slots share a 131,072-token context. Wait for “model loaded”, then check that the assistant’s answer is 42.`,
	});
}
