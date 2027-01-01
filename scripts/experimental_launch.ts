import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LINE, singleQuote } from '@/worker/recipe-commands.ts';

export interface LaunchSpec {
	accelerator: { count: number };
	engine: { id: string; image: string; version: string };
	launch: {
		argv: string[];
		environment: Record<string, string>;
		settings: Record<string, unknown>;
	};
	model: { checkpoint: string; revision: string };
	selection: string;
}

export interface LaunchSetup {
	argv?: string[];
	check?: string;
	docker?: string[];
	download?: string;
	environment?: Record<string, string>;
	note: string;
	port?: number;
	prepare?: string;
	trustRemoteCode?: boolean;
}

export const quote = singleQuote;
const ORIGIN = 'https://hotaisle.xyz';
const ASSETS = '/assets/will-it-fit/experiments';
const ASSET_PATH = /^[\w.-]+(?:\/[\w.-]+)+$/u;
const IMAGE = /@sha256:[a-f0-9]{64}$/u;
const REPOSITORY = /^[\w.-]+\/[\w.-]+$/u;
const REVISION = /^[a-f0-9]{40}$/u;
const digest = (body: string | Buffer) => createHash('sha256').update(body).digest('hex');

function fetchVerified(path: string, sha: string, destination: string) {
	// A caller can use the copied subshell in a conditional, disabling errexit.
	return `curl --fail --silent --show-error --proto '=https' -o "${destination}" ${quote(ORIGIN + path)} || exit 1
printf '%s  %s\\n' ${sha} "${destination}" | sha256sum --check --status || exit 1`;
}

export function asset(path: string) {
	if (!ASSET_PATH.test(path) || path.includes('..')) {
		throw new Error(`Invalid experiment asset: ${path}`);
	}
	const url = `${ASSETS}/${path}`;
	const sha = digest(readFileSync(resolve(`public${url}`)));
	return `mkdir -p "$work/${path.slice(0, path.lastIndexOf('/'))}"\n${fetchVerified(url, sha, `$work/${path}`)}`;
}

// Download with the host user's permissions. Only this process gets the token;
// neither the serving container nor its setup scripts can see the user's cache.
const DOWNLOAD = `download() {
  docker run --rm -i --user "$(id -u):$(id -g)" --security-opt=no-new-privileges \\
    -v "$cache:/models" -e HOME=/tmp -e HF_HOME=/models -e HF_TOKEN \\
    --entrypoint python3 "$image" - "$@" <<'PY'
import sys
from pathlib import Path
from huggingface_hub import snapshot_download
repo, revision = sys.argv[1:3]
snapshot = Path(snapshot_download(repo, revision=revision, allow_patterns=sys.argv[3:] or None))
if snapshot.name != revision:
    raise SystemExit('Unexpected checkpoint revision')
refs = snapshot.parent.parent / 'refs'
refs.mkdir(exist_ok=True)
(refs / 'main').write_text(revision)
PY
}`;

function weights({ model, launch }: LaunchSpec) {
	const { cache } = launch.settings;
	const repository =
		cache && typeof cache === 'object' && 'repository' in cache
			? cache.repository
			: model.checkpoint;
	const revision =
		cache && typeof cache === 'object' && 'revision' in cache ? cache.revision : model.revision;
	if (
		typeof repository !== 'string' ||
		!REPOSITORY.test(repository) ||
		typeof revision !== 'string' ||
		!REVISION.test(revision)
	) {
		throw new Error(`Unpinned experiment: ${model.checkpoint}`);
	}
	return { repository, revision };
}

function serve(spec: LaunchSpec, setup: LaunchSetup) {
	const { launch, accelerator } = spec;
	const environment = {
		HF_MODULES_CACHE: '/tmp/hf-modules',
		...launch.environment,
		...setup.environment,
		ROCR_VISIBLE_DEVICES: Array.from({ length: accelerator.count }, (_, i) => i).join(','),
	};
	const [entrypoint, ...args] = setup.argv ?? launch.argv;
	const options = [
		'docker create --network "$network" --security-opt=no-new-privileges --cap-drop=NET_RAW',
		'--device=/dev/kfd --device=/dev/dri --group-add video --shm-size=16g --ulimit memlock=-1:-1',
		'-v "$cache:/models:ro" -v "$work:/setup:ro"',
	];
	const { workdir } = launch.settings;
	if (typeof workdir === 'string') {
		options.push(`-w ${quote(workdir)}`);
	}
	for (const [name, value] of Object.entries(environment)) {
		options.push(`-e ${quote(`${name}=${value}`)}`);
	}
	options.push(
		...(setup.docker ?? []),
		`--entrypoint ${quote(entrypoint)} "$image"`,
		args.map(quote).join(' ')
	);
	return options.join(LINE);
}

export function launcher(spec: LaunchSpec, setup: LaunchSetup) {
	const { engine, launch, selection } = spec;
	if (!IMAGE.test(engine.image)) {
		throw new Error(`Unpinned image for ${selection}`);
	}
	const index = launch.argv.indexOf('--port');
	const port = setup.port ?? (index === -1 ? 8000 : Number(launch.argv[index + 1]));
	const { repository, revision } = weights(spec);
	const script = `#!/usr/bin/env bash
set -euo pipefail
umask 077
model=${quote(repository)}
revision=${quote(revision)}
image=${quote(engine.image)}
mkdir -p -- "\${HF_CACHE:-$PWD}"
root=$(cd -- "\${HF_CACHE:-$PWD}" && pwd -P)
work=$(mktemp -d "$root/hotaisle-setup.XXXXXXXX")
cache=
network="hotaisle-\${work##*.}"
network_id=
server=
cleanup() {
  local status=$?
  if [[ -n $server ]]; then docker rm --force --volumes "$server" >/dev/null || status=1; fi
  if [[ -n $network_id ]]; then docker network rm "$network_id" >/dev/null || status=1; fi
  rm -rf -- "$work" "$cache" || status=1
  exit "$status"
}
trap cleanup EXIT
cache=$(mktemp -d "$root/hotaisle-weights.XXXXXXXX")
snapshot="$cache/hub/models--\${model//\\//--}/snapshots/$revision"
cd "$work"
docker pull "$image"
${DOWNLOAD}
${setup.download ?? 'download "$model" "$revision"'}
${setup.prepare ?? ''}
# Docker does not publish ports on internal bridges. Keep the server offline
# and forward requests from the Linux host's loopback only.
${asset('common/localhost.py')}
network_id=$(docker network create --internal "$network")
server=$(${serve(spec, setup)})
docker start "$server" >/dev/null
address=$(docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$server")
python3 -I -S -u "$work/common/localhost.py" "$server" "$address" ${port}
exit "$(docker wait "$server")"
`;
	const path = `/recipe-launch/${selection}.sh`;
	const command = `(
set -eu
launcher=$(mktemp) || exit 1
trap 'rm -f -- "$launcher"' EXIT
${fetchVerified(path, digest(script), '$launcher')}
HF_CACHE="\${HF_CACHE:-$PWD}" bash "$launcher"
)`;
	const check =
		setup.check ??
		`curl --fail --noproxy '*' --connect-timeout 5 --max-time 15 http://127.0.0.1:${port}/v1/models`;
	return { path, script, command, check, port };
}
