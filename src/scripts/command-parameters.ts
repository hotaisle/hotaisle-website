import parameterIndex from '@/data/recipes/parameter-index.json';
import parameterSources from '@/data/recipes/parameter-sources.json';
import sglang from '@/data/recipes/sglang-parameters.json';
import vllm from '@/data/recipes/vllm-parameters.json';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';

type Tool = ServingRecipe['engine'] | 'vLLM Router' | 'Docker' | 'Python' | 'curl';
type Dictionary = Readonly<Record<string, string>>;

const HELP_GAP = 8;
const DESCRIPTIONS: Record<Tool, Dictionary> = {
	SGLang: sglang,
	vLLM: vllm,
	'vLLM Router': {
		'--host':
			'The address the router listens on. Loopback keeps the router reachable only from this machine.',
		'--port':
			'Clients send requests to this port on the router, not the individual model workers.',
		'--policy':
			'Chooses a worker for each request. Consistent hashing tends to send related requests to the same replica so it can reuse cached work.',
		'--intra-node-data-parallel-size':
			'Tells the router how many replicas share each worker URL. Match this to the server’s data parallel size so every rank can receive traffic.',
		'--worker-urls':
			'Lists the model servers the router forwards requests to. Each URL must point to a worker, not back to the router.',
		'--worker-startup-timeout-secs':
			'How many seconds the router waits for workers to become ready. A longer timeout gives large checkpoints time to load.',
	},
	Docker: {
		'--rm': 'Removes the container and its writable layer when it stops. The image and named volumes remain.',
		'--device':
			'Makes a host device available inside the container. ROCm needs both /dev/kfd for compute and /dev/dri for GPU access.',
		'--group-add':
			'Adds a supplementary group to the container process. The video group can grant access to GPU device files.',
		'--shm-size':
			'Limits shared memory in /dev/shm. Too little can interrupt communication between worker processes. This is not GPU memory.',
		'-p': 'Publishes a container port as host address:host port:container port. Binding to 127.0.0.1 keeps the published API local to this machine.',
		'--network':
			'Host networking shares the machine’s network stack so nodes can communicate. The container no longer has a separate network namespace.',
		'-e': 'Passes the following environment variable into the container. Without it, the engine inside does not receive that setting from this command.',
		'--entrypoint':
			'Replaces the image’s default startup program. Docker runs that program inside the image with the arguments that follow the image name.',
	},
	Python: {
		'-m': 'Runs an installed Python module as a program. Here it starts the SGLang server using the current Python environment.',
	},
	curl: {
		'--fail':
			'Returns a failure exit code for HTTP errors instead of treating an error page as a successful model check.',
		'--ipv4':
			'Uses IPv4 so localhost reaches the server listening on 127.0.0.1 rather than the IPv6 loopback address.',
		'--noproxy':
			'Bypasses configured proxies for matching destinations. The asterisk keeps this check direct even when a proxy is configured.',
		'--connect-timeout':
			'Limits how many seconds curl waits to establish a connection. A server that is still starting may not accept connections yet.',
		'--max-time':
			'Limits the entire check in seconds, including connection and response time. Timing out does not stop the server.',
	},
};

const REFERENCES: Record<Tool, string> = {
	...parameterSources,
	'vLLM Router': 'https://github.com/vllm-project/router#readme',
	Docker: 'https://docs.docker.com/reference/cli/docker/container/run/',
	Python: 'https://docs.python.org/3/using/cmdline.html#cmdoption-m',
	curl: 'https://curl.se/docs/manpage.html',
};
const SGLANG_ENV = 'https://docs.sglang.io/docs/references/environment_variables';
const VLLM_ENV = 'https://docs.vllm.ai/en/stable/configuration/env_vars/';
const SGLANG_SOURCE = 'https://github.com/sgl-project/sglang/blob/v0.5.22/python/sglang/srt';
const VLLM_OMNI = 'https://docs.vllm.ai/projects/vllm-omni/en/latest/cli/serve/';
const OMNI_OPTION =
	/^--(?:cfg-parallel|deploy-config|diffusion-|dlo-|hsdp-|init-timeout|num-gpus|omni|replica-id|ring-degree|stage-|task-type|text-encoder-|ulysses-|use-hsdp|vae-)/u;
const LEGACY_VLLM = new Set(['--calculate-kv-scales', '--disable-cascade-attn', '--swap-space']);
const OLD_ENGINE_ARGS = 'https://docs.vllm.ai/en/v0.8.5/serving/engine_args.html';
const ROCM_ENV =
	'https://rocm.docs.amd.com/projects/ROCR-Runtime/en/latest/api-reference/environment_variables.html';
// These options come from other projects or builds not covered by the current CLI guides.
const SOURCES: Dictionary = {
	'--max-seq-len-to-capture': `${OLD_ENGINE_ARGS}#:~:text=--max-seq-len-to-capture`,
	'--enable-reasoning': `${OLD_ENGINE_ARGS}#:~:text=--enable-reasoning`,
	VLLM_USE_V1: 'https://docs.vllm.ai/en/v0.9.2/configuration/env_vars.html#:~:text=VLLM_USE_V1',
	VLLM_USE_V2_MODEL_RUNNER:
		'https://docs.vllm.ai/en/v0.33.0/configuration/env_vars/#:~:text=VLLM_USE_V2_MODEL_RUNNER',
	VLLM_OMNI_VIDEO_SYNC_TIMEOUT:
		'https://github.com/vllm-project/vllm-omni/search?q=VLLM_OMNI_VIDEO_SYNC_TIMEOUT',
	'--cuda-graph-max-bs':
		'https://github.com/sgl-project/sglang/blob/v0.5.13.post1/python/sglang/srt/server_args.py#L6507',
	'--linear-attn-verify-backend': `${SGLANG_SOURCE}/arg_groups/fields/exec_.py#L501`,
	'--min-free-slots-delay': `${SGLANG_SOURCE}/arg_groups/fields/schedule.py#L267`,
	SGLANG_OPT_FUSE_MHC_POST_PRE: `${SGLANG_SOURCE}/environ.py#L1619`,
	SGLANG_OPT_FUSED_KDA_VERIFY: `${SGLANG_SOURCE}/environ.py#L1419`,
	SGLANG_OPT_USE_TOPK_V2: `${SGLANG_SOURCE}/environ.py#L1342`,
	SGLANG_DP_USE_GATHERV: `${SGLANG_SOURCE}/layers/dp_attention.py#L856`,
	SGLANG_USE_ROCM700A: `${SGLANG_SOURCE}/layers/dp_attention.py#L131`,
	ROCM_QUICK_REDUCE_QUANTIZATION: `${SGLANG_SOURCE}/distributed/device_communicators/quick_all_reduce.py#L175`,
	GLOO_SOCKET_IFNAME:
		'https://docs.pytorch.org/docs/stable/distributed.html#:~:text=GLOO_SOCKET_IFNAME',
	NCCL_SOCKET_IFNAME: 'https://github.com/ROCm/rccl/blob/develop/src/misc/socket.cc#L365-L372',
	TORCH_BLAS_PREFER_HIPBLASLT:
		'https://github.com/pytorch/pytorch/blob/main/aten/src/ATen/Context.h#L604',
	AMDGCN_USE_BUFFER_OPS:
		'https://github.com/triton-lang/triton/blob/main/python/triton/knobs.py#L525',
	SAFETENSORS_FAST_GPU: 'https://github.com/safetensors/safetensors/releases/tag/v0.3.0',
};
const ENV_REFERENCES: Dictionary = {
	ROCR: ROCM_ENV,
	HSA: ROCM_ENV,
	HIP: 'https://rocm.docs.amd.com/projects/HIP/en/latest/reference/env_variables.html',
	HF: 'https://huggingface.co/docs/huggingface_hub/package_reference/environment_variables',
	NCCL: 'https://docs.nvidia.com/deeplearning/nccl/user-guide/docs/env.html',
};
const INDEX: Partial<
	Record<
		Tool,
		{
			aliases: Dictionary;
			opposites: Dictionary;
			deprecated: Dictionary;
		}
	>
> = parameterIndex;
// Shorthands used by older builds or vLLM-Omni, outside the two server references.
const EXTRA_ALIASES: Partial<Record<Tool, Dictionary>> = {
	SGLang: { '--tp': '--tensor-parallel-size' },
	vLLM: {
		'-O': '--optimization-level',
		'-oma': '--omni-master-address',
		'-omp': '--omni-master-port',
		'-ora': '--omni-replica-address',
		'-dac': '--diffusion-attention-config',
		'--usp': '--ulysses-degree',
		'--ring': '--ring-degree',
		'--no-enable-prefix-caching': '--disable-prefix-caching',
		'--no-disable-hybrid-kv-cache-manager': '--enable-hybrid-kv-cache-manager',
	},
};
// Only tokenize words emitted by our launch builders. Keep quoted JSON, shell
// escapes and expanded variables intact; a flag inside a value isn't an option.
const WORD = /(?:'[^']*'|"[^"]*"|\\.|[^\s'"\\])+/gu;
const PARAMETER = /^'?(?<name>--?[A-Za-z][\w.-]*\+?(?==|$)|[A-Z][A-Z0-9_]*(?==))/u;
const RANK = /^--node[-_]rank[ =]\d+\b/u;
const MODEL =
	'The Hugging Face repository to load. It selects the model weights and configuration; the revision pins which version is downloaded.';

function canonicalName(tool: Tool, name: string) {
	if (!name.startsWith('-')) {
		return name;
	}
	// vLLM accepts underscores in flag names, but nested JSON keys keep them.
	const [base] = name.split('.', 1);
	const flag = base.replaceAll('_', '-');
	return (
		(INDEX[tool]?.aliases[flag] ?? EXTRA_ALIASES[tool]?.[flag] ?? flag) +
		name.slice(base.length)
	);
}

function referencePage(tool: Tool, key: string) {
	if (!key.startsWith('-')) {
		const [prefix] = key.split('_', 1);
		return ENV_REFERENCES[prefix] ?? (tool === 'SGLang' ? SGLANG_ENV : VLLM_ENV);
	}
	if (tool === 'vLLM' && key !== '--diffusion-config' && OMNI_OPTION.test(key)) {
		return VLLM_OMNI;
	}
	if (LEGACY_VLLM.has(key)) {
		return 'https://docs.vllm.ai/en/v0.12.0/cli/serve/';
	}
	return REFERENCES[tool];
}

function reference(tool: Tool, key: string) {
	if (SOURCES[key]) {
		return SOURCES[key];
	}
	if (key.startsWith('AITER_')) {
		return `https://github.com/ROCm/aiter/search?q=${key}`;
	}
	if (tool === 'curl') {
		return `${REFERENCES.curl}#${key}`;
	}
	const url = referencePage(tool, key);
	return url.includes('#') ? url : `${url}#:~:text=${encodeURIComponent(key.split('.', 1)[0])}`;
}

// Keep the reference text out of the initial calculator bundle. A pending
// lookup owns only its original hint, even if the user switches recipes.
async function describeOption(
	tool: Tool,
	key: string,
	detail: HTMLElement,
	link: HTMLAnchorElement
) {
	const index = INDEX[tool];
	const opposite = index?.opposites[key];
	const primary = opposite ?? key;
	const curated = DESCRIPTIONS[tool][key];
	let description = curated ?? DESCRIPTIONS[tool][primary];
	link.href = REFERENCES[tool];
	if (!description && key.startsWith('-') && (tool === 'SGLang' || tool === 'vLLM')) {
		detail.textContent = `Looking up ${tool} help…`;
		detail.setAttribute('aria-busy', 'true');
		try {
			const help: Dictionary =
				tool === 'SGLang'
					? (await import('@/data/recipes/sglang-reference.json')).default
					: (await import('@/data/recipes/vllm-reference.json')).default;
			description = help[primary];
		} catch {
			detail.textContent = `Couldn’t load ${tool} help. Check the reference before running this option.`;
			return;
		} finally {
			detail.removeAttribute('aria-busy');
		}
	}
	if (!description) {
		detail.textContent = `Not verified for this ${tool} build. Check the recipe’s required version and its command help before running it. The option may be new, renamed or specific to a custom build.`;
		return;
	}
	link.href = reference(tool, primary);
	const notice = index?.deprecated[primary];
	const effect =
		opposite && !curated
			? `Sets ${primary} to false. ${primary} is documented as: “${description}”`
			: description;
	detail.textContent = notice && !effect.startsWith(notice) ? `${notice}. ${effect}` : effect;
}

// Use viewport coordinates throughout: the popover is in the top layer, not
// in the command's layout, and the flag can move when the page scrolls.
export function parameterPosition(
	flag: DOMRectReadOnly,
	command: DOMRectReadOnly,
	hint: DOMRectReadOnly,
	viewport: Pick<Element, 'clientWidth' | 'clientHeight'>
) {
	const maxTop = viewport.clientHeight - hint.height - HELP_GAP;
	const beside = command.left - hint.width - HELP_GAP;
	const below = command.bottom + HELP_GAP;
	const above = command.top - hint.height - HELP_GAP;
	const bottomDistance = command.bottom - flag.bottom;
	const fitsBelow = below <= maxTop;

	// Prefer the nearest clear edge of the command, not the edge of the page.
	if (beside >= HELP_GAP && !(fitsBelow && bottomDistance < flag.left - command.left)) {
		const centered = flag.top + (flag.height - hint.height) / 2;
		return { left: beside, top: Math.max(HELP_GAP, Math.min(centered, maxTop)) };
	}

	const left = Math.max(
		HELP_GAP,
		Math.min(
			flag.left + (flag.width - hint.width) / 2,
			viewport.clientWidth - hint.width - HELP_GAP
		)
	);
	if (fitsBelow && (above < HELP_GAP || bottomDistance <= flag.top - command.top)) {
		return { left, top: below };
	}
	if (above >= HELP_GAP) {
		return { left, top: above };
	}

	// A long command can fill the viewport on mobile. Keep the active line clear.
	const top =
		flag.top > viewport.clientHeight / 2
			? flag.top - hint.height - HELP_GAP
			: flag.bottom + HELP_GAP;
	return { left, top };
}

function trackParameter(trigger: HTMLElement, hint: HTMLElement, command: Element) {
	const { defaultView: view, documentElement } = trigger.ownerDocument;
	if (!view) {
		return;
	}

	let frame = 0;
	const update = () => {
		frame = 0;
		if (!(hint.isConnected && trigger.isConnected)) {
			stop();
			return;
		}
		const flag = trigger.getBoundingClientRect();
		if (flag.bottom <= 0 || flag.top >= documentElement.clientHeight) {
			hint.hidePopover();
			return;
		}
		const { left, top } = parameterPosition(
			flag,
			command.getBoundingClientRect(),
			hint.getBoundingClientRect(),
			documentElement
		);
		hint.style.left = `${left}px`;
		hint.style.top = `${top}px`;
	};
	const schedule = () => {
		frame ||= view.requestAnimationFrame(update);
	};
	const observer = new view.ResizeObserver(update);
	const stop = () => {
		observer.disconnect();
		view.cancelAnimationFrame(frame);
		view.removeEventListener('scroll', schedule, true);
		view.removeEventListener('resize', schedule);
	};
	observer.observe(hint);
	observer.observe(command);
	view.addEventListener('scroll', schedule, { capture: true, passive: true });
	view.addEventListener('resize', schedule);
	hint.addEventListener('beforetoggle', stop, { once: true });
}

export function setupHint(trigger: HTMLElement, hint: HTMLElement) {
	hint.addEventListener('beforetoggle', ({ newState }) => {
		if (newState !== 'open') {
			return;
		}
		// Browsers without hint support treat it as manual, disabling light dismiss.
		if (hint.popover === 'manual') {
			hint.popover = 'auto';
		}
		const command = trigger.closest('.fit-command');
		if (command) {
			trackParameter(trigger, hint, command);
		}
	});
	hint.addEventListener('toggle', ({ newState }) => {
		trigger.setAttribute('aria-expanded', String(newState === 'open'));
	});
}

function parameter(hints: HTMLElement, tool: Tool, name: string, text: string, model: boolean) {
	const doc = hints.ownerDocument;
	const key = model ? 'Model' : canonicalName(tool, name);
	const hint = doc.createElement('div');
	hint.id = `${hints.id}-${hints.childElementCount}`;
	hint.setAttribute('popover', 'hint');
	hint.setAttribute('role', 'group');
	const title = doc.createElement('strong');
	title.className = 'font-mono';
	title.textContent = !model && name !== key ? `${name} (${key})` : key;
	const detail = doc.createElement('p');
	detail.id = `${hint.id}-description`;
	const link = doc.createElement('a');
	if (model) {
		detail.textContent = MODEL;
		link.href = REFERENCES[tool];
	} else {
		void describeOption(tool, key, detail, link);
	}
	link.target = '_blank';
	link.rel = 'noopener';
	link.textContent = 'View reference';
	hint.append(title, detail, link);
	hints.append(hint);

	const trigger = doc.createElement('button');
	trigger.type = 'button';
	trigger.textContent = text;
	trigger.setAttribute('interestfor', hint.id);
	trigger.setAttribute('popovertarget', hint.id);
	trigger.setAttribute('popovertargetaction', 'show');
	trigger.setAttribute('aria-expanded', 'false');
	trigger.setAttribute('aria-details', hint.id);
	trigger.setAttribute('aria-describedby', detail.id);
	trigger.className = '[interest-delay:var(--interest-delay)]';
	if (key === '--node-rank') {
		trigger.classList.add('text-hot-orange-contrast', 'font-bold');
	}
	setupHint(trigger, hint);
	return trigger;
}

export function renderParameters(
	code: HTMLElement,
	hints: HTMLElement,
	command: string,
	engine: Tool
) {
	const parts: (string | HTMLButtonElement)[] = [];
	let offset = 0;
	let tool: Tool = command.startsWith('docker run ') ? 'Docker' : engine;
	let previous = '';
	hints.replaceChildren();
	for (const { 0: word, index } of command.matchAll(WORD)) {
		const model = engine === 'vLLM' && previous === 'serve';
		previous = word;
		const name = model ? word : PARAMETER.exec(word)?.groups?.name;
		if (!name) {
			continue;
		}
		const start = word.startsWith("'") ? index + 1 : index;
		const text =
			name === '--node-rank' || name === '--node_rank'
				? (RANK.exec(command.slice(start))?.[0] ?? name)
				: name;
		// Docker -e and the variable it sets belong to different references.
		const source = name === '-m' && engine === 'SGLang' ? 'Python' : tool;
		const owner = name.startsWith('-') ? source : engine;
		parts.push(command.slice(offset, start), parameter(hints, owner, name, text, model));
		offset = start + text.length;
		if (name === '--entrypoint') {
			tool = engine;
		}
	}
	code.replaceChildren(...parts, command.slice(offset));
}
