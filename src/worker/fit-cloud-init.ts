import images from '@/data/recipes/images.json';
import { CONTAINER_RUNTIME_SETUP } from '@/lib/container-runtime.ts';
import { cloudInitScript } from '@/lib/demo-cloud-init.ts';
import { REMOTE_CODE_START } from '@/lib/fit-cloud-init.ts';
import { presetModel } from '@/lib/fit-models.ts';
import { plainText } from '@/lib/inline-code.ts';
import { ENGINES, estimateFit, parseSettings } from '@/lib/model-fit.ts';
import { fitExample } from '@/worker/fit-examples.ts';
import { dockerRun, LINE, pinnedImage } from '@/worker/recipe-commands.ts';

const START = 'hotaisle-fit';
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
const CACHE = 'docker run --rm -v hotaisle-models:/models -e HF_HOME=/models';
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
      WantedBy=multi-user.target
runcmd:
  - [systemctl, daemon-reload]
  - [systemctl, enable, --now, hotaisle-fit.service]`;

interface Launch {
	check: string;
	checkpoint: string;
	command: string;
	gpus: number;
	node?: number;
	note?: string;
	sourceBuild?: boolean;
	spx?: boolean;
	trustRemoteCode?: boolean;
}

// Only local menu definitions reach this wrapper. The API is reachable on the
// machine's loopback interface; distributed ranks use a separate private network.
function inContainer(command: string, image: string, port: number | null, gated: boolean) {
	const parts = [dockerRun(port)];
	if (gated) {
		parts.push(
			'--mount "type=bind,src=$token_file,dst=/run/hf-token,readonly" -e HF_TOKEN_PATH=/run/hf-token'
		);
	}
	parts.push(
		`--entrypoint /usr/bin/env ${pinnedImage(image)}`,
		port ? command.replace('--host 127.0.0.1', '--host 0.0.0.0') : command
	);
	return parts.join(LINE);
}

function modelLaunch(params: URLSearchParams): Launch | undefined {
	const model = presetModel(params.get('model') ?? '');
	if (!model || params.size !== 5) {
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
	const image = images[settings.engine];
	return {
		checkpoint: model.id,
		command: inContainer(fit.command, image, ENGINES[settings.engine].port, !!model.gated),
		gpus: fit.gpus,
		check: fit.checkCommand,
		note: fit.launchNote,
	};
}

function recipeLaunch(params: URLSearchParams): Launch | undefined {
	const id = params.get('recipe');
	const rank = params.get('node');
	if (params.size !== 2 || !(rank === '0' || rank === '1')) {
		return;
	}
	const recipe = fitExample(id);
	const node = Number(rank);
	if (!(recipe?.gpus && recipe.commands[node])) {
		return;
	}
	const { checkpoint, commands, checkCommand, runtime, note } = recipe;
	const cluster = commands.length > 1;
	const sourceBuild = !!recipe.sourceSetup;
	let command = commands[node];
	if (runtime === 'SGLang' && !sourceBuild) {
		command = inContainer(
			command,
			images.sglang,
			cluster ? null : ENGINES.sglang.port,
			!!presetModel(checkpoint)?.gated
		);
	}
	return {
		checkpoint,
		command,
		check: checkCommand,
		gpus: recipe.gpus / commands.length,
		note,
		node: cluster ? node : undefined,
		sourceBuild,
		spx: recipe.spx,
		trustRemoteCode: recipe.trustRemoteCode,
	};
}

function cloudConfig(launch: Launch) {
	const { checkpoint, check, command, gpus, note, node, sourceBuild, spx, trustRemoteCode } =
		launch;
	const comments = [`# ${checkpoint} · ${gpus} × MI300X per machine`];
	const script = ['#!/bin/bash', 'set -euo pipefail', 'export PATH="$PATH:/opt/rocm/bin"'];
	if (!sourceBuild) {
		script.push(CONTAINER_RUNTIME_SETUP);
	}
	if (note) {
		comments.push(`# ${plainText(note)}`);
	}
	if (spx) {
		script.push(SPX_CHECK);
	}
	const gated = presetModel(checkpoint)?.gated;
	const automatic = !(gated || sourceBuild || node !== undefined || trustRemoteCode);
	if (gated) {
		comments.push(`# Over SSH, run sudo ${START} and enter a read-only token for this model.`);
		script.push(GATED_SETUP);
	} else if (node !== undefined) {
		comments.push(
			`# Rank ${node}. Run sudo ${START} on both machines on an isolated network.`,
			'# Enter the head node’s private IPv4 address and this machine’s interface.'
		);
		script.push(CLUSTER_SETUP);
	} else if (sourceBuild) {
		comments.push(`# Activate your ROCm SGLang environment over SSH and run ${START}.`);
	} else if (trustRemoteCode) {
		comments.push(`# ${plainText(REMOTE_CODE_START)}`);
	} else {
		comments.push(
			'# Requires Docker or Podman and AMD GPU drivers. Logs: sudo journalctl -fu hotaisle-fit'
		);
	}
	comments.push(`# Check over SSH${node === undefined ? '' : ' on the head node'}: ${check}`);
	// Keep downloaded weights across server restarts on this machine.
	script.push(
		sourceBuild
			? command
			: command.replace('docker run --rm', CACHE).replace('docker run', '"$runtime" run')
	);
	return [
		'#cloud-config',
		...comments,
		'write_files:',
		cloudInitScript(START, script.join('\n')),
		automatic ? SERVICE : '',
		'',
	].join('\n');
}

export function handleFitCloudInit(request: Request, params: URLSearchParams): Response {
	if (request.method !== 'GET' && request.method !== 'HEAD') {
		return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
	}
	const launch = params.has('recipe') ? recipeLaunch(params) : modelLaunch(params);
	if (!launch) {
		return new Response('Choose a Will it fit? example with a valid launch configuration.', {
			status: 400,
		});
	}
	return new Response(request.method === 'HEAD' ? null : cloudConfig(launch), {
		headers: {
			'Content-Type': 'text/plain; charset=utf-8',
			'X-Content-Type-Options': 'nosniff',
			'X-Robots-Tag': 'noindex',
		},
	});
}
