import images from '@/data/recipes/images.json';
import cookbook from '@/data/recipes/sglang.json';
import { ENGINES } from '@/lib/model-fit.ts';
import type { ServingCommand } from '@/lib/sglang-disaggregation.ts';
import type { ContainerOptions } from '@/worker/recipe-commands.ts';
import {
	dockerPrefix,
	hasKey,
	LINE,
	pinnedImage,
	pinnedRevision,
} from '@/worker/recipe-commands.ts';
import { templateSetup } from '@/worker/template-setup.ts';

const RELEASE_TAG = /:v(?<version>\d+\.\d+\.\d+(?:\.post\d+)?)-rocm/u;

export type CookbookRecipe = (typeof cookbook.recipes)[keyof typeof cookbook.recipes];
export type StrategyRecipe = Extract<
	CookbookRecipe,
	{ graphBatchFlag: string } | { attentionDP: unknown }
>;

export interface SglangProfile {
	checkpoint: string;
	container?: ContainerOptions;
	env?: string[];
	flags: string[];
	gpus: number;
	image?: string;
	launchVersion?: string;
	note?: string;
	options: Record<string, string>;
	port?: number;
	rocm72?: boolean;
	spx?: boolean;
}

interface Variants {
	env?: string[];
	flags: string[];
	note?: string;
	options: SglangProfile['options'];
	toolcall?: Record<string, string[]>;
	variants: (Pick<SglangProfile, 'checkpoint' | 'flags' | 'gpus' | 'options'> & {
		trustRemoteCode?: boolean;
	})[];
}

// Reviewed MI300X configurations from sgl-project/sglang (c9a29e11, 9676cc4e,
// 7d89c9bc): python/sglang/cli/_commands and docs/src/snippets/configs.
// A selection can choose argument groups, never supply shell text.
export const TRUST_REMOTE_CODE = '--trust-remote-code';
const R1 = cookbook.recipes['DeepSeek/DeepSeek-R1'];
// Only plain TP uses four GPUs. The cookbook's feature combinations and scenarios use eight.
const R1_FULL_NODE = 8;
const R1_STRATEGIES = {
	tp: [`--tp ${R1_FULL_NODE}`],
	dp: [`--attn-dp-size ${R1_FULL_NODE}`],
	ep: [`--ep ${R1_FULL_NODE}`],
	mtp: [
		'--speculative-algorithm EAGLE',
		'--speculative-num-steps 3',
		'--speculative-eagle-topk 1',
		'--speculative-num-draft-tokens 4',
	],
};
const R1_GRAPH_BATCH = { 'low-latency': 128, 'high-throughput': 512 };
const PATCHED_AITER = {
	port: 8000,
	image: 'rocm/sgl-dev@sha256:cf9817246e7eef2aadd929c633d6efb9830a68d8d1893623ac0bc77bf1f45a8c',
	launchVersion: '17c0bb6bf (patched)',
	note: 'The command verifies and installs SGLang and AITER patches. Optional fast MLA kernels are off. Allow about 689 GB for weights in Docker storage or export HF_CACHE with the absolute path to a dedicated cache on a larger disk before starting.',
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
};

// The cookbook uses the same launch arguments with the standard image.
export const DEEPSEEK_AITER: SglangProfile = {
	...advancedR1Profile('low-latency'),
	...PATCHED_AITER,
};

export function aiterProfile(strategy: string): SglangProfile | undefined {
	if (strategy === 'low-latency') {
		return DEEPSEEK_AITER;
	}
	if (strategy === 'high-throughput') {
		return { ...advancedR1Profile(strategy), ...PATCHED_AITER };
	}
}

function advancedR1Profile(scenario: keyof typeof R1_GRAPH_BATCH): SglangProfile {
	const { checkpoint, options } = R1;
	return {
		checkpoint,
		gpus: R1_FULL_NODE,
		options: {
			hw: options.hw,
			quantization: options.quantization,
			gpuCount: String(R1_FULL_NODE),
			scenario,
		},
		rocm72: true,
		env: ['SGLANG_USE_AITER=1', 'SGLANG_AITER_MLA_PERSIST=1'],
		flags: [
			...R1_STRATEGIES.tp,
			'--mem-fraction-static 0.8',
			'--disable-radix-cache',
			`--cuda-graph-max-bs-decode ${R1_GRAPH_BATCH[scenario]}`,
			'--kv-cache-dtype fp8_e4m3',
			'--attention-backend aiter',
			'--chunked-prefill-size 131072',
			'--max-prefill-tokens 131072',
			TRUST_REMOTE_CODE,
		],
	};
}

function r1Profile(selection: URLSearchParams): SglangProfile | undefined {
	if (selection.has('scenario') || selection.has('gpuCount')) {
		const scenario = selection.get('scenario') ?? 'low-latency';
		return hasKey(R1_GRAPH_BATCH, scenario) ? advancedR1Profile(scenario) : undefined;
	}
	const strategy = selection.get('strategy') ?? R1.options.strategy;
	const thinking = selection.get('thinking') === 'enabled';
	const toolcall = selection.get('toolcall') === 'enabled';
	if (strategy === 'tp' && !thinking && !toolcall) {
		return R1;
	}
	const modes = strategy.split(',');
	if (!modes.includes('tp') || new Set(modes).size !== modes.length) {
		return;
	}
	const flags: string[] = [];
	for (const mode of modes) {
		if (!hasKey(R1_STRATEGIES, mode)) {
			return;
		}
		flags.push(...R1_STRATEGIES[mode]);
	}
	const options = { ...R1.options, strategy };
	if (thinking) {
		options.thinking = 'enabled';
		flags.push('--reasoning-parser deepseek-r1');
	}
	if (toolcall) {
		options.toolcall = 'enabled';
		// The ROCm image clones SGLang under /sgl-workspace.
		flags.push(
			'--tool-call-parser deepseekv3',
			'--chat-template /sgl-workspace/sglang/examples/chat_template/tool_chat_template_deepseekr1.jinja'
		);
	}
	return { checkpoint: R1.checkpoint, gpus: R1_FULL_NODE, options, flags };
}

// The first matching variant is the menu default. Resolve just the requested
// combination instead of materializing every size × precision × parser pair.
function variantProfile(recipe: Variants, selection: URLSearchParams): SglangProfile | undefined {
	const variant = recipe.variants.find((candidate) =>
		Object.entries(candidate.options).every(
			([key, value]) => !selection.has(key) || selection.get(key) === value
		)
	);
	if (!variant) {
		return;
	}
	const options: SglangProfile['options'] = { ...recipe.options, ...variant.options };
	const flags = [...variant.flags];
	if (recipe.toolcall) {
		const toolcall = selection.get('toolcall') ?? Object.keys(recipe.toolcall)[0];
		if (!hasKey(recipe.toolcall, toolcall)) {
			return;
		}
		options.toolcall = toolcall;
		flags.push(...recipe.toolcall[toolcall]);
	}
	if (options.mambaCache === 'v1' && selection.get('mambaCache') === 'v2') {
		options.mambaCache = 'v2';
		flags.push('--mamba-radix-cache-strategy extra_buffer', '--page-size 64');
	}
	flags.push(...recipe.flags);
	if (variant.trustRemoteCode) {
		flags.push(TRUST_REMOTE_CODE);
	}
	return {
		checkpoint: variant.checkpoint,
		gpus: variant.gpus,
		options,
		env: recipe.env,
		note: recipe.note,
		flags,
	};
}

export function supportsSelection(options: SglangProfile['options'], selection: URLSearchParams) {
	const seen = new Set<string>();
	for (const [key, value] of selection) {
		if (seen.has(key) || options[key] !== value) {
			return false;
		}
		seen.add(key);
	}
	return true;
}

export function selectProfile(
	recipe: CookbookRecipe,
	selection: URLSearchParams
): SglangProfile | undefined {
	let profile: SglangProfile | undefined;
	if (hasStrategies(recipe)) {
		profile = strategyProfile(recipe, selection);
	} else if ('variants' in recipe) {
		profile = variantProfile(recipe, selection);
	} else if (recipe.checkpoint === R1.checkpoint) {
		profile = r1Profile(selection);
	} else {
		profile = recipe;
	}
	return profile && supportsSelection(profile.options, selection) ? profile : undefined;
}

export function hasStrategies(recipe: CookbookRecipe): recipe is StrategyRecipe {
	return 'graphBatchFlag' in recipe || 'attentionDP' in recipe;
}

export function strategyProfile(
	recipe: StrategyRecipe,
	selection: URLSearchParams
): SglangProfile | undefined {
	if ('attentionDP' in recipe) {
		return attentionProfile(recipe, selection);
	}
	const { glm } = cookbook;
	const strategy = selection.get('strategy') ?? glm.options.strategy;
	if (!hasKey(glm.strategies, strategy)) {
		return;
	}
	const options: SglangProfile['options'] = { ...glm.options, strategy };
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
	recipe: Extract<StrategyRecipe, { attentionDP: unknown }>,
	selection: URLSearchParams
): SglangProfile | undefined {
	const strategy = selection.get('strategy') ?? recipe.options.strategy;
	if (!hasKey(recipe.strategies, strategy)) {
		return;
	}
	const { gpus, attentionDP, prefill } = recipe.strategies[strategy];
	const dp = attentionDP ? recipe.attentionDP : undefined;
	const flags = [...recipe.flags, `--tp ${gpus}`];
	if (dp) {
		flags.push(`--attn-dp-size ${gpus}`, ...dp.flags);
	}
	flags.push(...recipe.attentionFlags, prefill, ...recipe.suffix);
	return {
		checkpoint: recipe.checkpoint,
		gpus,
		rocm72: recipe.rocm72,
		options: { ...recipe.options, strategy },
		env: [...recipe.env, ...(dp?.env ?? []), ...recipe.envSuffix],
		flags,
	};
}

// The multi-node cookbook and AMD-specific Gatherv/MLA settings target ROCm 7.2.
function sglangImage({ image, rocm72 }: SglangProfile) {
	return image ?? (rocm72 ? images.sglangRocm72 : images.sglang);
}

export function sglangVersion(profile: SglangProfile) {
	if (profile.launchVersion) {
		return profile.launchVersion;
	}
	const image = sglangImage(profile);
	// These ROCm builds report development versions rather than their release tags.
	if (
		profile.checkpoint === cookbook.recipes['GLM/GLM-5.2'].checkpoint &&
		image.endsWith('@sha256:eaeb1b1eac08c01b5898936a4d0a71a5311e00c2c889b32b7ea50b1acc2ddd19')
	) {
		return '0.5.13.post1.dev20260616+g78b6a4fabf';
	}
	if (
		profile.checkpoint === cookbook.recipes['DeepSeek/DeepSeek-V4'].checkpoint &&
		image.endsWith('@sha256:baaec7192385b4cc4b4b3fb48a30295116585c1601e8d2ad1f2f0aabda293911')
	) {
		return '0.5.22.dev20261028+ge0df901d68';
	}
	return RELEASE_TAG.exec(image)?.groups?.version;
}

export function launchSglang(profile: SglangProfile, rank?: number, serving?: ServingCommand) {
	const { checkpoint, container, env = [], flags } = profile;
	const role = serving?.role;
	const port = role?.port ?? profile.port ?? ENGINES.sglang.port;
	const publishPort = rank === undefined && !role;
	const options = env.map((item) => `-e ${item}`);
	if (serving) {
		options.push(...serving.docker);
	}
	const docker = dockerPrefix(
		pinnedImage(sglangImage(profile)),
		publishPort ? port : null,
		options,
		'python3',
		container
	);
	const parts = [`${docker} -m sglang.launch_server`];
	if (rank !== undefined) {
		parts.push(
			`--node-rank ${rank}`,
			'--nnodes 2',
			`--dist-init-addr "\${HEAD_IP:?Set HEAD_IP}:20000"`
		);
	}
	parts.push(`--model-path ${checkpoint}`, `--revision ${pinnedRevision(checkpoint)}`, ...flags);
	const host = role?.host ?? (publishPort ? '0.0.0.0' : '127.0.0.1');
	parts.push(`--host ${host} --port ${port}`);
	return parts.join(LINE);
}
