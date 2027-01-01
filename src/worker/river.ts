import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import { RIVER_MODEL, RIVER_SOURCE } from '@/lib/serving-recipes.ts';
import { pinnedImage, pinnedRevision } from '@/worker/recipe-commands.ts';

// The image supplies ROCm PyTorch, Transformers and safetensors, not a vLLM server.
export const RIVER_IMAGE = pinnedImage(
	'vllm/vllm-openai-rocm@sha256:84d624a56f77ef63dbe36063550838b510e7e7f088a00643669f1b4b56a044f1'
);
const RUNNER = 'https://hotaisle.xyz/assets/will-it-fit/experiments/model/river.py';
const SHA256 = '9a197b83cc0a10a3d2bc84404817b36a40924226c22eb35a310e550504cf2256';
const DIRECTORY = `dir="\${RIVER_DIR:-$PWD/river-1-base}"`;
const VERIFY = `printf '%s  %s\\n' ${SHA256} "$dir/runner.py" | sha256sum --check --status`;

export function riverRecipe(): ServingRecipe {
	const revision = pinnedRevision(RIVER_MODEL);
	return {
		checkpoint: RIVER_MODEL,
		source: RIVER_SOURCE,
		engine: 'PyTorch',
		launchVersion: '2.14.0+rocm10.1.0',
		task: 'BF16 completion with NVMe offload',
		precision: 'BF16',
		gpus: 8,
		runtime: 'Docker',
		manualOnly: true,
		trustRemoteCode: true,
		port: null,
		spx: true,
		note: 'Experimental text completion, not a chat server. We generated one token on eight MI300Xs by fetching the weights needed for that prompt. The commands below download the entire checkpoint first. Generation is slow. Use up to 128 prompt tokens and 128 new tokens. This uses BF16 projections, not the publisher’s mixed-precision evaluation mode.',
		commands: [
			`(
set -eu
umask 077
${DIRECTORY}
mkdir -p -- "$dir/weights"
curl -fsS --proto '=https' -o "$dir/runner.py" ${RUNNER}
${VERIFY}
docker run --rm -i --user "$(id -u):$(id -g)" --cap-drop ALL \\
  --security-opt=no-new-privileges -e HOME=/tmp -e HF_HOME=/weights/.cache/hf \\
  -v "$dir/weights:/weights" --entrypoint python3 ${RIVER_IMAGE} -IB - <<'PY'
from huggingface_hub import snapshot_download
snapshot_download('${RIVER_MODEL}', revision='${revision}', local_dir='/weights')
PY
)`,
		],
		checkCommand: `(
set -eu
${DIRECTORY}
${VERIFY}
docker run --rm --network none --read-only --tmpfs /tmp:rw,exec,nosuid,nodev,size=32g \\
  --user "$(id -u):$(id -g)" --group-add "$(stat -c %g /dev/kfd)" \\
  --group-add "$(stat -c %g /dev/dri/renderD128)" --device=/dev/kfd --device=/dev/dri \\
  --cap-drop ALL --security-opt=no-new-privileges -e HOME=/tmp -e HF_HUB_OFFLINE=1 \\
  -v "$dir/weights:/weights:ro" -v "$dir/runner.py:/runner.py:ro" \\
  --entrypoint python3 ${RIVER_IMAGE} -IBu /runner.py \\
  --prompt 'The capital of France is' --tokens 4
)`,
	};
}
