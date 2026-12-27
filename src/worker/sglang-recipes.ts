import images from '@/data/recipes/images.json';
import cookbook from '@/data/recipes/sglang.json';
import { checkModels, ENGINES } from '@/lib/model-fit.ts';
import type { RecipeLink, ServingRecipe } from '@/lib/serving-recipes.ts';
import { DEEPSEEK_MODEL, DEEPSEEK_TEMPLATE, SGLANG_ROOT } from '@/lib/serving-recipes.ts';
import { ModelLookupError } from '@/worker/hugging-face.ts';
import type { ContainerOptions } from '@/worker/recipe-commands.ts';
import {
	dockerPrefix,
	hasKey,
	LINE,
	pinnedImage,
	pinnedRevision,
} from '@/worker/recipe-commands.ts';
import { templateSetup } from '@/worker/template-setup.ts';

// Reviewed MI300X configurations from sgl-project/sglang (c9a29e11, 9676cc4e),
// python/sglang/cli/_commands and docs/src/snippets/configs. The URL selects
// a profile; neither page scripts nor arbitrary shell snippets are imported.
type Recipe = (typeof cookbook.recipes)[keyof typeof cookbook.recipes];
type Options = Record<string, string>;

interface Profile {
	checkpoint: string;
	container?: ContainerOptions;
	env?: string[];
	flags: string[];
	gpus: number;
	image?: string;
	note?: string;
	options: Options;
	port?: number;
	sourceSetup?: string;
	spx?: boolean;
}

interface Variants {
	env?: string[];
	flags: string[];
	note?: string;
	options: Options;
	sourceSetup?: string;
	toolcall?: Record<string, string[]>;
	variants: (Pick<Profile, 'checkpoint' | 'flags' | 'gpus' | 'options'> & {
		trustRemoteCode?: boolean;
	})[];
}

const { port: PORT } = ENGINES.sglang;
const TRUST = '--trust-remote-code';
const DEEPSEEK_AITER: Profile = {
	checkpoint: DEEPSEEK_MODEL,
	gpus: 8,
	port: 8000,
	image: 'rocm/sgl-dev@sha256:cf9817246e7eef2aadd929c633d6efb9830a68d8d1893623ac0bc77bf1f45a8c',
	note: 'We tested the full FP8 checkpoint on eight MI300X GPUs with an FP8 KV cache. The command verifies and installs SGLang and AITER patches. Optional fast MLA kernels are off. Allow about 689 GB for weights in Docker storage or export HF_CACHE with the absolute path to a dedicated cache on a larger disk before starting.',
	options: {},
	container: {
		hostIpc: true,
		setup: templateSetup({
			directory: 'deepseek-r1-fp8-sglang',
			files: [
				'install.sh',
				'aiter.files',
				'aiter.parts',
				'prs.txt',
				'sglang.files',
				'sglang.parts',
			],
			sha256: '6b41b435fca70d9b3766d6d806f9c4056de599c3f268d556d329a9a8ddc0eaa9',
			markers: ['/.hotaisle-sglang'],
		}),
	},
	env: ['SGLANG_USE_AITER=1', 'SGLANG_AITER_MLA_PERSIST=1'],
	flags: [
		'--tp 8',
		'--mem-fraction-static 0.8',
		'--disable-radix-cache',
		'--cuda-graph-max-bs-decode 128',
		'--kv-cache-dtype fp8_e4m3',
		'--attention-backend aiter',
		'--chunked-prefill-size 131072',
		'--max-prefill-tokens 131072',
		TRUST,
	],
};
const UNSUPPORTED =
	'This SGLang configuration isn’t available here. Choose an MI300X recipe from the model menu.';

function glmProfile(
	recipe: Extract<Recipe, { graphBatchFlag: string }>,
	selection: URLSearchParams
): Profile | undefined {
	const { glm } = cookbook;
	const strategy = selection.get('strategy') ?? glm.options.strategy;
	if (!hasKey(glm.strategies, strategy)) {
		return;
	}
	const options: Options = { ...glm.options, strategy };
	const profile = glm.strategies[strategy];
	const flags = [...glm.flags, ...profile.flags, ...glm.suffix];
	// SGLang 0.5.13 predates the separate decode and prefill graph limits.
	if ('graphBatch' in profile) {
		flags.push(`${recipe.graphBatchFlag} ${profile.graphBatch}`);
	}
	if ('parsers' in recipe) {
		const parsers = selection.get('parsers') ?? Object.keys(recipe.parsers)[0];
		if (!hasKey(recipe.parsers, parsers)) {
			return;
		}
		options.parsers = parsers;
		flags.push(...recipe.parsers[parsers]);
	}
	return {
		checkpoint: recipe.checkpoint,
		image: recipe.image,
		gpus: glm.gpus,
		spx: glm.spx,
		note: glm.note,
		options,
		flags,
	};
}

function attentionProfile(
	recipe: Extract<Recipe, { attentionDP: unknown }>,
	selection: URLSearchParams
): Profile | undefined {
	const strategy = selection.get('strategy') ?? recipe.options.strategy;
	if (!hasKey(recipe.strategies, strategy)) {
		return;
	}
	const { attentionDP, prefill } = recipe.strategies[strategy];
	const dp = attentionDP ? recipe.attentionDP : undefined;
	return {
		checkpoint: recipe.checkpoint,
		gpus: recipe.gpus,
		options: { ...recipe.options, strategy },
		env: [...recipe.env, ...(dp?.env ?? []), ...recipe.envSuffix],
		flags: [
			...recipe.flags,
			...(dp?.flags ?? []),
			...recipe.attentionFlags,
			prefill,
			...recipe.suffix,
		],
	};
}

// The first matching variant is the menu default. Resolve just the requested
// combination instead of materializing every size × precision × parser pair.
function variantProfile(recipe: Variants, selection: URLSearchParams): Profile | undefined {
	const variant = recipe.variants.find((candidate) =>
		Object.entries(candidate.options).every(
			([key, value]) => !selection.has(key) || selection.get(key) === value
		)
	);
	if (!variant) {
		return;
	}
	const options: Options = { ...recipe.options, ...variant.options };
	const flags = [...variant.flags];
	if (recipe.toolcall) {
		const toolcall = selection.get('toolcall') ?? Object.keys(recipe.toolcall)[0];
		if (!hasKey(recipe.toolcall, toolcall)) {
			return;
		}
		options.toolcall = toolcall;
		flags.push(...recipe.toolcall[toolcall]);
	}
	flags.push(...recipe.flags);
	if (variant.trustRemoteCode) {
		flags.push(TRUST);
	}
	return {
		checkpoint: variant.checkpoint,
		gpus: variant.gpus,
		options,
		env: recipe.env,
		note: recipe.note,
		sourceSetup: recipe.sourceSetup,
		flags,
	};
}

function selectProfile(recipe: Recipe, selection: URLSearchParams): Profile | undefined {
	if ('graphBatchFlag' in recipe) {
		return glmProfile(recipe, selection);
	}
	if ('attentionDP' in recipe) {
		return attentionProfile(recipe, selection);
	}
	if ('variants' in recipe) {
		return variantProfile(recipe, selection);
	}
	return recipe;
}

function launch(profile: Profile, rank?: number) {
	const { checkpoint, container, env = [], flags, image = images.sglang, port = PORT } = profile;
	const publishPort = !profile.sourceSetup && rank === undefined;
	const parts: string[] = [];
	if (profile.sourceSetup) {
		parts.push(...env, 'python3 -m sglang.launch_server');
	} else {
		const docker = dockerPrefix(
			pinnedImage(image),
			publishPort ? port : null,
			env.map((item) => `-e ${item}`),
			'python3',
			container
		);
		parts.push(`${docker} -m sglang.launch_server`);
	}
	if (rank !== undefined) {
		parts.push(
			`--node-rank ${rank}`,
			'--nnodes 2',
			`--dist-init-addr "\${HEAD_IP:?Set HEAD_IP}:20000"`
		);
	}
	parts.push(`--model-path ${checkpoint}`, `--revision ${pinnedRevision(checkpoint)}`, ...flags);
	parts.push(`--host ${publishPort ? '0.0.0.0' : '127.0.0.1'} --port ${port}`);
	return parts.join(LINE);
}

function supports(options: Profile['options'], selection: URLSearchParams) {
	for (const [key, value] of selection) {
		if (options[key] !== value) {
			return false;
		}
	}
	return true;
}

// Flash publishes its MI300X command in a separate InferenceX section, not
// in the hardware selector. Only substitute for recognized selector options.
function flashAlternative(
	{
		alternativeBackends,
		alternativeOptions,
		alternativeStrategies,
	}: Extract<Recipe, { alternativeBackends: unknown }>,
	hw: string,
	selection: URLSearchParams
) {
	const strategy = selection.get('strategy') ?? alternativeStrategies[0];
	return (
		hasKey(alternativeBackends, hw) &&
		alternativeStrategies.includes(strategy) &&
		supports(
			{ ...alternativeOptions, hw, strategy, kvDsaPair: alternativeBackends[hw] },
			selection
		)
	);
}

export function loadSglangRecipe({ id, page }: RecipeLink): ServingRecipe {
	if (!hasKey(cookbook.recipes, id)) {
		throw new ModelLookupError(UNSUPPORTED);
	}
	const recipe = cookbook.recipes[id];
	const selection = new URLSearchParams(page.hash.slice(1));
	const hw = selection.get('hw') ?? selection.get('hardware');
	let profile: Profile | undefined;
	let note: string | undefined;
	if (hw && hw !== 'mi300x') {
		if (!('alternativeBackends' in recipe && flashAlternative(recipe, hw, selection))) {
			throw new ModelLookupError(
				'This link selects different hardware. Choose an MI300X recipe from the model menu.'
			);
		}
		note = `Your link selects ${hw.toUpperCase()}. These commands use SGLang’s separate MI300X setup for eight concurrent requests instead.`;
		profile = recipe;
	} else {
		profile = selectProfile(recipe, selection);
		if (!(profile && supports(profile.options, selection))) {
			throw new ModelLookupError(UNSUPPORTED);
		}
	}
	const fragment =
		'section' in recipe ? recipe.section : new URLSearchParams(profile.options).toString();
	return buildSglangRecipe(profile, `${SGLANG_ROOT}${id}#${fragment}`, note);
}

// The optimized template is not a selectable SGLang Cookbook profile.
export function deepseekAiterRecipe() {
	const recipe = buildSglangRecipe(DEEPSEEK_AITER, DEEPSEEK_TEMPLATE);
	recipe.variant = 'AITER';
	recipe.tested = true;
	return recipe;
}

function buildSglangRecipe(profile: Profile, source: string, note = profile.note): ServingRecipe {
	return {
		engine: 'SGLang',
		checkpoint: profile.checkpoint,
		gpus: profile.gpus,
		note,
		sourceSetup: profile.sourceSetup,
		spx: profile.spx,
		source,
		commands:
			profile.options.nodes === 'multi-2'
				? [launch(profile, 0), launch(profile, 1)]
				: [launch(profile)],
		runtime: profile.sourceSetup ? 'SGLang' : 'Docker',
		trustRemoteCode: profile.flags.includes(TRUST),
		checkCommand: checkModels(profile.port ?? PORT),
	};
}
