import images from '@/data/recipes/images.json';
import { CONTAINER_RUNTIME_SETUP } from '@/lib/container-runtime.ts';
import type { DemoRecipe } from '@/lib/inference-recipes.ts';

function demoCommand(recipe: DemoRecipe) {
	const sample = recipe.sample.replaceAll("'", "'\\''");
	return `#!/bin/bash
set -euo pipefail
export PATH="$PATH:/opt/rocm/bin"
init_status=0
timeout 10m cloud-init status --wait || init_status=$?
case "$init_status" in
  0) ;;
  2) echo 'cloud-init completed with warnings. Checking the running model.' >&2 ;;
  *)
    echo 'VM setup did not complete. Inspect cloud-init status --long or release the VM.' >&2
    exit "$init_status"
    ;;
esac
name=hotaisle-private
runtime=$(cat /run/hotaisle-demo-runtime)
echo "VM $(hostname)"
if command -v amd-smi >/dev/null; then
  amd-smi list
elif command -v rocm-smi >/dev/null; then
  rocm-smi --showproductname
else
  ls -l /dev/kfd /dev/dri/render*
fi
if [[ "$runtime" == *podman ]]; then
  "$runtime" inspect --format 'Image {{.ImageName}} {{.ImageDigest}}' "$name"
else
  "$runtime" inspect --format 'Image {{.Config.Image}}' "$name"
fi
network=$("$runtime" inspect --format '{{.HostConfig.NetworkMode}}' "$name")
echo "Network mode $network"
test "$network" = none || { echo 'Unexpected networking. Aborting.' >&2; exit 1; }
require_model_running() {
  if [[ $("$runtime" inspect --format '{{.State.Running}}' "$name") != true ]]; then
    echo 'The model container stopped. Recent initialization logs follow.' >&2
    "$runtime" logs --tail 50 "$name" >&2 || true
    exit 1
  fi
}
require_model_running
interfaces=$("$runtime" exec "$name" cat /proc/net/dev)
echo "$interfaces"
test "$(awk -F: '/:/ {gsub(/ /,"",$1); print $1}' <<< "$interfaces")" = lo || exit 1
echo 'Waiting up to three minutes for vLLM on container loopback…'
models=''
deadline=$((SECONDS + 180))
while (( SECONDS < deadline )); do
  require_model_running
  if models=$(timeout 5s "$runtime" exec "$name" bash -ec '
    exec 3<>/dev/tcp/127.0.0.1/8000
    printf "GET /v1/models HTTP/1.0\\r\\nHost: localhost\\r\\nConnection: close\\r\\n\\r\\n" >&3
    read -r protocol code rest <&3
    test "$code" = 200
    cat <&3
  ' 2>/dev/null); then
    break
  fi
  models=''
  sleep 5
done
if [[ -z "$models" ]]; then
  echo 'Model unavailable. Check the container logs or release the VM.' >&2
  "$runtime" logs --tail 50 "$name" >&2 || true
  exit 1
fi
echo "Response from vLLM on 127.0.0.1:8000"
echo "$models"
grep -Fq '"id":"${recipe.model}"' <<< "\${models//[[:space:]]/}" || { echo 'Unexpected model. Aborting.' >&2; exit 1; }
echo 'Requested revision ${recipe.revision}'
chat=(vllm chat --url http://127.0.0.1:8000/v1 --model-name ${recipe.model})
if [[ "\${1:-}" == chat ]]; then
  exec "$runtime" exec -it "$name" "\${chat[@]}"
fi
timeout 120s "$runtime" exec "$name" "\${chat[@]}" --quick '${sample}'
echo 'End the VM in the Hot Aisle console to stop billing.'`;
}

// Only the download job has external networking. Never put credentials in user data.
function launch(recipe: DemoRecipe) {
	return `#!/bin/bash
set -euo pipefail
test -c /dev/kfd
test -d /dev/dri
${CONTAINER_RUNTIME_SETUP}
echo "$runtime" > /run/hotaisle-demo-runtime
image=${images.vllm}
mkdir -p /var/lib/hotaisle-demo
timeout 10m "$runtime" pull "$image"
timeout 20m "$runtime" run --rm --pull=never --entrypoint hf \\
  -v /var/lib/hotaisle-demo:/model "$image" download ${recipe.model} \\
  --revision ${recipe.revision} --local-dir /model --exclude '*.py'
"$runtime" run -d --pull=never --name hotaisle-private --network none \\
  --device /dev/kfd --device /dev/dri --group-add video --shm-size 16g \\
  -v /var/lib/hotaisle-demo:/model:ro \\
  -e HF_HUB_OFFLINE=1 -e VLLM_NO_USAGE_STATS=1 -e VLLM_HOST_IP=127.0.0.1 \\
  -e GLOO_SOCKET_IFNAME=lo -e NCCL_SOCKET_IFNAME=lo \\
  --entrypoint vllm "$image" serve /model --served-model-name ${recipe.model} \\
  --load-format safetensors --dtype bfloat16 --max-model-len 8192 --max-num-seqs 1 \\
  --enforce-eager --gpu-memory-utilization 0.90 --host 127.0.0.1 --port 8000`;
}

export function cloudInitScript(path: string, content: string) {
	return `  - path: /usr/local/bin/${path}
    permissions: '0755'
    owner: root:root
    content: |
${content
	.split('\n')
	.map((line) => `      ${line}`)
	.join('\n')}`;
}

export function demoCloudInit(recipe: DemoRecipe) {
	return `#cloud-config
write_files:
${cloudInitScript('hotaisle-demo', demoCommand(recipe))}
${cloudInitScript('hotaisle-demo-start', launch(recipe))}
runcmd:
  - [/usr/local/bin/hotaisle-demo-start]
`;
}
