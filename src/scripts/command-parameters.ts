import parameterIndex from '@/data/recipes/parameter-index.json';
import sglang from '@/data/recipes/sglang-parameters.json';
import vllm from '@/data/recipes/vllm-parameters.json';
import type { Tool } from '@/scripts/command-parameter-references.ts';
import { reference } from '@/scripts/command-parameter-references.ts';

type Dictionary = Readonly<Record<string, string>>;

const HELP_GAP = 8;
const DESCRIPTIONS: Record<Tool, Dictionary> = {
	'llama.cpp': {
		ROCR_VISIBLE_DEVICES:
			'Exposes only these numbered AMD GPUs to the server. Adjust the indices if your free GPUs are numbered differently.',
		'--model':
			'Loads the GGUF model from the read-only mount. For a split model, name the first shard and keep all shards in the same directory.',
		'--alias':
			'Sets the model ID for OpenAI-compatible requests, including the verification command.',
		'--host':
			'Listens on the container network so Docker can forward the host’s loopback port.',
		'--port': 'Chooses the HTTP port inside the container. Docker maps it to localhost.',
		'--cors-origins':
			'The localhost setting restricts browser requests to the same origin. It does not authenticate API clients.',
		'--gpu-layers':
			'Offloads all model layers to the visible GPUs. Check the server log for the actual layer count.',
		'--fit':
			'Off disables automatic changes to the launch settings to fit available GPU memory.',
		'--split-mode': 'Layer mode divides whole layers and their caches across the visible GPUs.',
		'--ctx-size':
			'Sets the total token capacity. With a unified cache the slots share this budget.',
		'--parallel':
			'Limits the number of active request slots. Additional requests wait for a free slot.',
		'--kv-unified':
			'Shares one key and value cache across slots instead of fixing a separate context allowance for each slot.',
		'--verbosity':
			'Level 4 logs layer placement and cache allocations so you can verify GPU offload.',
	},
	Shell: {
		HF_CACHE:
			'Sets the parent directory for this launcher’s temporary weights and setup files. Defaults to the current directory.',
		'-eu': 'Stops the setup on a failed command or an unset variable so it does not run an incomplete download.',
		'-euo': 'Stops on a failed command or an unset variable. With pipefail, a failure anywhere in a pipeline counts.',
		'-f': 'Removes the temporary launcher on exit without prompting. A missing file is ignored.',
		'-rf': 'Removes the temporary directory and its contents on exit without prompting.',
		'-d': 'Creates a new directory instead of a temporary file and prints its path.',
		'-s': 'Checks that the generated sample exists and is not empty before saving it.',
		'-er': 'Prints the image data without JSON quotes and fails if the filter returns no usable value.',
		'-p': 'Creates the directory and any missing parents. Existing directories are kept.',
		'--check': 'Verifies the downloaded file against its expected SHA-256 before using it.',
		'--status': 'Reports the check through its exit status. A mismatch stops the script.',
		'-u': 'Reads your numeric user ID so the downloaded files belong to you.',
		'-g': 'Reads your primary group ID for the container process.',
		'-c': 'Prints the group ID of a GPU device so the container can access it without running as root.',
	},
	River: {
		'--prompt': 'Text for River to continue. Keep it within 128 input tokens.',
		'--tokens':
			'Limits how many new tokens to generate, up to 128. Each step reads additional weights from disk.',
	},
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
		'-i': 'Keeps standard input open so Python receives the download script.',
		'--user': 'Runs as the specified user and group instead of root.',
		'--cap-drop': 'ALL removes the container’s extra Linux privileges.',
		'--read-only': 'Makes the container filesystem read-only except for writable mounts.',
		'--tmpfs':
			'Creates temporary, memory-backed space for compilation. The size is a limit, not preallocated GPU memory.',
		HOME: 'Sets the home directory inside the container so temporary files go to writable storage.',
		HF_HOME: 'Selects where the Hugging Face client stores its cache.',
		HF_HUB_OFFLINE: 'Uses local files instead of contacting Hugging Face.',
		'--rm': 'Removes the container and its writable layer when it stops. The image and named volumes remain.',
		'--device':
			'Makes a host device available inside the container. ROCm uses /dev/kfd and /dev/dri for GPU access. /dev/infiniband exposes devices for RDMA transfers between hosts.',
		'--cap-add':
			'Grants a specific Linux capability. IPC_LOCK lets the container lock memory in RAM so transfer buffers cannot be swapped out during RDMA.',
		'--group-add':
			'Adds a supplementary group to the container process. The video group can grant access to GPU device files.',
		'--security-opt':
			'The no-new-privileges setting prevents processes inside the container from gaining privileges by running another program.',
		'--ipc':
			'Host mode lets the GPU workers share the VM’s interprocess communication resources and shared memory instead of using a separate container limit.',
		'--ulimit':
			'Sets container resource limits. memlock limits pinned memory, stack limits stack size and nofile limits open file descriptors. A value of -1 removes the limit.',
		'--shm-size':
			'Limits shared memory in /dev/shm. Too little can interrupt communication between worker processes. This is not GPU memory.',
		'-p': 'Publishes a container port as host address:host port:container port. Binding to 127.0.0.1 keeps the published API local to this machine.',
		'-v': 'Mounts a volume, directory or file inside the container. Cache volumes persist when it stops. A :ro mount is read-only.',
		'--network':
			'Host mode shares the machine’s network stack. None disables external networking inside the container.',
		'-e': 'Passes the following environment variable into the container. Without it, the engine inside does not receive that setting from this command.',
		'--entrypoint':
			'Replaces the image’s default startup program. Docker runs that program inside the image with the arguments that follow the image name.',
	},
	Python: {
		'-IB': 'Runs isolated from user packages and Python environment settings without writing bytecode caches.',
		'-IBu': 'Runs isolated without writing bytecode caches and prints progress without buffering.',
		'-I': 'Isolates setup from Python environment settings, user packages and the working directory.',
		'-B': 'Skips writing Python bytecode caches during setup.',
		'-S': 'Skips site initialization so installed packages cannot run startup hooks during setup.',
		'-c': 'Runs the quoted Python code inside the container. The server starts only after setup and verification succeed.',
		'-m': 'Runs an installed Python module as a program. Here it starts the SGLang server using the current Python environment.',
	},
	base64: {
		'-d': 'Decodes the Base64 text from the server into the original image bytes.',
	},
	tr: {
		'-d': 'Deletes line breaks so the encoded audio fits in a JSON string.',
	},
	curl: {
		'-fsS': 'Stops on HTTP errors and hides progress while keeping error messages visible.',
		'-o': 'Saves the response at the given path.',
		'-q': 'Skips the default curl configuration file. Keep this as the first option.',
		'-H': 'Sets a request header. Here Content-Type tells the server to read the body as JSON.',
		'--silent': 'Hides the progress meter and messages without suppressing the response body.',
		'--show-error': 'Shows an error message if the transfer fails, even with --silent.',
		'--data-binary':
			'Posts the request body unchanged. A leading @ reads the body from the named file.',
		'--form': 'Sends a multipart field. Here @ uploads the source image from a local file.',
		'--form-string':
			'Sends a multipart field as literal text, so a leading @ does not upload a file.',
		'--proto': 'Restricts which transfer protocols curl may use. Here only HTTPS is allowed.',
		'--fail-early':
			'Stops the download if any shard fails, so an incomplete set does not start the server.',
		'--location': 'Follows the repository’s redirects to the weight files.',
		'--parallel': 'Downloads multiple shards at the same time.',
		'--parallel-max': 'Limits the number of simultaneous shard downloads.',
		'--create-dirs': 'Creates the output directory for the GGUF weights.',
		'--output':
			'Sets the path for the downloaded file. For split models, #1 expands to the shard number from the URL range.',
		'--json': 'Sends the chat request as JSON and asks the server for a JSON response.',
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
const PARAMETER = /^'?(?<name>--?[A-Za-z][\w.-]*\+?(?=[=)]|$)|[A-Z][A-Z0-9_]*(?==))/u;
// Unlike quoted request data, the cleanup command passed to trap runs on exit.
const CLEANUP_OPTION = /^'rm (?<name>-[a-z]+)\b/u;
const DEVICE_LOOKUP = /\$\((?:id|stat) (?<flag>-[ugc])\b/gu;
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
	// Prefer the engine's own help where available.
	if (tool === 'Docker' && !DESCRIPTIONS[engine][name] && DESCRIPTIONS.Docker[name]) {
		return tool;
	}
	if (!name.startsWith('-')) {
		return DESCRIPTIONS.Shell[name] ? 'Shell' : engine;
	}
	return name === '-m' && engine === 'SGLang' ? 'Python' : tool;
}

function commandTool(previous: string, word: string, current: Tool, engine: Tool): Tool {
	// Omni checks use -d for three different operations.
	if (engine === 'curl') {
		if (word === 'tr' || word === 'base64') {
			return word;
		}
		if (word === 'jq' || word === 'test' || word.endsWith('=$(mktemp')) {
			return 'Shell';
		}
	}
	if (word === 'set' || word === 'mkdir' || word === 'sha256sum') {
		return 'Shell';
	}
	if (word === '/runner.py') {
		return 'River';
	}
	if (word === 'curl') {
		return 'curl';
	}
	if (previous === 'docker' && word === 'run') {
		return 'Docker';
	}
	if (previous === '--entrypoint' && word === 'python3') {
		return 'Python';
	}
	return current;
}

// Quoted arguments are normally opaque. These numeric ID lookups execute on the host.
function deviceParameters(
	word: string,
	index: number,
	hints: HTMLElement,
	parts: (string | HTMLButtonElement)[],
	command: string,
	previousOffset: number
) {
	let offset = previousOffset;
	for (const match of word.matchAll(DEVICE_LOOKUP)) {
		const [lookup, flag] = match;
		const start = index + match.index + lookup.length - flag.length;
		parts.push(command.slice(offset, start), parameter(hints, 'Shell', flag, flag, false));
		offset = start + flag.length;
	}
	return offset;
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
		tool = commandTool(previous, word, tool, engine);
		const model = engine === 'vLLM' && previous === 'serve';
		const option = tool === 'Shell' && previous === 'trap' ? CLEANUP_OPTION : PARAMETER;
		previous = word;
		const name = model ? word : option.exec(word)?.groups?.name;
		if (!name) {
			if (tool === 'Docker' && word.startsWith('"$(')) {
				offset = deviceParameters(word, index, hints, parts, command, offset);
			}
			continue;
		}
		const start = index + word.indexOf(name);
		const text = parameterText(command, start, name);
		const owner = parameterOwner(name, tool, engine);
		parts.push(command.slice(offset, start), parameter(hints, owner, name, text, model));
		offset = start + text.length;
		if (name === '--entrypoint' || (tool === 'Python' && (name === '-c' || name === '-m'))) {
			tool = engine;
		}
	}
	code.replaceChildren(...parts, command.slice(offset));
}
