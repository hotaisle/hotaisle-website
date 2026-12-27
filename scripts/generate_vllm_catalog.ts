import { write } from 'bun';
import { repositoryId } from '@/lib/fit-models.ts';
import { recipeTools } from '@/lib/fit-tools.ts';
import { VLLM_BROWSE, VLLM_ORIGIN } from '@/lib/serving-recipes.ts';
import { isRecord } from '@/worker/form-request.ts';
import { isRestrictedModel } from '@/worker/hugging-face.ts';
import { loadVllmRecipe } from '@/worker/vllm-recipes.ts';

const FLIGHT_CHUNK = /self\.__next_f\.push\((?<chunk>\[1,.*?\])\)<\/script>/gsu;
const VARIANT = /^[\w.-]+$/u;
const CONCURRENCY = 4;
const OUTPUT = new URL('../src/data/recipes/vllm-catalog.json', import.meta.url);

interface Entry {
	checkpoint?: string;
	id: string;
	precision: string;
	tools?: true;
	variant: string;
}

async function get(url: string) {
	const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
	if (!response.ok) {
		throw new Error(`${url}: HTTP ${response.status}`);
	}
	return response;
}

// models.json lists checkpoints, but only the browse page associates each
// variant with its selectable GPUs. Decode its data without running page scripts.
function browseRecipes(html: string): unknown[] {
	const flight = Array.from(
		html.matchAll(FLIGHT_CHUNK),
		([, chunk]) => JSON.parse(chunk)[1]
	).join('');
	const line = flight.split('\n').find((value) => value.includes('"recipes":[{"hf_id"'));
	if (!line) {
		throw new Error('Missing vLLM browse data. Check the recipe index format.');
	}
	let recipes: unknown[] = [];
	JSON.parse(line.slice(line.indexOf(':') + 1), (key, value: unknown) => {
		if (key === 'recipes' && Array.isArray(value)) {
			recipes = value;
		}
		return value;
	});
	return recipes;
}

function entries(recipe: unknown): Entry[] {
	if (!(isRecord(recipe) && Array.isArray(recipe.variants))) {
		throw new Error('Invalid vLLM recipe index entry');
	}
	const id = repositoryId(recipe.hf_id);
	if (!id || id !== recipe.hf_id) {
		throw new Error(`Invalid vLLM repository: ${recipe.hf_id}`);
	}
	if (isRestrictedModel(id)) {
		return [];
	}
	const result: Entry[] = [];
	for (const variant of recipe.variants) {
		if (!(isRecord(variant) && Array.isArray(variant.hardware))) {
			throw new Error(`Missing hardware list for ${id}`);
		}
		if (!variant.hardware.includes('mi300x')) {
			continue;
		}
		const { key, precision } = variant;
		if (typeof key !== 'string' || !VARIANT.test(key) || typeof precision !== 'string') {
			throw new Error(`Invalid variant for ${id}`);
		}
		result.push({ id, variant: key, precision });
	}
	return result;
}

// A quantized variant may use an entirely different publisher's checkpoint.
// Store only discovery metadata, never upstream commands or Docker images.
async function addLaunchMetadata(entry: Entry) {
	const { id, variant } = entry;
	const page = new URL(`${VLLM_ORIGIN}/${id}?hardware=mi300x&variant=${variant}`);
	try {
		const recipe = await loadVllmRecipe({ id, page, engine: 'vLLM' }, fetch);
		if (recipe.checkpoint !== id) {
			entry.checkpoint = recipe.checkpoint;
		}
		if (recipeTools(recipe) === 'enabled') {
			entry.tools = true;
		}
	} catch (cause) {
		throw new Error(`Could not load ${page.href}`, { cause });
	}
}

const catalog = browseRecipes(await (await get(VLLM_BROWSE)).text()).flatMap(entries);
const entryKey = ({ id, variant }: Entry) => `${id}:${variant}`;
if (!catalog.length || new Set(catalog.map(entryKey)).size !== catalog.length) {
	throw new Error('Empty or duplicate MI300X recipe list');
}
catalog.sort((a, b) => entryKey(a).localeCompare(entryKey(b), 'en'));
const pending = catalog.values();
await Promise.all(
	Array.from({ length: CONCURRENCY }, async () => {
		for (const entry of pending) {
			// biome-ignore lint/performance/noAwaitInLoops: Each worker takes one recipe at a time to bound concurrency at the upstream API.
			await addLaunchMetadata(entry);
		}
	})
);
await write(OUTPUT, `${JSON.stringify(catalog, null, '\t')}\n`);
console.log(
	`Indexed ${catalog.length} MI300X configurations from ${new Set(catalog.map(({ id }) => id)).size} vLLM recipes.`
);
