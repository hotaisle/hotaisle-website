import images from '@/data/recipes/images.json';
// Verbatim cloud-init-templates@baa1a2e/worldflow-bf16/worldflow.yaml, not a model server.
import worldflow from '@/data/recipes/worldflow.yaml?raw';
import { CONTAINER_RUNTIME_SETUP } from '@/lib/container-runtime.ts';
import { cloudInitScript } from '@/lib/demo-cloud-init.ts';
import { REMOTE_CODE_START, supportsCloudInit } from '@/lib/fit-cloud-init.ts';
import { LAUNCH_BLOCKED, recipeBlocked } from '@/lib/fit-launch.ts';
import { presetModel } from '@/lib/fit-models.ts';
import { AUTO_TOOLS, TOOL_PARSER, toolParsers } from '@/lib/fit-tools.ts';
import { plainText } from '@/lib/inline-code.ts';
import { ENGINES, estimateFit, parseSettings } from '@/lib/model-fit.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import { WORLDFLOW_MODEL } from '@/lib/serving-recipes.ts';
import { fitExample } from '@/worker/fit-examples.ts';
import { dockerRun, HF_HOME, LINE, MODEL_CACHE, pinnedImage } from '@/worker/recipe-commands.ts';

const START = 'hotaisle-fit';
const INSTALL_OMP = 'hotaisle-install-omp';
const REASONING_PARSER = '--reasoning-parser';
const OMP_RELEASES = 'https://github.com/can1357/oh-my-pi/releases';
const GATED_SETUP = `umask 077
read -rsp 'Read-only Hugging Face token: ' token
echo
test -n "$token"
token_file=$(mktemp /run/hotaisle-token.XXXXXXXX)
trap 'rm -f "$token_file"' EXIT
printf '%s' "$token" > "$token_file"
unset token`;
const CLUSTER_SETUP = `read -rp 'Private IPv4 address of the head node: ' HEAD_IP
read -rp 'Private network interface on this machine: ' IFACE_NAME
ip link show dev "$IFACE_NAME" >/dev/null
python3 -c 'import ipaddress,sys; a=ipaddress.IPv4Address(sys.argv[1]); sys.exit(not any(a in ipaddress.ip_network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")))' "$HEAD_IP"`;
const SPX_CHECK = `if [[ $(rocm-smi --showcomputepartition | grep -cw SPX) != 8 ]]; then
  echo 'Expected eight GPUs in SPX mode. Check rocm-smi --showcomputepartition.' >&2
  exit 1
fi`;
const RUNTIME_RUN = '"$runtime" run --rm';
const TOKEN_MOUNT =
	'--mount "type=bind,src=$token_file,dst=/run/hf-token,readonly" -e HF_TOKEN_PATH=/run/hf-token';
const SERVICE = `  - path: /etc/systemd/system/hotaisle-fit.service
    permissions: '0644'
    content: |
      [Unit]
      Description=Hot Aisle inference server
      Wants=network-online.target docker.service
      After=network-online.target docker.service
      [Service]
      ExecStart=/usr/local/bin/${START}
      [Install]
      WantedBy=multi-user.target`;
const START_SERVICE = `  - [systemctl, daemon-reload]
  - [systemctl, enable, --now, hotaisle-fit.service]`;

interface Launch {
	check: string;
	checkpoint: string;
	command: string;
	engine: ServingRecipe['engine'];
	gpus: number;
	node?: number;
	note?: string;
	port: number | null;
	servedModelName?: string;
	spx?: boolean;
	trustRemoteCode?: boolean;
}

function inContainer(command: string, image: string, port: number) {
	return [
		dockerRun(port),
		`--entrypoint /usr/bin/env ${pinnedImage(image)}`,
		command.replace('--host 127.0.0.1', '--host 0.0.0.0'),
	].join(LINE);
}

function modelLaunch(params: URLSearchParams): Launch | undefined {
	const model = presetModel(params.get('model') ?? '');
	if (!model) {
		return;
	}
	const settings = parseSettings(model, {
		engine: params.get('engine'),
		precision: params.get('precision'),
		context: Number(params.get('context')),
		sequences: Number(params.get('sequences')),
	});
	if (!settings) {
		return;
	}
	const fit = estimateFit(model, settings);
	if (!fit.command) {
		return;
	}
	const { port } = ENGINES[settings.engine];
	return {
		checkpoint: model.id,
		command: inContainer(fit.command, images[settings.engine], port),
		engine: fit.engineName,
		port,
		gpus: fit.gpus,
		check: fit.checkCommand,
		note: fit.launchNote,
	};
}

function recipeLaunch(params: URLSearchParams): Launch | undefined {
	const id = params.get('recipe');
	const rank = params.get('node');
	if (!(rank === '0' || rank === '1')) {
		return;
	}
	const recipe = fitExample(id);
	const node = Number(rank);
	if (!recipe?.gpus || recipe.manualOnly || !recipe.commands[node]) {
		return;
	}
	const { checkpoint, commands, checkCommand, note } = recipe;
	return {
		checkpoint,
		command: commands[node],
		engine: recipe.engine,
		check: checkCommand,
		port: recipe.port,
		servedModelName: recipe.servedModelName,
		gpus: recipe.gpus / commands.length,
		note,
		node: commands.length > 1 ? node : undefined,
		spx: recipe.spx,
		trustRemoteCode: recipe.trustRemoteCode,
	};
}

function runtimeCommand(command: string, gated: boolean) {
	// Respect the SSH command's choice of either a shared cache or a private snapshot.
	const run = command.includes(HF_HOME) ? RUNTIME_RUN : `${RUNTIME_RUN} ${MODEL_CACHE}`;
	return command
		.replace('docker build ', '"$runtime" build ')
		.replace('docker run --rm', gated ? `${run}${LINE}${TOKEN_MOUNT}` : run);
}

function ompCommand(launch: Launch) {
	let { command } = launch;
	if (!command.includes(TOOL_PARSER)) {
		const parsers = toolParsers(launch.checkpoint, launch.engine);
		if (!parsers) {
			return command;
		}
		command += `${LINE}${TOOL_PARSER} ${parsers.tool}`;
		if ('reasoning' in parsers && !command.includes(REASONING_PARSER)) {
			command += `${LINE}${REASONING_PARSER} ${parsers.reasoning}`;
		}
		if ('reasoningEffort' in parsers) {
			command += `${LINE}--default-chat-template-kwargs '{"reasoning_effort":"${parsers.reasoningEffort}"}'`;
		}
	}
	if (launch.engine === 'vLLM' && !command.includes(AUTO_TOOLS)) {
		command += `${LINE}${AUTO_TOOLS}`;
	}
	return command;
}

function ompInstaller({ checkpoint, port, servedModelName }: Launch, supportsTools: boolean) {
	const model = servedModelName ?? checkpoint;
	return `#!/bin/bash
set -euo pipefail
# Resolve once so a new release cannot split the checksum and binary across versions.
releases=${OMP_RELEASES}
redirect=$(curl -fsSI --retry 3 -o /dev/null -w '%{redirect_url}' "$releases/latest")
tag=\${redirect#"$releases/tag/"}
if [[ ! "$tag" =~ ^v[0-9]+\\.[0-9]+\\.[0-9]+$ ]]; then
  echo 'Could not resolve the latest stable omp release.' >&2
  exit 1
fi
download="$releases/download/$tag"
digest=$(curl -fsSL --proto '=https' --retry 3 "$download/SHA256SUMS.txt" | awk '$2 == "omp-linux-x64" {print $1}')
if [[ ! "$digest" =~ ^[[:xdigit:]]{64}$ ]]; then
  echo "Missing or invalid omp-linux-x64 checksum for $tag." >&2
  exit 1
fi
binary=$(mktemp)
trap 'rm -f "$binary"' EXIT
curl -fsSL --proto '=https' --retry 3 -o "$binary" "$download/omp-linux-x64"
printf '%s  %s\\n' "$digest" "$binary" | sha256sum -c - >&2
install -m 0755 "$binary" /usr/local/bin/omp

runuser -u hotaisle -- sh -eu <<'SETUP'
umask 077
mkdir -p "$HOME/.omp/agent"
cd "$HOME/.omp/agent"
cat > models.yml <<'MODELS'
providers:
  hotaisle:
    baseUrl: http://127.0.0.1:${port}/v1
    api: openai-completions
    auth: none
    discovery:
      type: openai-models-list
    modelOverrides:
      ${model}:
        supportsTools: ${supportsTools}
MODELS
cat > config.yml <<'CONFIG'
modelRoles:
  default: hotaisle/${model}
tools:
  approvalMode: always-ask
CONFIG
SETUP`;
}

function cloudConfig(launch: Launch, omp: boolean) {
	if (launch.checkpoint === WORLDFLOW_MODEL) {
		return worldflow;
	}
	const { checkpoint, check, gpus, note, node, spx, trustRemoteCode } = launch;
	const command = omp ? ompCommand(launch) : launch.command;
	const comments = [`# ${checkpoint} · ${gpus} × MI300X per machine`];
	const script = [
		'#!/bin/bash',
		'set -euo pipefail',
		'export PATH="$PATH:/opt/rocm/bin"',
		CONTAINER_RUNTIME_SETUP,
	];
	if (note) {
		comments.push(`# ${plainText(note)}`);
	}
	if (spx) {
		script.push(SPX_CHECK);
	}
	const gated = presetModel(checkpoint)?.gated;
	const automatic = !(gated || node !== undefined || trustRemoteCode);
	if (gated) {
		comments.push(`# Over SSH, run sudo ${START} and enter a read-only token for this model.`);
		script.push(GATED_SETUP);
	} else if (node !== undefined) {
		comments.push(
			`# Rank ${node}. Run sudo ${START} on both machines on an isolated network.`,
			'# Enter the head node’s private IPv4 address and this machine’s interface.'
		);
		script.push(CLUSTER_SETUP);
	} else if (trustRemoteCode) {
		comments.push(`# ${plainText(REMOTE_CODE_START)}`);
	} else {
		comments.push(
			'# Requires Docker or Podman and AMD GPU drivers. Logs: sudo journalctl -fu hotaisle-fit'
		);
	}
	comments.push(`# Check over SSH${node === undefined ? '' : ' on the head node'}: ${check}`);
	script.push(runtimeCommand(command, !!gated));
	const files = [cloudInitScript(START, script.join('\n'))];
	const commands: string[] = [];
	if (automatic) {
		files.push(SERVICE);
		commands.push(START_SERVICE);
	}
	if (omp) {
		comments.push('# Once the server is ready, run omp over SSH as hotaisle.');
		// Servers without a parser can reject even a chat request that advertises tools.
		const installer = ompInstaller(launch, command.includes(TOOL_PARSER));
		files.push(cloudInitScript(INSTALL_OMP, installer));
		commands.push(`  - [/usr/local/bin/${INSTALL_OMP}]`);
	}
	return [
		'#cloud-config',
		...comments,
		'write_files:',
		...files,
		commands.length ? `runcmd:\n${commands.join('\n')}` : '',
		'',
	].join('\n');
}

export function handleFitCloudInit(request: Request, params: URLSearchParams): Response {
	if (request.method !== 'GET' && request.method !== 'HEAD') {
		return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
	}
	const omp = params.get('omp') === '1';
	const recipe = params.has('recipe');
	const expected = (recipe ? 2 : 5) + Number(omp);
	const parse = recipe ? recipeLaunch : modelLaunch;
	const launch = params.size === expected ? parse(params) : undefined;
	if (launch && recipeBlocked(launch)) {
		return new Response(request.method === 'HEAD' ? null : LAUNCH_BLOCKED, {
			status: 422,
			headers: { 'Cache-Control': 'no-store' },
		});
	}
	if (!launch || (omp && (launch.port === null || !supportsCloudInit(launch.gpus)))) {
		return new Response('Choose a Will it fit? example with a valid launch configuration.', {
			status: 400,
		});
	}
	return new Response(request.method === 'HEAD' ? null : cloudConfig(launch, omp), {
		headers: {
			'Content-Type': 'text/plain; charset=utf-8',
			'X-Content-Type-Options': 'nosniff',
			'X-Robots-Tag': 'noindex',
		},
	});
}
