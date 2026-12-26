import path from 'node:path';
import { file, write } from 'bun';
import type { Document, Element } from 'happy-dom';
import { Window } from 'happy-dom';
import sources from '@/data/recipes/parameter-sources.json';

const DIRECTORY = path.join(import.meta.dirname, '../src/data/recipes');
const ENGINES = ['SGLang', 'vLLM'] as const;
type Engine = (typeof ENGINES)[number];
type Dictionary = Record<string, string>;
interface Entry {
	description: string;
	names: string[];
}

const FLAG = /^--?[a-zA-Z][\w-]*$/u;
const WHITESPACE = /\s+/gu;
const METADATA = /^(?:Default|Possible choices):/u;
const DEPRECATION =
	/(?:^|\. )(?<status>Deprecated(?: (?:with|since|in) [^,]+?)?)(?=,|[.:](?: |$))/u;
const PREVIEW_LENGTH = 320;
const FETCH_TIMEOUT_MS = 30_000;

// These arguments deliberately use argparse.SUPPRESS. Their definitions and
// call sites, not a missing help string, tell us they're internal, not retired.
const INTERNAL: Record<Engine, Dictionary> = {
	// python/sglang/srt/arg_groups/fields/observability.py
	SGLang: {
		'--forward-pass-metrics-worker-id':
			'Internal worker identifier for per-iteration forward pass metrics. It lets a metrics consumer distinguish workers.',
		'--forward-pass-metrics-ipc-name':
			'Internal IPC endpoint for publishing per-iteration forward pass metrics to a local subscriber. It is not the HTTP serving port.',
	},
	// vllm/entrypoints/common/cli_args.py and vllm/entrypoints/cli/serve.py
	vLLM: {
		'--headless-client-handshake-address':
			'Internal address the Rust frontend passes to headless engines to establish their connection. It is not the public API address.',
	},
};

function text(element: Element | null | undefined) {
	return element?.textContent.replace(WHITESPACE, ' ').trim() ?? '';
}

function namesIn(element: Element) {
	return Array.from(element.querySelectorAll('code'), text);
}

function* vllmEntries(document: Document): Generator<Entry> {
	for (const heading of document.querySelectorAll('h4')) {
		const list = heading.nextElementSibling;
		if (!text(heading).startsWith('-')) {
			continue;
		}
		if (list?.localName !== 'dl') {
			throw new Error(`Missing vLLM definitions for ${text(heading)}`);
		}
		const description = Array.from(list.querySelectorAll('dd'), text)
			.filter((line) => !METADATA.test(line))
			.join(' ');
		yield { names: namesIn(heading), description };
	}
}

function* sglangEntries(document: Document): Generator<Entry> {
	for (const table of document.querySelectorAll('table')) {
		if (text(table.querySelector('th')) !== 'Argument') {
			continue;
		}
		for (const row of table.querySelectorAll('tr')) {
			const [argument, description] = row.querySelectorAll('td');
			if (!argument || text(argument).includes('no CLI flag')) {
				continue;
			}
			yield {
				names: namesIn(argument),
				// The HTML renderer drops inline JSON objects from these examples.
				description: text(description)
					.replace(', e.g. .', '.')
					.replace('JSON with schema .', 'JSON.'),
			};
		}
	}
}

function preview(description: string) {
	if (description.length <= PREVIEW_LENGTH) {
		return description;
	}
	const prefix = description.slice(0, PREVIEW_LENGTH);
	const end = prefix.lastIndexOf('. ');
	return end > 0 ? prefix.slice(0, end + 1) : `${prefix.slice(0, prefix.lastIndexOf(' '))}…`;
}

function isOpposite(primary: string, flag: string) {
	return (
		flag === `--no-${primary.slice(2)}` ||
		flag === primary.replace('--enable-', '--disable-') ||
		flag === primary.replace('--disable-', '--enable-')
	);
}

function optionDescription(engine: Engine, primary: string, description: string) {
	const prose =
		description === '==SUPPRESS==' || description === '—'
			? INTERNAL[engine][primary]
			: description;
	if (!prose) {
		throw new Error(`Missing ${engine} help for ${primary}. Check its upstream definition.`);
	}
	return prose;
}

function catalog(engine: Engine, entries: Iterable<Entry>) {
	const seen = new Set<string>();
	const help: Dictionary = {};
	const aliases: Dictionary = {};
	const opposites: Dictionary = {};
	const deprecated: Dictionary = {};
	for (const { names, description } of entries) {
		const [primary, ...alternatives] = names;
		if (!primary?.startsWith('--')) {
			throw new Error(`Missing ${engine} option name: ${description}`);
		}
		for (const name of names) {
			if (!FLAG.test(name) || seen.has(name)) {
				throw new Error(`Invalid or duplicate ${engine} option: ${name}`);
			}
			seen.add(name);
		}
		for (const alternative of alternatives) {
			const map = isOpposite(primary, alternative) ? opposites : aliases;
			map[alternative] = primary;
		}
		const prose = optionDescription(engine, primary, description);
		// A deprecated value, related option or future plan doesn't retire the flag.
		const status = DEPRECATION.exec(prose)?.groups?.status;
		if (status) {
			deprecated[primary] = status;
		}
		help[primary] = preview(prose);
	}
	if (!seen.size) {
		throw new Error(`No ${engine} options found. Check the reference layout.`);
	}
	return { help, index: { aliases, opposites, deprecated }, seen };
}

export async function parseReference(engine: Engine, html: string) {
	const window = new Window({
		settings: {
			disableJavaScriptEvaluation: true,
			disableJavaScriptFileLoading: true,
			disableCSSFileLoading: true,
			disableIframePageLoading: true,
		},
	});
	try {
		const document = new window.DOMParser().parseFromString(html, 'text/html');
		return catalog(engine, engine === 'vLLM' ? vllmEntries(document) : sglangEntries(document));
	} finally {
		await window.happyDOM.close();
	}
}

async function refresh(engine: Engine) {
	const response = await fetch(sources[engine], {
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	if (!response.ok) {
		throw new Error(`${engine} reference returned HTTP ${response.status}`);
	}
	const result = await parseReference(engine, await response.text());
	console.info(
		`${engine}: ${result.seen.size} spellings, ${Object.keys(result.index.deprecated).length} deprecation notices`
	);
	return result;
}

function save(name: string, data: object) {
	return write(path.join(DIRECTORY, name), `${JSON.stringify(data, null, '\t')}\n`);
}

// Never infer that a flag was removed from the CLI because a docs page changed.
async function checkCoverage(catalogs: Record<Engine, ReturnType<typeof catalog>>) {
	const index = file(path.join(DIRECTORY, 'parameter-index.json'));
	if (!(await index.exists())) {
		return;
	}
	const previous: Record<Engine, ReturnType<typeof catalog>['index']> = await index.json();
	await Promise.all(
		ENGINES.map(async (engine) => {
			const help: Dictionary = await file(
				path.join(DIRECTORY, `${engine.toLowerCase()}-reference.json`)
			).json();
			const { aliases, opposites } = previous[engine];
			const missing = [help, aliases, opposites].flatMap((map) =>
				Object.keys(map).filter((key) => !catalogs[engine].seen.has(key))
			);
			if (missing.length) {
				throw new Error(
					`Review missing ${engine} flags before removing them from the snapshot: ${missing.join(', ')}`
				);
			}
		})
	);
}

if (import.meta.main) {
	const [sglang, vllm] = await Promise.all(ENGINES.map(refresh));
	await checkCoverage({ SGLang: sglang, vLLM: vllm });
	await Promise.all([
		save('sglang-reference.json', sglang.help),
		save('vllm-reference.json', vllm.help),
		save('parameter-index.json', { SGLang: sglang.index, vLLM: vllm.index }),
	]);
}
