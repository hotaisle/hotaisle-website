import cookbook from '@/data/recipes/sglang.json';
import { checkModels, ENGINES } from '@/lib/model-fit.ts';
import type { RecipeLink, ServingRecipe } from '@/lib/serving-recipes.ts';
import { DEEPSEEK_TEMPLATE, SGLANG_ROOT } from '@/lib/serving-recipes.ts';
import type { SglangProfile as Profile, CookbookRecipe as Recipe } from '@/lib/sglang-profiles.ts';
import {
	DEEPSEEK_AITER,
	launchSglang,
	selectProfile,
	sglangVersion,
	supportsSelection,
	TRUST_REMOTE_CODE,
} from '@/lib/sglang-profiles.ts';
import { ModelLookupError } from '@/worker/hugging-face.ts';
import { hasKey } from '@/worker/recipe-commands.ts';

const { port: PORT } = ENGINES.sglang;
const UNSUPPORTED =
	'This SGLang configuration isn’t available here. Choose an MI300X recipe from the model menu.';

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
		supportsSelection(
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
		if (!profile) {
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
	return recipe;
}

function buildSglangRecipe(profile: Profile, source: string, note = profile.note): ServingRecipe {
	const port = profile.port ?? PORT;
	return {
		benchmark: profile.benchmark,
		launchVersion: sglangVersion(profile),
		testedVersion: profile.benchmark?.testedVersion,
		engine: 'SGLang',
		checkpoint: profile.checkpoint,
		gpus: profile.gpus,
		note,
		sourceSetup: profile.sourceSetup,
		spx: profile.spx,
		source,
		commands:
			profile.options.nodes === 'multi-2'
				? [launchSglang(profile, 0), launchSglang(profile, 1)]
				: [launchSglang(profile)],
		runtime: profile.sourceSetup ? 'SGLang' : 'Docker',
		trustRemoteCode: profile.flags.includes(TRUST_REMOTE_CODE),
		port,
		checkCommand: checkModels(port),
	};
}
