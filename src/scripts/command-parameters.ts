import parameterIndex from '@/data/recipes/parameter-index.json';
import sglang from '@/data/recipes/sglang-parameters.json';
import vllm from '@/data/recipes/vllm-parameters.json';
import type { Tool } from '@/scripts/command-parameter-references.ts';
import { reference } from '@/scripts/command-parameter-references.ts';

type Dictionary = Readonly<Record<string, string>>;

const HELP_GAP = 8;
const DESCRIPTIONS: Record<Tool, Dictionary> = {
	PyTorch: {
		'--output':
			'Choose a new folder name under /opt/worldflow/outputs for the video and intermediate state. Use the same name in the copy command.',
		'--prompt':
			'Describe one scene in detail in English. Include the subject, its motion and how the camera moves.',
		'--seed':
			'Sets the random seed for both stages of generation. Change it to try another take with the same prompt.',
	},
	SGLang: sglang,
	vLLM: vllm,
	'SGLang Router': {
		'--model-id':
			'Names the model the router advertises at /v1/models. Use the same name as the workers and send it in the model field of API requests.',
		'--no-tokenizer':
			'Leaves tokenization to the workers. The router skips loading a tokenizer but cannot use cache-aware routing or serve tokenization requests.',
		'--worker-urls':
			'Lists the private HTTP addresses of the prefill and decode workers. The router reads each worker’s role from /server_info. Restart the router if the addresses change.',
		'--host':
			'Sets the address the router listens on. Binding to 127.0.0.1 keeps the API local to the router host, even when workers run on other machines.',
		'--port':
			'Clients connect to this port on the router. It is separate from the ports the router uses to reach the prefill and decode workers.',
		'--disable-circuit-breaker':
			'Stops the router from temporarily removing workers after repeated failures. An unresponsive worker can still receive requests, so clients may keep timing out.',
	},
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
	'Docker build': {
		'--from': 'Copies files from the pinned source image into the MI300X image.',
		'-i': 'Applies the compatibility patch inside the image, not on the host.',
		PYTHONPATH: 'Loads the new GLM package before the one bundled with the MI300X image.',
		'--network':
			'None disables network access for Dockerfile RUN steps. Docker still needs to pull the two pinned base images.',
		'--quiet':
			'Prints the built image ID so the next command runs exactly that image. A failed build stops the launch.',
	},
	Docker: {
		'--rm': 'Removes the container and its writable layer when it stops. The image and named volumes remain.',
		'--device':
			'Makes a host device available inside the container. ROCm uses /dev/kfd and /dev/dri for GPU access. /dev/infiniband exposes devices for RDMA transfers between hosts.',
		'--cap-add':
			'Grants a specific Linux capability. IPC_LOCK lets the container lock memory in RAM so transfer buffers cannot be swapped out during RDMA.',
		'--group-add':
			'Adds a supplementary group to the container process. The video group can grant access to GPU device files.',
		'--ipc':
			'Host mode lets the GPU workers share the VM’s interprocess communication resources and shared memory instead of using a separate container limit.',
		'--ulimit':
			'Sets container resource limits. memlock limits pinned memory, stack limits stack size and nofile limits open file descriptors. A value of -1 removes the limit.',
		'--shm-size':
			'Limits shared memory in /dev/shm. Too little can interrupt communication between worker processes. This is not GPU memory.',
		'-p': 'Publishes a container port as host address:host port:container port. Binding to 127.0.0.1 keeps the published API local to this machine.',
		'-v': 'Mounts a volume, directory or file inside the container. Cache volumes persist when it stops. A :ro mount is read-only.',
		'--network':
			'Host networking shares the machine’s network stack so nodes can communicate. The container no longer has a separate network namespace.',
		'-e': 'Passes the following environment variable into the container. Without it, the engine inside does not receive that setting from this command.',
		'--entrypoint':
			'Replaces the image’s default startup program. Docker runs that program inside the image with the arguments that follow the image name.',
	},
	Python: {
		'-c': 'Runs the quoted Python code inside the container. It verifies the installer and starts the server with the arguments that follow only if the required patches were installed.',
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
	link.hidden = true;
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
			detail.textContent = `Couldn’t load ${tool} help. Check the command help before running this option.`;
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
	link.hidden = false;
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
		link.href = reference(tool, '--model');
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

function parameterText(command: string, start: number, name: string) {
	if (name === '--node-rank' || name === '--node_rank') {
		return RANK.exec(command.slice(start))?.[0] ?? name;
	}
	return name;
}

function parameterOwner(name: string, tool: Tool, engine: Tool): Tool {
	if (tool === 'Docker build') {
		return tool;
	}
	// Docker -e and the variable it sets belong to different references.
	if (!name.startsWith('-')) {
		return engine;
	}
	return name === '-m' && engine === 'SGLang' ? 'Python' : tool;
}

export function renderParameters(
	code: HTMLElement,
	hints: HTMLElement,
	command: string,
	engine: Tool
) {
	const parts: (string | HTMLButtonElement)[] = [];
	let offset = 0;
	let tool: Tool = command.startsWith('image=$(docker build ') ? 'Docker build' : engine;
	let previous = '';
	hints.replaceChildren();
	for (const { 0: word, index } of command.matchAll(WORD)) {
		if (previous === 'docker' && word === 'run') {
			tool = 'Docker';
		} else if (previous === '--entrypoint' && word === 'python3') {
			tool = 'Python';
		}
		const model = engine === 'vLLM' && previous === 'serve';
		previous = word;
		const name = model ? word : PARAMETER.exec(word)?.groups?.name;
		if (!name) {
			continue;
		}
		const start = word.startsWith("'") ? index + 1 : index;
		const text = parameterText(command, start, name);
		const owner = parameterOwner(name, tool, engine);
		parts.push(command.slice(offset, start), parameter(hints, owner, name, text, model));
		offset = start + text.length;
		if (name === '--entrypoint' || tool === 'Python') {
			tool = engine;
		}
	}
	code.replaceChildren(...parts, command.slice(offset));
}
