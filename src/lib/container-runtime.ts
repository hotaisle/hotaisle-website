// Podman is daemonless. A Docker client can also be present without a usable
// daemon, so choose a working runtime before pulling or launching anything.
export const CONTAINER_RUNTIME_SETUP = `runtime=''
for candidate in docker podman; do
  if command -v "$candidate" >/dev/null && timeout 15s "$candidate" info >/dev/null 2>&1; then
    runtime="$candidate"
    break
  fi
done
if [[ -z "$runtime" ]]; then
  echo 'A working Docker or Podman runtime is required. Check the container runtime before retrying.' >&2
  exit 1
fi`;
