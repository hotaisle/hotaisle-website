import images from '@/data/recipes/images.json';
import cookbook from '@/data/recipes/sglang.json';
import { checkModels, ENGINES } from '@/lib/model-fit.ts';
import type { RecipeLink, ServingRecipe } from '@/lib/serving-recipes.ts';
import { SGLANG_ROOT } from '@/lib/serving-recipes.ts';
import { ModelLookupError } from '@/worker/hugging-face.ts';
import { dockerRun, hasKey, LINE, pinnedImage, pinnedRevision } from '@/worker/recipe-commands.ts';

// Reviewed MI300X configurations from sgl-project/sglang (c9a29e11, 9676cc4e),
// python/sglang/cli/_commands and docs/src/snippets/configs. The URL selects
// a profile; neither page scripts nor arbitrary shell snippets are imported.
type Recipe = (typeof cookbook.recipes)[keyof typeof cookbook.recipes];
type Options = Record<string, string>;

interface Profile {
	checkpoint: string;
	env?: string[];
	flags: string[];
	gpus: number;
	image?: string;
	note?: string;
	options: Options;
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

function launch(
	{ checkpoint, env = [], flags, image = images.sglang, sourceSetup }: Profile,
	rank?: number
) {
	const publishPort = !sourceSetup && rank === undefined;
	const parts = sourceSetup
		? [...env, 'python3 -m sglang.launch_server']
		: [
				dockerRun(publishPort ? PORT : null),
				...env.map((item) => `-e ${item}`),
				`--entrypoint python3 ${pinnedImage(image)} -m sglang.launch_server`,
			];
	if (rank !== undefined) {
		parts.push(
			`--node-rank ${rank}`,
			'--nnodes 2',
			`--dist-init-addr "\${HEAD_IP:?Set HEAD_IP}:20000"`
		);
	}
	parts.push(`--model-path ${checkpoint}`, `--revision ${pinnedRevision(checkpoint)}`, ...flags);
	parts.push(`--host ${publishPort ? '0.0.0.0' : '127.0.0.1'} --port ${PORT}`);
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
	return {
		engine: 'SGLang',
		checkpoint: profile.checkpoint,
		gpus: profile.gpus,
		note: note ?? profile.note,
		sourceSetup: profile.sourceSetup,
		spx: profile.spx,
		source: `${SGLANG_ROOT}${id}#${fragment}`,
		commands:
			profile.options.nodes === 'multi-2'
				? [launch(profile, 0), launch(profile, 1)]
				: [launch(profile)],
		runtime: profile.sourceSetup ? 'SGLang' : 'Docker',
		trustRemoteCode: profile.flags.includes(TRUST),
		checkCommand: checkModels(PORT),
	};
}
