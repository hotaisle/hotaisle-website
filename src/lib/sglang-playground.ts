import cookbook from '@/data/recipes/sglang.json';
import { recipeBlocked } from '@/lib/fit-launch.ts';
import { checkModels, ENGINES } from '@/lib/model-fit.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import { DEEPSEEK_TEMPLATE, parseRecipeURL } from '@/lib/serving-recipes.ts';
import type { SglangServing } from '@/lib/sglang-disaggregation.ts';
import { SGLANG_ROUTER_PORT, sglangServing } from '@/lib/sglang-disaggregation.ts';
import type { CookbookRecipe, SglangProfile } from '@/lib/sglang-profiles.ts';
import {
	aiterProfile,
	hasStrategies,
	launchSglang,
	selectProfile,
	sglangVersion,
	TRUST_REMOTE_CODE,
} from '@/lib/sglang-profiles.ts';
import { hasKey } from '@/worker/recipe-commands.ts';

const R1 = 'DeepSeek/DeepSeek-R1';
const R1_SCENARIOS = ['low-latency', 'high-throughput'];
const R1_STRATEGIES = ['tp', ...R1_SCENARIOS];
const REASONING = '--reasoning-parser';
const TOOL_CALL = '--tool-call-parser';

export interface PlaygroundBase {
	kind:
		| 'glm'
		| 'v4'
		| 'flash'
		| 'r1'
		| 'advanced'
		| 'minimax'
		| 'parsers'
		| 'pipeline'
		| 'tools'
		| 'coder';
	original: ServingRecipe;
	profile: SglangProfile;
	recipe: CookbookRecipe;
	source: string;
	strategies: readonly string[];
	strategy?: string;
}

export interface PlaygroundSettings extends SglangServing {
	backend: 'auto' | 'mori' | 'triton' | 'aiter';
	concurrency: number;
	cp: number;
	dp: number;
	ep: number;
	mamba: 'v1' | 'v2';
	reasoning: boolean;
	speculative: 'off' | 'mtp-314' | 'mtp-112';
	toolCall: boolean;
	tp: number;
}

// Only expose options applicable to this specific MI300X checkpoint. In
// particular, a Playground on another platform isn't evidence of ROCm support.
function playgroundKind(id: string, recipe: CookbookRecipe): PlaygroundBase['kind'] | undefined {
	if ('attentionDP' in recipe) {
		return 'v4';
	}
	if ('graphBatchFlag' in recipe) {
		return 'glm';
	}
	switch (id) {
		case R1:
			return 'r1';
		case 'GLM/GLM-5.3-Flash':
			return 'flash';
		case 'MiniMax/MiniMax-M3':
			return 'minimax';
		case 'GLM/GLM-5.1':
			return 'parsers';
		case 'Qwen/Qwen3.8':
			return 'pipeline';
		case 'Qwen/Qwen3-Coder-Next':
			return 'coder';
		default:
			return 'toolcall' in recipe ? 'tools' : undefined;
	}
}

function r1Selection(selection: URLSearchParams, strategy: string) {
	if (strategy === 'tp') {
		selection.delete('scenario');
		selection.delete('gpuCount');
	} else {
		selection.delete('strategy');
		selection.delete('thinking');
		selection.delete('toolcall');
		selection.set('scenario', strategy);
	}
}

function strategyOptions(
	recipe: CookbookRecipe,
	kind: PlaygroundBase['kind'],
	template: boolean,
	selection: URLSearchParams,
	requested?: string | null
) {
	let strategies: readonly string[] = [];
	let strategy: string | undefined;
	if (kind === 'r1') {
		strategies = template ? R1_SCENARIOS : R1_STRATEGIES;
		strategy = template ? 'low-latency' : (selection.get('scenario') ?? 'tp');
		if (requested && strategies.includes(requested)) {
			strategy = requested;
			r1Selection(selection, strategy);
		}
	} else if (hasStrategies(recipe)) {
		strategies = Object.keys(
			'attentionDP' in recipe ? recipe.strategies : cookbook.glm.strategies
		);
		if (requested && strategies.includes(requested)) {
			selection.set('strategy', requested);
		}
		strategy = selection.get('strategy') ?? undefined;
	}
	return { strategies, strategy };
}

export function playgroundBase(
	original: ServingRecipe,
	requested?: string | null
): PlaygroundBase | undefined {
	if (original.engine !== 'SGLang' || recipeBlocked(original)) {
		return;
	}
	const template = original.source === DEEPSEEK_TEMPLATE && original.variant === 'AITER';
	const link = parseRecipeURL(original.source);
	const id = template ? R1 : link?.id;
	if (!(link && id && hasKey(cookbook.recipes, id))) {
		return;
	}
	const recipe = cookbook.recipes[id];
	const kind = playgroundKind(id, recipe);
	if (!kind) {
		return;
	}
	const selection = new URLSearchParams(link.page.hash.slice(1));
	const { strategy, strategies } = strategyOptions(recipe, kind, template, selection, requested);
	const profile =
		template && strategy ? aiterProfile(strategy) : selectProfile(recipe, selection);
	if (!profile || profile.checkpoint !== original.checkpoint) {
		return;
	}
	// Static cookbook sections and the patched AITER template have no matrix hash.
	let { source } = original;
	if (!template && strategies.length) {
		link.page.hash = new URLSearchParams(profile.options).toString();
		source = link.page.href;
	}
	return {
		kind: kind === 'r1' && strategy !== 'tp' ? 'advanced' : kind,
		original,
		profile,
		recipe,
		source,
		strategies,
		strategy,
	};
}

function attentionFlags({ kind, recipe }: PlaygroundBase, { cp, dp }: PlaygroundSettings) {
	if (cp > 1) {
		return [`--attn-cp-size ${cp}`, '--enable-prefill-cp', '--cp-strategy interleave'];
	}
	if (!dp) {
		return [];
	}
	// The pinned GLM releases predate the separate attention DP size.
	if ('graphBatchFlag' in recipe) {
		return [`--dp-size ${dp}`, '--enable-dp-attention'];
	}
	const flags = [`--attn-dp-size ${dp}`];
	if (kind === 'v4' && dp > 1) {
		flags.push('--enable-prefill-delayer');
	}
	return flags;
}

function parserFlags({ recipe, kind }: PlaygroundBase, settings: PlaygroundSettings) {
	const flags: string[] = [];
	const auto = 'parsers' in recipe || kind === 'minimax';
	if (settings.reasoning) {
		const parser = kind === 'v4' ? 'deepseek-v4' : 'glm45';
		flags.push(`${REASONING} ${auto ? 'auto' : parser}`);
	}
	if (settings.toolCall) {
		const parser = kind === 'v4' ? 'deepseekv4' : 'glm47';
		flags.push(`${TOOL_CALL} ${auto ? 'auto' : parser}`);
	}
	return flags;
}

// Reuse the cookbook resolver for controls that also exist on the Deploy panel.
function selectedProfile({ kind, profile, recipe }: PlaygroundBase, settings: PlaygroundSettings) {
	const options = new URLSearchParams(profile.options);
	options.set('toolcall', settings.toolCall ? 'enabled' : 'disabled');
	if (kind === 'coder') {
		options.set('mambaCache', settings.mamba);
	}
	if (kind === 'r1') {
		const features = ['tp'];
		if (settings.dp) {
			features.push('dp');
		}
		if (settings.ep) {
			features.push('ep');
		}
		if (settings.speculative !== 'off') {
			features.push('mtp');
		}
		options.set('strategy', features.join(','));
		options.set('thinking', settings.reasoning ? 'enabled' : 'disabled');
	}
	const selected = selectProfile(recipe, options);
	if (!selected) {
		throw new Error('Invalid SGLang cookbook selection');
	}
	return selected;
}

// The separate MI300X InferenceX setup uses twice the concurrency for both
// batch limits. HiCache was measured only for the 24–40 request range.
function flashFlags(profile: SglangProfile, concurrency: number) {
	const limit = 2 * concurrency;
	const flags = profile.flags.map((flag) => {
		if (flag.startsWith('--max-running-requests ')) {
			return `--max-running-requests ${limit}`;
		}
		if (flag.startsWith('--cuda-graph-max-bs-decode ')) {
			return `--cuda-graph-max-bs-decode ${limit}`;
		}
		return flag;
	});
	if (concurrency >= 24) {
		flags.push('--enable-hierarchical-cache');
	}
	return flags;
}

function parallelFlags(base: PlaygroundBase, settings: PlaygroundSettings) {
	const { profile, kind } = base;
	const { tp, ep, backend, speculative } = settings;
	const flags: string[] = [];
	for (const flag of profile.flags) {
		if (flag.startsWith('--tp ')) {
			flags.push(`--tp ${tp}`, ...attentionFlags(base, settings));
		} else if (kind === 'minimax' && flag.startsWith('--moe-runner-backend ')) {
			flags.push(`--moe-runner-backend ${backend}`);
		} else if (
			!(
				flag.startsWith('--attn-dp-size ') ||
				flag === '--enable-prefill-delayer' ||
				flag.startsWith(REASONING) ||
				flag.startsWith(TOOL_CALL) ||
				flag.startsWith('--speculative-')
			)
		) {
			flags.push(flag);
		}
	}
	if (backend === 'mori') {
		flags.push('--moe-a2a-backend mori');
	}
	if (ep) {
		flags.push(`--ep ${ep}`);
	}
	if (kind === 'v4' && speculative !== 'off') {
		const steps = speculative === 'mtp-314' ? 3 : 1;
		flags.push(
			'--speculative-algorithm EAGLE',
			`--speculative-num-steps ${steps}`,
			'--speculative-eagle-topk 1',
			`--speculative-num-draft-tokens ${steps + 1}`
		);
	}
	flags.push(...parserFlags(base, settings));
	return flags;
}

function playgroundProfile(base: PlaygroundBase, settings: PlaygroundSettings): SglangProfile {
	const { profile } = base;
	switch (base.kind) {
		case 'flash':
			return { ...profile, flags: flashFlags(profile, settings.concurrency) };
		case 'pipeline':
		case 'parsers': {
			const flags = profile.flags.filter(
				(flag) =>
					(settings.reasoning || !flag.startsWith(REASONING)) &&
					(settings.toolCall || !flag.startsWith(TOOL_CALL))
			);
			if (base.kind === 'pipeline') {
				flags.push(...attentionFlags(base, settings));
				if (settings.ep) {
					flags.push(`--ep ${settings.ep}`);
				}
			}
			return { ...profile, flags };
		}
		case 'tools':
		case 'coder':
		case 'r1':
			return selectedProfile(base, settings);
		default:
			return {
				...profile,
				flags: parallelFlags(base, settings),
				gpus: hasStrategies(base.recipe) ? settings.tp : profile.gpus,
			};
	}
}

function launchNote(base: PlaygroundBase, launch: SglangProfile, settings?: PlaygroundSettings) {
	const { profile } = base;
	const { gpus } = launch;
	const notes = [launch.note];
	if (hasStrategies(base.recipe) && gpus < profile.gpus) {
		notes.push(
			`TP ${gpus} uses fewer GPUs than the ${profile.gpus}-GPU recipe. This is not a fit estimate. The model may run out of memory at startup.`
		);
	}
	if (base.kind === 'flash' && settings && settings.concurrency >= 24) {
		notes.push('HiCache needs about 118–131 GiB of host RAM per GPU at this concurrency.');
	}
	if (base.kind === 'coder' && settings?.mamba === 'v2') {
		notes.push('Mamba V2 needs the FLA kernel backend and extra GPU memory for cached states.');
	}
	return notes;
}

export function playgroundRecipe(
	base: PlaygroundBase,
	settings?: PlaygroundSettings
): ServingRecipe {
	const { original, recipe, source, strategy } = base;
	const editedTemplate = original.variant === 'AITER' && strategy === 'high-throughput';
	if (!settings && source === original.source && !editedTemplate) {
		return original;
	}
	const launch = settings ? playgroundProfile(base, settings) : base.profile;
	const serving =
		settings && (settings.cache || settings.role !== 'off')
			? sglangServing(settings, launch.checkpoint, base.kind === 'v4')
			: undefined;
	const role = serving?.role;
	if (settings && 'attentionDP' in recipe) {
		launch.env = [
			...recipe.env,
			...(settings.dp > 1 ? recipe.attentionDP.env : []),
			...recipe.envSuffix,
		];
	}
	if (serving) {
		launch.flags.push(...serving.flags);
		if (serving.env.length) {
			launch.env = [...(launch.env ?? []), ...serving.env];
		}
	}
	const commands = original.commands.map((_, rank) =>
		launchSglang(launch, original.commands.length > 1 ? rank : undefined, serving)
	);
	const notes = launchNote(base, launch, settings);
	const port = launch.port ?? ENGINES.sglang.port;
	return {
		...original,
		commands,
		gpus: launch.gpus,
		source,
		benchmark: undefined,
		launcher: undefined,
		manualOnly: undefined,
		launchVersion: sglangVersion(launch),
		testedAt: undefined,
		testedVersion: undefined,
		example: undefined,
		trustRemoteCode: launch.flags.includes(TRUST_REMOTE_CODE),
		note: [...notes, serving?.note].filter(Boolean).join(' '),
		port: role?.port ?? port,
		routerCommand: role?.routerCommand,
		checkCommand: checkModels(role ? SGLANG_ROUTER_PORT : port),
	};
}
