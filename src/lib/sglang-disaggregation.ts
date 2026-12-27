import { LINE } from '@/worker/recipe-commands.ts';

export const SGLANG_ROUTER_PORT = 8000;
const MOONCAKE_CONFIG = '/etc/sglang/mooncake.json';

export interface SglangServing {
	cache: boolean;
	role: 'off' | 'prefill' | 'decode';
	storage: 'auto' | 'file' | 'mooncake';
	transfer: 'mooncake' | 'nixl' | 'mori';
	write: 'auto' | 'write_through' | 'write_back' | 'write_through_selective';
}

export interface ServingCommand {
	docker: string[];
	env: string[];
	flags: string[];
	note: string;
	role?: { port: number; host: string; routerCommand: string };
}

function worker(variable: string, port: number) {
	const ip = `\${${variable}:?Set ${variable}}`;
	return { port, host: `"${ip}"`, url: `"http://${ip}:${port}"` };
}

const workers = {
	prefill: worker('PREFILL_IP', 30_000),
	decode: worker('DECODE_IP', 30_100),
};

function cacheNote({ storage, role }: SglangServing, ratio: number) {
	let note = `HiCache needs host RAM for a cache ${ratio}× the size of this worker’s GPU KV cache.`;
	if (storage === 'file') {
		note +=
			' The Docker volume `hotaisle-hicache` keeps cached prefixes on this host after the container exits.';
	} else if (storage === 'mooncake') {
		note +=
			' Start Mooncake Store separately. Export `HICACHE_CONFIG` with the absolute path to its JSON configuration on this host.';
	}
	if (role === 'decode') {
		note +=
			' Decode HiCache requires radix caching, which is experimental with DP attention and incompatible with speculative decoding and HiSparse.';
	}
	return note;
}

export function sglangServing(
	settings: SglangServing,
	checkpoint: string,
	deepseek: boolean
): ServingCommand {
	const { role, transfer, cache, storage, write } = settings;
	const command: ServingCommand = { flags: [], env: [], docker: [], note: '' };
	const { flags, env, docker } = command;
	if (role !== 'off') {
		flags.push(
			`--disaggregation-mode ${role}`,
			`--disaggregation-transfer-backend ${transfer}`
		);
		if (transfer === 'mori') {
			env.push('MORI_IO_SQ_BACKOFF_TIMEOUT_US=500000', 'MORI_IO_QP_MAX_SEND_WR=32767');
		}
		const { host, port } = workers[role];
		docker.push(
			'--device=/dev/infiniband',
			'--cap-add IPC_LOCK',
			'--ulimit memlock=-1',
			'--ulimit stack=67108864',
			'--ulimit nofile=1048576:1048576'
		);
		command.role = {
			port,
			host,
			routerCommand: [
				'sgl-router',
				`--model-id ${checkpoint}`,
				'--no-tokenizer',
				`--worker-urls ${workers.prefill.url} ${workers.decode.url}`,
				`--host 127.0.0.1 --port ${SGLANG_ROUTER_PORT}`,
				'--disable-circuit-breaker',
			].join(LINE),
		};
		command.note =
			'Run prefill and decode on separate hosts on a private RDMA network. Install the same transfer backend on both and use the same checkpoint. In each worker and router shell, export `PREFILL_IP` and `DECODE_IP` with the workers’ private IPv4 addresses. Keep worker ports and prefill bootstrap port `8998` private. Start both workers before the local router.';
	}
	if (!cache) {
		return command;
	}
	const ratio = deepseek ? 4 : 2;
	flags.push('--enable-hierarchical-cache', `--hicache-ratio ${ratio}`);
	if (!deepseek) {
		flags.push('--hicache-size 0');
	}
	// DeepSeek uses direct I/O even without a storage tier on MI300X.
	if (deepseek || storage !== 'auto') {
		flags.push('--hicache-mem-layout page_first_direct', '--hicache-io-backend direct');
	}
	flags.push(`--hicache-write-policy ${write === 'auto' ? 'write_through' : write}`);
	if (storage === 'file') {
		docker.push('-v hotaisle-hicache:/tmp/hicache');
	} else if (storage === 'mooncake') {
		docker.push(`-v "\${HICACHE_CONFIG:?Set HICACHE_CONFIG}:${MOONCAKE_CONFIG}:ro"`);
		env.push(`SGLANG_HICACHE_MOONCAKE_CONFIG_PATH=${MOONCAKE_CONFIG}`);
	}
	if (storage !== 'auto') {
		flags.push(
			`--hicache-storage-backend ${storage}`,
			'--hicache-storage-prefetch-policy wait_complete'
		);
	}
	if (role === 'decode') {
		flags.push('--disaggregation-decode-enable-radix-cache');
	}
	command.note += (command.note ? ' ' : '') + cacheNote(settings, ratio);
	return command;
}
