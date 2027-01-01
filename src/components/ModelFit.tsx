import '@/styles/benchmark-table.css';
import '@/styles/model-fit.css';
import {
	ArrowLeft,
	ArrowRight,
	ArrowUpRight,
	ChevronDown,
	CircleQuestionMark,
	Search,
	X,
} from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { Fragment } from 'react';
import { AppLink } from '@/components/AppLink.tsx';
import { InlineCopyTemplate } from '@/components/CopyCommand.tsx';
import { FitBadges } from '@/components/FitBadges.tsx';
import { RecipeHistory, RecipeTabs } from '@/components/RecipeHistory.tsx';
import type { ModelPage } from '@/lib/fit-catalog.ts';
import { fitSelectionId } from '@/lib/fit-catalog.ts';
import { supportsCloudInit } from '@/lib/fit-cloud-init.ts';
import type { ModelChoice } from '@/lib/fit-directory.ts';
import type { BenchmarkUpdates, ThroughputUpdate } from '@/lib/fit-history.ts';
import {
	BATCH_HEADER,
	BATCH_METHOD,
	benchmarkContext,
	benchmarkRates,
	ENERGY_HEADER,
	ENERGY_METHOD,
	POWER_HEADER,
} from '@/lib/fit-history.ts';
import { LAUNCH_BLOCKED, recipeBlocked } from '@/lib/fit-launch.ts';
import { FIT_MODELS, MODEL_LOOKUP_PATH, presetModel } from '@/lib/fit-models.ts';
import { presetTools, recipeTools, TOOL_LABELS } from '@/lib/fit-tools.ts';
import { demoPath, PRIVATE_INFERENCE } from '@/lib/inference-recipes.ts';
import { inlineCode } from '@/lib/inline-code.ts';
import type { MemoryEstimate } from '@/lib/model-fit.ts';
import {
	contextOptions,
	DEFAULT_CONTEXT,
	DEFAULT_FIT_SETTINGS,
	DEFAULT_SEQUENCES,
	ENGINES,
	estimateFit,
	formatGB,
	MAX_SEQUENCES,
} from '@/lib/model-fit.ts';
import { OPEN_UNCENSORED } from '@/lib/open-uncensored.ts';
import { PENANCE_BASE, PENANCE_LAUNCHER, PENANCE_MODEL } from '@/lib/penance.ts';
import {
	checkpointUrl,
	memoryExplanation,
	memorySummary,
	recipeAssumptions,
	recipeMemory,
	weightFiles,
} from '@/lib/recipe-memory.ts';
import { withRecipeMemory } from '@/lib/recipe-snapshots.ts';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import {
	benchmarkHost,
	benchmarkMethod,
	launchWarning,
	measuredMemory,
	nodeLabel,
	RECIPE_URL_LIMIT,
	recipeName,
	recipePrompt,
	recipeRuntime,
	recipeSummary,
	testedBuild,
	testStatus,
	WORLDFLOW_MODEL,
	WORLDFLOW_POSTER,
	WORLDFLOW_REPO,
} from '@/lib/serving-recipes.ts';
import { checkpointLabel } from '@/lib/step-gguf.ts';
import {
	configurationChoices,
	configurationId,
	configurationLabel,
	configurationUntested,
} from '@/scripts/fit-configurations.ts';
import { pinnedRevision } from '@/worker/recipe-commands.ts';
import { calculatorChoices, experimentalRecipes } from '../../scripts/recipe_history_site.ts';

const CONTROL_GRID = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] gap-x-6';
const FIELD =
	'border-muted-foreground bg-background focus-visible:outline-hot-orange-contrast min-h-12 w-full min-w-0 border px-3 text-base font-normal focus-visible:outline-2 focus-visible:outline-offset-2 dark:scheme-dark';
const BUTTON =
	'bg-foreground text-background focus-visible:outline-hot-orange-contrast inline-flex min-h-12 shrink-0 items-center justify-center gap-2 px-5 font-semibold hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60';
const LINK =
	'text-hot-orange-contrast hover:text-foreground inline-flex min-h-12 items-center gap-2 font-medium underline underline-offset-4';
const MI300X_MODELS_URL =
	'https://huggingface.co/models?other=mi300x&pipeline_tag=text-generation&library=safetensors';
const MINIMAX_LICENSES = [
	{ model: 'MiniMax-H3', href: 'https://platform.minimax.io/h3-license' },
	{ model: 'MiniMax-H3-Image', href: 'https://platform.minimax.io/console/license' },
];
const PENANCE_HUB = checkpointUrl(PENANCE_BASE);
const PENANCE_PIN = pinnedRevision(PENANCE_BASE);
const OPEN_LICENSES = OPEN_UNCENSORED.map(({ checkpoint, license, terms, adapterBase }) => {
	const owner = terms?.adapterUsesBaseLicense && adapterBase ? adapterBase : checkpoint;
	const revision = pinnedRevision(owner);
	const href = terms
		? `${checkpointUrl(owner)}/blob/${revision}/${terms.file}`
		: `${checkpointUrl(owner)}/tree/${revision}`;
	return { checkpoint, license, notice: terms?.notice, href };
});
const [DEFAULT_MODEL] = FIT_MODELS;
const SEARCH_CHOICES = JSON.stringify(calculatorChoices);
const DEFAULT_ESTIMATE = estimateFit(DEFAULT_MODEL, DEFAULT_FIT_SETTINGS);
const SETTINGS = {
	model: {
		label: 'Search models',
		help: 'Search by model, publisher or engine. Type “tested” for configurations we’ve run on Hot Aisle or “tool calling” for launches that let an agent use tools.',
	},
	configuration: {
		label: 'Configuration',
		help: 'Switch engines or recipes for the same checkpoint. Tested badges apply only to the listed build and settings. Live recipes load from the source when selected. Choose a memory estimate to try different settings.',
	},
	strategy: {
		label: 'Strategy',
		help: 'Low-Latency favors fast replies to one chat. High-Throughput favors total tokens per second for batch jobs. Balanced serves several chats at once. Standard uses the model’s default tensor-parallel recipe.',
	},
	repo: {
		label: 'Hugging Face ID or URL, or recipe URL',
		help: 'Paste a Hugging Face ID like Qwen/Qwen3-8B or a link to the model page. For a recipe, paste the link to the specific recipe, not the search results.',
	},
	engine: {
		label: 'Inference engine',
		help: `Both run the model and serve replies. vLLM manages memory in blocks to reduce waste. SGLang can reuse work when prompts start with the same instructions. Our estimate reserves ${formatGB(ENGINES.vllm.reserve)} per GPU for vLLM and ${formatGB(ENGINES.sglang.reserve)} for SGLang.`,
	},
	precision: {
		label: 'Weight precision',
		help: 'Weights are the numbers a model learns during training. FP8 uses roughly half as much memory for weights as BF16, so you may need fewer GPUs. BF16 keeps more detail, which can help preserve answer quality.',
	},
	context: {
		label: 'Context per request',
		help: 'Your prompt, chat history and reply share one token budget. With 8,192 tokens, a 6,000-token input leaves 2,192 for the reply. A longer context needs more GPU memory.',
	},
	sequences: {
		label: 'Concurrent requests',
		help: 'How many requests the model handles at once. Each needs memory for its own context. If you’re trying one chat at a time, start with 1.',
	},
	node: {
		label: 'Machine',
		help: 'This model runs across multiple machines. Select each machine to see its command. Run the head node command on the first machine and each worker command on its own machine.',
	},
};

const SEGMENTS = [
	[
		'weights',
		'Model weights',
		'bg-hot-orange-contrast',
		'Stores the model’s learned parameters.',
	],
	[
		'cache',
		'KV cache',
		'bg-accent-foreground',
		'Saves context for each active request so earlier tokens don’t need to be processed again.',
	],
	[
		'reserve',
		'Reserved',
		'bg-muted-foreground',
		'Set aside for the inference engine and memory spikes.',
	],
	[
		'remaining',
		'Headroom',
		'bg-muted border-border border',
		'Memory left after the model, cache and reserve.',
	],
] as const;

function SelectField({
	className = '',
	...props
}: Omit<ComponentProps<'select'>, 'multiple' | 'size'>) {
	return (
		<span className={`relative block ${className}`}>
			<select
				{...props}
				className={`${FIELD} block appearance-none pe-10 text-ellipsis disabled:cursor-not-allowed disabled:opacity-60 forced-colors:appearance-auto forced-colors:pe-3`}
			/>
			<ChevronDown
				aria-hidden="true"
				className="pointer-events-none absolute inset-e-3 top-1/2 -translate-y-1/2 forced-colors:hidden"
				size={16}
			/>
		</span>
	);
}

function SettingHeading({
	name,
	className = 'text-lg font-semibold',
	group = false,
}: {
	name: keyof typeof SETTINGS;
	className?: string;
	group?: boolean;
}) {
	const { label, help } = SETTINGS[name];
	const helpId = `fit-help-${name}`;
	const labelId = `fit-label-${name}`;
	return (
		<span className={`fit-setting-heading flex items-center gap-1 ${className}`}>
			{group ? (
				<span id={labelId}>{label}</span>
			) : (
				<label htmlFor={`fit-${name}`} id={labelId}>
					{label}
				</label>
			)}
			<button
				aria-describedby={helpId}
				aria-expanded="false"
				aria-label={`Help with ${label}`}
				className="text-muted-foreground hover:text-hot-orange-contrast aria-expanded:text-hot-orange-contrast focus-visible:outline-hot-orange-contrast inline-flex size-6 shrink-0 cursor-help items-center justify-center [interest-delay:var(--interest-delay)] focus-visible:outline-2 pointer-coarse:size-11"
				{...{ interestfor: helpId }}
				popoverTarget={helpId}
				popoverTargetAction="show"
				type="button"
			>
				<CircleQuestionMark aria-hidden="true" size={16} />
			</button>
			<span className="font-normal" id={helpId} popover="hint" role="tooltip">
				{help}
			</span>
		</span>
	);
}

type Choice = [value: string, text: string, id?: string, badges?: ModelChoice];
type ChoiceName = 'configuration' | 'engine' | 'precision' | 'strategy';

function ChoiceOption({
	name,
	option,
	checked,
}: {
	name: ChoiceName;
	option?: Choice;
	checked?: boolean;
}) {
	const [value, text, id = value, badges] = option ?? [];
	const inputId = id && `fit-${id}`;
	if (name === 'configuration') {
		return (
			<label
				className="border-border hover:bg-muted has-checked:border-hot-orange-contrast has-checked:bg-hot-orange/10 flex min-h-12 min-w-0 cursor-pointer items-center gap-3 border px-3 py-2"
				htmlFor={inputId}
			>
				<input
					className="accent-hot-orange-contrast size-4 shrink-0"
					defaultChecked={checked}
					id={inputId}
					name={name}
					type="radio"
					value={value}
				/>
				<span className="flex min-w-0 grow flex-wrap items-center gap-x-2 gap-y-1 font-medium wrap-anywhere [&>span]:basis-full">
					<span>{text}</span>
					{badges && configurationUntested(badges) && (
						<strong className="fit-untested">Untested</strong>
					)}
					{!!badges && <FitBadges {...badges} compact />}
				</span>
			</label>
		);
	}
	return (
		<label className="min-w-0 cursor-pointer" htmlFor={inputId}>
			<input
				className="peer sr-only"
				defaultChecked={checked}
				id={inputId}
				name={name}
				type="radio"
				value={value}
			/>
			<span className="border-muted-foreground peer-checked:border-hot-orange-contrast peer-checked:bg-hot-orange/10 peer-checked:text-hot-orange-contrast peer-focus-visible:outline-hot-orange-contrast flex h-full min-h-12 flex-wrap items-center justify-center gap-x-2 gap-y-1 border px-2 py-1 text-center font-medium wrap-anywhere peer-checked:font-bold peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">
				{text}
			</span>
		</label>
	);
}

function ChoiceGroup({
	name,
	options,
	selection = options[0]?.[0],
}: {
	name: ChoiceName;
	options: readonly Choice[];
	selection?: string;
}) {
	return (
		<fieldset
			aria-labelledby={`fit-label-${name}`}
			className="mt-4 min-w-0"
			hidden={!options.length}
			id={`fit-${name}`}
		>
			<legend>
				<SettingHeading group name={name} />
			</legend>
			<p className="text-muted-foreground mt-2" hidden id={`fit-${name}-fixed`} />
			<div
				className={
					name === 'configuration'
						? 'mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,22rem),1fr))] gap-2 text-sm'
						: `mt-2 grid gap-2 ${name === 'strategy' ? 'grid-cols-[repeat(auto-fit,minmax(min(100%,6.5rem),1fr))] text-sm' : 'grid-cols-2'}`
				}
				id={`fit-${name}-options`}
			>
				{options.map((option) => (
					<ChoiceOption
						checked={option[0] === selection}
						key={option[0]}
						name={name}
						option={option}
					/>
				))}
			</div>
			{name === 'configuration' && (
				<template id="fit-configuration-template">
					<ChoiceOption name={name} />
				</template>
			)}
		</fieldset>
	);
}

function PlaygroundSelect({ id, label }: { id: string; label: string }) {
	return (
		<label className="min-w-0 text-sm" htmlFor={`fit-${id}`}>
			{label}
			<SelectField className="mt-1" id={`fit-${id}`} />
		</label>
	);
}

function PlaygroundToggle({ id, label }: { id: string; label: string }) {
	return (
		<label className="flex min-h-11 cursor-pointer items-center gap-2" htmlFor={`fit-${id}`}>
			<input className="accent-hot-orange-contrast size-5" id={`fit-${id}`} type="checkbox" />
			{label}
		</label>
	);
}

function SglangPlayground() {
	return (
		<div className="@container" hidden id="fit-sglang-options">
			<ChoiceGroup
				name="strategy"
				options={[
					['low-latency', 'Low-Latency'],
					['balanced', 'Balanced'],
					['tp', 'Standard', 'standard'],
					['high-throughput', 'High-Throughput'],
				]}
			/>
			<details className="border-border mt-5 border-y" id="fit-playground">
				<summary className="cursor-pointer py-3 text-lg font-semibold">
					SGLang Playground
				</summary>
				<header className="grid gap-2 py-1">
					<h3 className="font-semibold" id="fit-base">
						MI300X
					</h3>
					<p className="text-sm" hidden id="fit-cookbook-note" />
					<p className="text-muted-foreground text-sm">
						Copy the page URL to share your settings.
						<span className="block" id="fit-strategy-note">
							Changing strategy clears Playground edits.
						</span>
					</p>
				</header>
				<div className="my-4" id="fit-flash-options">
					<PlaygroundSelect id="concurrency" label="Concurrent requests" />
					<p className="text-muted-foreground mt-2 text-sm">
						Batch limits are twice the request count. At 24 or more requests, the MI300X
						recipe uses HiCache to store more of the KV cache in host memory.
					</p>
				</div>
				<div className="my-4" id="fit-mamba-options">
					<PlaygroundSelect id="mamba" label="Mamba cache" />
				</div>
				<fieldset className="mt-4 min-w-0" id="fit-attention">
					<legend className="font-semibold">Attention</legend>
					<div className="mt-2 grid grid-cols-2 gap-3">
						<PlaygroundSelect id="tp" label="Tensor parallelism (TP)" />
						<PlaygroundSelect id="dp" label="DP attention" />
						<PlaygroundSelect id="cp" label="CP (DSA prefill)" />
					</div>
					<p className="text-muted-foreground mt-2 text-sm" id="fit-cp-note">
						Interleaved prefill splits the prompt across all TP ranks and turns off DP
						attention.
					</p>
				</fieldset>
				<fieldset className="border-border mt-4 min-w-0 border-t" id="fit-experts">
					<legend className="pe-3 font-semibold">Mixture of experts</legend>
					<div className="mt-2 grid grid-cols-2 gap-3">
						<PlaygroundSelect id="moe" label="MoE backend" />
						<PlaygroundSelect id="ep" label="Expert parallelism (EP)" />
					</div>
				</fieldset>
				<fieldset className="border-border my-4 min-w-0 border-t" id="fit-parsers">
					<legend className="pe-3 font-semibold">Parsers</legend>
					<div className="flex flex-wrap gap-x-5 text-sm">
						<PlaygroundToggle id="reasoning" label="Reasoning parser" />
						<PlaygroundToggle id="tool-call" label="Tool call parser" />
					</div>
				</fieldset>
				<div className="my-4" id="fit-speculation">
					<PlaygroundSelect id="speculative" label="Speculative decoding" />
					<p className="text-muted-foreground mt-2 text-sm">
						EAGLE uses the model’s prediction head to draft tokens ahead of
						verification.
					</p>
				</div>
				<fieldset className="border-border mt-4 min-w-0 border-t" id="fit-disaggregation">
					<legend className="pe-3 font-semibold">Prefill/decode disaggregation</legend>
					<div className="mt-2 grid grid-cols-2 gap-3">
						<PlaygroundSelect id="role" label="Mode" />
						<PlaygroundSelect id="transfer" label="Transfer backend" />
					</div>
				</fieldset>
				<fieldset className="border-border my-4 min-w-0 border-t" id="fit-hicache">
					<legend className="pe-3 font-semibold">HiCache</legend>
					<PlaygroundToggle id="cache-enabled" label="Enable hierarchical caching" />
					<div className="grid grid-cols-2 gap-3">
						<PlaygroundSelect id="storage" label="Storage" />
						<PlaygroundSelect id="write" label="Write policy" />
					</div>
				</fieldset>
			</details>
		</div>
	);
}

function initialSelection(guide?: ModelPage) {
	// Never embed a refused launch in the static HTML, including data-recipes.
	const recipes = guide?.recipes.flatMap(({ selection, recipe }) => {
		const reviewed = experimentalRecipes.get(fitSelectionId(selection));
		if (reviewed) {
			return [{ selection, recipe: reviewed.recipe }];
		}
		return recipeBlocked(recipe) ? [] : [{ selection, recipe: withRecipeMemory(recipe) }];
	});
	if (recipes && guide && !guide.estimate) {
		const [first] = guide.recipes;
		if (recipes[0]?.selection !== first.selection) {
			return {
				blocked: true,
				recipes,
				selection: first.selection,
				summary: recipeSummary(first.recipe),
			};
		}
		const { selection, recipe } = recipes[0];
		return {
			blocked: false,
			recipes,
			selection,
			recipe,
			memory: recipeMemory(recipe),
			summary: recipeSummary(recipe),
			tools: recipeTools(recipe),
		};
	}
	const model = guide ? presetModel(guide.checkpoint) : DEFAULT_MODEL;
	const fit = guide?.estimate ?? DEFAULT_ESTIMATE;
	return {
		blocked: false,
		recipes,
		memory: fit,
		selection: model?.id,
		model,
		fit,
		summary: fit,
		tools: model && presetTools(model.id, fit),
	};
}

function Configurations({ guide, selection }: { guide?: ModelPage; selection?: string }) {
	const choices = configurationChoices(calculatorChoices, guide?.checkpoint ?? DEFAULT_MODEL.id);
	const options: Choice[] = choices.map((choice) => [
		choice.value,
		configurationLabel(choice),
		configurationId(choice),
		choice,
	]);
	return <ChoiceGroup name="configuration" options={options} selection={selection} />;
}

function ModelChoices({
	guide,
	initial,
}: {
	guide?: ModelPage;
	initial: ReturnType<typeof initialSelection>;
}) {
	const { selection } = initial;
	return (
		<search aria-labelledby="fit-label-model">
			<div
				className="flex flex-wrap items-center justify-between gap-x-2"
				id="fit-model-label"
			>
				<SettingHeading name="model" />
				<label className="inline-flex min-h-12 cursor-pointer items-center gap-2 text-sm font-medium">
					<input
						className="accent-hot-orange-contrast size-4"
						id="fit-tested-first"
						type="checkbox"
					/>
					Tested first
				</label>
			</div>
			<div className="relative" id="fit-model-search">
				<Search
					aria-hidden="true"
					className="text-muted-foreground pointer-events-none absolute inset-s-3 top-1/2 -translate-y-1/2"
					size={18}
				/>
				<input
					aria-autocomplete="list"
					aria-controls="fit-model-options"
					aria-expanded="false"
					autoCapitalize="none"
					autoComplete="off"
					autoCorrect="off"
					className={`${FIELD} peer ps-10 pe-12 text-ellipsis`}
					data-choices={SEARCH_CHOICES}
					data-initial={selection}
					data-recipes={
						initial.recipes?.length ? JSON.stringify(initial.recipes) : undefined
					}
					defaultValue={
						calculatorChoices.find((choice) => choice.value === selection)?.label
					}
					id="fit-model"
					placeholder="Try “tested” or “tool calling”"
					role="combobox"
					spellCheck={false}
					type="text"
				/>
				<button
					aria-label="Clear search and selected model"
					className="text-muted-foreground hover:text-foreground focus-visible:outline-hot-orange-contrast absolute inset-e-0 top-0 grid size-12 place-items-center peer-placeholder-shown:hidden focus-visible:outline-2 focus-visible:-outline-offset-4"
					id="fit-model-clear"
					type="button"
				>
					<X aria-hidden="true" size={18} />
				</button>
				<div
					className="bg-card border-border absolute inset-x-0 top-full z-30 mt-1 max-h-[min(32rem,55dvh)] overflow-y-auto overscroll-contain border shadow-lg"
					hidden
					id="fit-model-popup"
				>
					<div aria-labelledby="fit-label-model" id="fit-model-options" role="listbox" />
					<p className="p-3 text-sm">
						No matches. Try another name or paste a model URL.
					</p>
				</div>
				<span aria-live="polite" className="sr-only" id="fit-model-status" />
			</div>
			<details className="mt-1" id="fit-import">
				<summary className="text-muted-foreground hover:text-foreground min-h-11 cursor-pointer py-3 text-sm font-medium">
					Use a model ID or recipe URL
				</summary>
				<form
					action={MODEL_LOOKUP_PATH}
					aria-labelledby="fit-label-repo"
					id="fit-lookup"
					method="post"
				>
					<SettingHeading className="font-semibold" name="repo" />
					<div className="mt-2 flex flex-wrap gap-2">
						<input
							aria-invalid="false"
							autoCapitalize="none"
							autoComplete="off"
							autoCorrect="off"
							className={`${FIELD} user-invalid:border-destructive flex-[1_1_12rem]`}
							id="fit-repo"
							maxLength={RECIPE_URL_LIMIT}
							name="repository"
							placeholder="Qwen/Qwen3-4B"
							required
							spellCheck={false}
							type="text"
						/>
						<button className={BUTTON} type="submit">
							Load
						</button>
					</div>
				</form>
			</details>
			<Configurations guide={guide} selection={selection} />
			<p
				className="text-hot-orange-contrast mt-2 text-sm empty:mt-0"
				id="fit-lookup-status"
				role="status"
			>
				{initial.blocked ? LAUNCH_BLOCKED : null}
			</p>
		</search>
	);
}

function ModelOptions({ initial }: { initial: ReturnType<typeof initialSelection> }) {
	const { model, recipe } = initial;
	const layout = recipe?.memory?.layout ?? model ?? DEFAULT_MODEL;
	return (
		<div id="fit-options">
			<SglangPlayground />
			<div className={CONTROL_GRID} hidden={!!recipe} id="fit-settings">
				<ChoiceGroup
					name="engine"
					options={[
						['vllm', 'vLLM'],
						['sglang', 'SGLang'],
					]}
				/>
				<ChoiceGroup
					name="precision"
					options={[
						['bf16', 'BF16 · 16 bit'],
						['fp8', 'FP8 · 8 bit'],
					]}
				/>
			</div>
			<div className={CONTROL_GRID} hidden={!initial.memory} id="fit-workload">
				<div className="mt-4 min-w-0">
					<SettingHeading name="context" />
					<SelectField
						className="mt-2"
						defaultValue={Math.min(DEFAULT_CONTEXT, layout.maxContext)}
						id="fit-context"
						name="context"
					>
						{contextOptions(layout).map((size) => (
							<option key={size} value={size}>
								{size.toLocaleString('en-US')} tokens
							</option>
						))}
					</SelectField>
				</div>
				<div className="mt-4 min-w-0">
					<div className="flex items-center justify-between gap-3">
						<SettingHeading name="sequences" />
						<span className="text-hot-orange-contrast font-mono text-xl" id="fit-count">
							{DEFAULT_SEQUENCES}
						</span>
					</div>
					<input
						className="accent-hot-orange-contrast focus-visible:outline-hot-orange-contrast mt-2 block h-12 w-full cursor-pointer focus-visible:outline-2 dark:scheme-dark"
						defaultValue={DEFAULT_SEQUENCES}
						id="fit-sequences"
						max={MAX_SEQUENCES}
						min={1}
						name="sequences"
						type="range"
					/>
					<div
						aria-hidden="true"
						className="text-muted-foreground flex justify-between font-mono text-sm"
					>
						<span>1</span>
						<span>{MAX_SEQUENCES}</span>
					</div>
				</div>
			</div>
			{MINIMAX_LICENSES.map(({ model: name, href }) => {
				const checkpoint = `MiniMaxAI/${name}`;
				return (
					<p
						className="border-hot-orange-contrast mt-6 border-l-2 ps-3"
						data-fit-license={checkpoint.toLowerCase()}
						hidden={checkpoint !== (recipe?.checkpoint ?? model?.id)}
						key={checkpoint}
					>
						To run this model in the US, EU, UK or South Korea, fill out the{' '}
						<a
							className="text-hot-orange-contrast font-medium underline underline-offset-4"
							href={href}
							rel="noopener"
							target="_blank"
						>
							{name} license request form
							<span className="sr-only"> (opens in a new tab)</span>
						</a>{' '}
						and wait for approval before renting.
					</p>
				);
			})}
		</div>
	);
}

function RecipeNotices({ recipe }: { recipe?: ServingRecipe }) {
	const worldflow = recipe?.checkpoint === WORLDFLOW_MODEL;
	return (
		<div className="mb-4 text-sm" hidden={!recipe} id="fit-recipe-instructions">
			<figure className="mt-3" hidden={!worldflow} id="fit-sample">
				<video
					aria-labelledby="fit-sample-caption"
					className="h-auto w-full"
					controls
					height={448}
					{...{ loading: 'lazy' }}
					muted
					playsInline
					poster={worldflow ? WORLDFLOW_POSTER : undefined}
					preload="none"
					src="/assets/will-it-fit/worldflow.mp4?v=60e34ec92a62"
					width={768}
				/>
				<figcaption className="text-muted-foreground mt-2 text-sm" id="fit-sample-caption">
					An orange kayak glides across a mountain lake. Silent video, 768 × 448 at 24
					fps, seed 42.
				</figcaption>
			</figure>
			<p aria-live="polite" className="mt-3" hidden={!recipe?.note} id="fit-recipe-note">
				{!!recipe?.note &&
					inlineCode(recipe.note, (command, index) => (
						<code data-inline-command key={`${command}-${index}`}>
							{command}
						</code>
					))}
			</p>
			<p className="mt-3" hidden={!recipe?.trustRemoteCode} id="fit-trust">
				This recipe runs code from the model repository. Only proceed if you trust the
				publisher.
			</p>
			<details
				className="mt-3"
				hidden={!(recipe && presetModel(recipe.checkpoint)?.gated)}
				id="fit-recipe-gated"
			>
				<summary>Using a gated model?</summary>
				<p>
					Request access on Hugging Face before renting. On the machine, export a
					read-only <code>HF_TOKEN</code> scoped to this model. For Docker, add{' '}
					<code>-e HF_TOKEN</code> after <code>docker run</code>. Only share a token with
					code you trust.
				</p>
			</details>
		</div>
	);
}

function RecipeGuidance({ recipe }: { recipe?: ServingRecipe }) {
	return (
		<div className="space-y-3 text-sm">
			<p>
				Review the{' '}
				<a
					className="underline underline-offset-4"
					href={recipe?.source}
					id="fit-source"
					rel="noopener"
					target="_blank"
				>
					original recipe
					<span className="sr-only"> (opens in a new tab)</span>
				</a>{' '}
				and the model license.{' '}
				<a
					className="underline underline-offset-4"
					hidden={!recipe?.launcher}
					href={recipe?.launcher}
					id="fit-launcher"
					rel="noopener"
					target="_blank"
				>
					Review the experimental launcher
					<span className="sr-only"> (opens in a new tab)</span>
				</a>
			</p>
			<p className="wrap-anywhere" id="fit-runtime">
				{recipe ? recipeRuntime(recipe) : null}
			</p>
			<p hidden={!recipe || recipe.commands.length < 2} id="fit-cluster">
				Use a private network. Set <code>HEAD_IP</code> to the head node’s private IP and{' '}
				<code>IFACE_NAME</code> to the local network interface on each node. Start the head
				first, then run each worker’s command on its own machine.
			</p>
		</div>
	);
}

function RecipeMemory({ recipe, fit }: { recipe?: ServingRecipe; fit?: MemoryEstimate }) {
	const measured = measuredMemory(recipe);
	const files = weightFiles(recipe);
	return (
		<section
			aria-labelledby="fit-memory-summary"
			className="border-border text-muted-foreground py-4 text-sm [summary[hidden]+&]:border-t"
			hidden={!recipe || (recipe.port === null && !recipe.memory)}
			id="fit-recipe-memory"
		>
			<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<p
					aria-live="polite"
					className="text-foreground text-base font-semibold"
					id="fit-memory-summary"
				>
					{recipe ? memorySummary(recipe, fit) : null}
				</p>
				<a
					className="text-hot-orange-contrast hover:text-foreground inline-flex min-h-6 items-center gap-1 font-medium underline underline-offset-4"
					hidden={!files}
					href={files}
					id="fit-weight-files"
					rel="noopener"
					target="_blank"
				>
					View weight files
					<ArrowUpRight aria-hidden="true" className="shrink-0" size={16} />
					<span className="sr-only"> (opens in a new tab)</span>
				</a>
			</div>
			<p className="text-foreground mt-2" hidden={!measured} id="fit-measured-memory">
				{measured}
			</p>
			<p className="mt-2 leading-relaxed text-pretty" id="fit-memory-explanation">
				{recipe ? memoryExplanation(recipe) : null}
			</p>
		</section>
	);
}

function MemoryChart({ fit, recipe }: { fit?: MemoryEstimate; recipe?: ServingRecipe }) {
	const used = fit ? fit.weights + fit.cache + fit.reserve : 0;
	const scale = fit ? Math.max(used, fit.capacity) : 0;
	const layout = recipe?.memory?.layout;
	const segmentLabel = (key: string, label: string) => {
		if (key === 'cache' && (layout?.linear || layout?.hybrid)) {
			return 'Cache and state';
		}
		return key === 'remaining' && (fit?.remaining ?? 0) < 0 ? 'Short by' : label;
	};
	return (
		<div className="mt-6">
			<div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
				<span>Memory including reserve</span>
				<span className="font-mono" id="fit-total">
					{fit ? `${formatGB(used)} of ${fit.capacity} GB` : ''}
				</span>
			</div>
			<div className="fit-memory-bar bg-muted mt-3 flex h-8">
				{SEGMENTS.map(([key, label, color, description]) => (
					<Fragment key={key}>
						<button
							aria-expanded="false"
							aria-labelledby={`fit-label-${key} fit-value-${key}`}
							className={`${color} focus-visible:outline-foreground min-w-0 cursor-help [interest-delay:var(--interest-delay)] hover:brightness-110 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 motion-safe:transition-[width]`}
							hidden={!fit || fit[key] <= 0}
							id={`fit-bar-${key}`}
							{...{ interestfor: `fit-hint-${key}` }}
							popoverTarget={`fit-hint-${key}`}
							popoverTargetAction="show"
							style={fit ? { width: `${(fit[key] / scale) * 100}%` } : undefined}
							type="button"
						/>
						<div
							className="bg-foreground text-background w-68 max-w-[calc(100vw-2rem)] px-4 py-3 text-sm shadow-lg"
							id={`fit-hint-${key}`}
							popover="hint"
							role="tooltip"
						>
							<p className="font-semibold" id={`fit-hint-label-${key}`}>
								{segmentLabel(key, label)}
							</p>
							<p className="mt-1 font-mono" id={`fit-detail-${key}`} />
							<p className="mt-2 opacity-85">{description}</p>
						</div>
					</Fragment>
				))}
			</div>
			<dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-4 @2xl:grid-cols-4">
				{SEGMENTS.map(([key, label, color]) => (
					<div key={key}>
						<dt className="text-muted-foreground flex items-center gap-2 text-sm">
							<span aria-hidden="true" className={`${color} size-2.5 shrink-0`} />
							<span id={`fit-label-${key}`}>{segmentLabel(key, label)}</span>
						</dt>
						<dd className="mt-1 font-mono" id={`fit-value-${key}`}>
							{fit ? formatGB(Math.abs(fit[key])) : ''}
						</dd>
					</div>
				))}
			</dl>
		</div>
	);
}

function CopyBlock({
	children,
	id,
	label,
	text,
}: {
	children: ReactNode;
	id: string;
	label: string;
	text?: string;
}) {
	return (
		<div className="fit-command bg-background border-border mt-3 min-w-0 border px-3 pb-4">
			<div className="flex items-center justify-between gap-2">
				<p className="font-medium" id={`${id}-label`}>
					{label}
				</p>
				<button
					aria-describedby={`${id}-label`}
					aria-live="polite"
					className={`${LINK} data-[copy-status=success]:text-success data-[copy-status=success]:no-underline`}
					data-copy-command-button
					data-copy-command-text={text}
					data-copy-default-label="Copy"
					id={`${id}-copy`}
					type="button"
				>
					Copy
				</button>
			</div>
			{children}
		</div>
	);
}

function CommandBlock({ command, id, label }: { command: string; id: string; label: string }) {
	return (
		<CopyBlock id={id} label={label} text={command}>
			<pre className="font-mono text-sm wrap-anywhere whitespace-pre-wrap">
				<code id={id}>{command}</code>
			</pre>
			<div id={`${id}-hints`} />
		</CopyBlock>
	);
}

function RouterSetup({ command }: { command?: string }) {
	return (
		<div className="mt-3 space-y-3" hidden={!command} id="fit-router-setup">
			<p hidden id="fit-sglang-router">
				After both workers start, install SGLang Router with{' '}
				<code data-inline-command>uv pip install sgl-router==0.1.0</code> in your Python
				environment. Start it where you’ll run the local check.
			</p>
			<p id="fit-vllm-router">
				In a second SSH session, install vLLM Router with{' '}
				<code data-inline-command>uv pip install vllm-router</code> in your Python
				environment. Start it to route requests across the model replicas.
			</p>
			<CommandBlock command={command ?? ''} id="fit-router" label="Start vLLM Router" />
		</div>
	);
}

function ThroughputTable({
	rates,
	energy,
	workload,
}: {
	rates?: ThroughputUpdate['throughput'];
	energy?: ThroughputUpdate['energy'];
	workload?: string;
}) {
	return (
		<section aria-label="Measured performance" className="min-w-0">
			<h3 className="text-base font-semibold">Measured throughput</h3>
			<p className="text-muted-foreground mb-2 text-sm" id="fit-benchmark-context">
				{benchmarkContext(workload)}
			</p>
			<div className="mb-4" id="fit-benchmark-chart">
				<section aria-label="Exact performance values" className="benchmark-table">
					<table aria-describedby="fit-benchmark-method">
						<caption className="sr-only">
							Measured throughput by submitted batch size
						</caption>
						<thead>
							<tr>
								<th scope="col">{BATCH_HEADER}</th>
								<th scope="col">Total output tokens/s</th>
								<th hidden={!energy} id="fit-power-heading" scope="col">
									{POWER_HEADER}
								</th>
								<th hidden={!energy} id="fit-energy-heading" scope="col">
									{ENERGY_HEADER}
								</th>
							</tr>
						</thead>
						<tbody id="fit-benchmark-rates">
							{rates?.map(([count, rate]) => (
								<tr key={count}>
									<th scope="row">{count}</th>
									<td id={`fit-throughput-${count}`}>{rate}</td>
									{energy ? (
										<>
											<td>{energy[count]?.watts ?? '—'}</td>
											<td>{energy[count]?.joulesPerToken ?? '—'}</td>
										</>
									) : null}
								</tr>
							))}
						</tbody>
					</table>
				</section>
			</div>
		</section>
	);
}

function RecipeBenchmark({
	recipe,
	updates,
}: {
	recipe?: ServingRecipe;
	updates?: BenchmarkUpdates;
}) {
	const benchmark = recipe?.benchmark;
	return (
		<div
			className="border-border @container border-t pt-4"
			hidden={!benchmark}
			id="fit-benchmark"
		>
			<ThroughputTable
				energy={updates?.retest.energy}
				rates={benchmark && benchmarkRates(benchmark, updates)}
				workload={benchmark?.workload}
			/>
			<details className="open:pb-4" id="fit-throughput-method">
				<summary>How we measured throughput</summary>
				<dl
					className="text-muted-foreground [&_dt]:text-foreground grid gap-3 text-sm leading-relaxed text-pretty wrap-anywhere *:grid *:gap-x-4 *:gap-y-1 @sm:*:grid-cols-[5rem_1fr] [&_dt]:font-medium"
					id="fit-benchmark-method"
				>
					<div>
						<dt>Setup</dt>
						<dd>
							We ran the full model with{' '}
							<span id="fit-benchmark-build">
								{benchmark ? testedBuild(recipe) : null}
							</span>{' '}
							on{' '}
							<span id="fit-benchmark-host">
								{benchmark
									? benchmarkHost(benchmark, updates?.retest.bareMetal)
									: null}
							</span>
							.
						</dd>
					</div>
					<div>
						<dt>Workload</dt>
						<dd>
							<span id="fit-benchmark-details">
								{benchmark ? benchmarkMethod(benchmark) : null}
							</span>{' '}
							Input counts exclude any start token added by the tokenizer.
						</dd>
					</div>
					<div>
						<dt>Batching</dt>
						<dd>{BATCH_METHOD}</dd>
					</div>
					<div className="has-[dd:empty]:hidden">
						<dt>Energy</dt>
						<dd id="fit-energy-method">
							{updates?.retest.energy ? ENERGY_METHOD : null}
						</dd>
					</div>
				</dl>
			</details>
		</div>
	);
}

function RecipePrompt({ recipe }: { recipe?: ServingRecipe }) {
	const prompt = recipe && recipePrompt(recipe);
	return (
		<details className="open:pb-4" hidden={!recipe} id="fit-ai-prompt">
			<summary>AI prompt to start compute on Hot Aisle</summary>
			<CopyBlock id="fit-prompt" label="Paste into your AI assistant" text={prompt}>
				<p className="font-mono text-sm wrap-anywhere whitespace-pre-wrap" id="fit-prompt">
					{prompt}
				</p>
			</CopyBlock>
		</details>
	);
}

function RecipeCommands({
	initial,
	updates,
}: {
	initial: ReturnType<typeof initialSelection>;
	updates?: BenchmarkUpdates;
}) {
	const tested = updates?.testedLauncher;
	const { recipe, summary } = initial;
	const cluster = !!recipe && recipe.commands.length > 1;
	return (
		<details className="open:pb-4" hidden={!recipe} id="fit-recipe">
			<summary id="fit-recipe-heading">
				{recipe ? `View ${recipeName(recipe)} launch commands` : ''}
			</summary>
			<RecipeGuidance recipe={recipe} />
			<div className="mt-3" hidden={!tested} id="fit-tested-launch">
				<p className="text-sm">
					To reproduce the benchmark, use the{' '}
					<a
						className="underline underline-offset-4"
						href={tested?.path}
						id="fit-tested-script"
						rel="noopener"
						target="_blank"
					>
						tested launcher
						<span className="sr-only"> (opens in a new tab)</span>
					</a>
					. Set <code>HF_CACHE</code> to a disk with room for a fresh copy of the weights.
					Stopping the launcher removes that copy.
				</p>
				<CommandBlock
					command={tested?.command ?? ''}
					id="fit-tested-serve"
					label={tested ? `Start ${testedBuild(recipe)} · Tested` : ''}
				/>
			</div>
			<CommandBlock
				command={recipe?.commands[0] ?? ''}
				id="fit-serve"
				label={recipe ? `${cluster ? `${nodeLabel(0)} · ` : ''}${summary.startLabel}` : ''}
			/>
			{cluster ? (
				<noscript>
					{recipe.commands.slice(1).map((command, index) => (
						<div className="mt-3" key={command}>
							<p className="font-medium">{nodeLabel(index + 1)}</p>
							<pre className="font-mono text-sm wrap-anywhere whitespace-pre-wrap">
								<code>{command}</code>
							</pre>
						</div>
					))}
				</noscript>
			) : null}
			<RouterSetup command={recipe?.routerCommand} />
			<CommandBlock
				command={recipe?.checkCommand ?? ''}
				id="fit-verify"
				label={recipe ? summary.checkLabel : ''}
			/>
			<details className="mt-3" hidden id="fit-replay">
				<summary>Run the InferenceX benchmark</summary>
				<p className="text-sm" id="fit-replay-instructions" />
				<p className="mt-2 text-sm">
					Restart the server before each point. Results stay in a new directory on the
					host.
				</p>
				<label className="mt-3 block text-sm font-medium" htmlFor="fit-replay-point">
					Concurrent <span id="fit-replay-label">requests</span>
				</label>
				<SelectField className="mt-2" id="fit-replay-point" />
				<p className="text-muted-foreground mt-3 text-sm">
					<a
						className="underline underline-offset-4"
						href={recipe?.replay?.points[0].url}
						id="fit-replay-source"
					>
						SemiAnalysis reference
					</a>
					<span id="fit-replay-rate" />. Not a Hot Aisle measurement.
				</p>
				<CommandBlock
					command=""
					id="fit-client"
					label="Run separately over SSH after the server is ready"
				/>
			</details>
		</details>
	);
}

function CloudInit({ initial }: { initial: ReturnType<typeof initialSelection> }) {
	const { recipe, fit } = initial;
	const available = recipe
		? recipe.example && supportsCloudInit(recipe.gpus)
		: fit?.command && supportsCloudInit(fit.gpus);
	return (
		<details className="open:pb-4" hidden={!available} id="fit-cloud-init" inert>
			<summary>Set up with cloud-init</summary>
			<div className="text-muted-foreground space-y-2 text-sm">
				<p id="fit-cloud-use" />
				<p id="fit-cloud-start" />
			</div>
			<div hidden={recipe?.port === null || recipe?.manualOnly} id="fit-cloud-omp-option">
				<label
					className="flex min-h-12 w-fit cursor-pointer items-center gap-2 text-sm font-medium"
					htmlFor="fit-cloud-omp"
				>
					<input
						aria-describedby="fit-cloud-omp-help"
						className="size-4"
						id="fit-cloud-omp"
						type="checkbox"
					/>
					Install Oh My Pi (omp)
				</label>
				<p className="text-muted-foreground text-sm" id="fit-cloud-omp-help">
					Cloud-init installs the latest stable release at first boot. Once the server is
					ready, run <code>omp</code> over SSH to chat with this model on the VM.{' '}
					<span id="fit-cloud-tools" />
				</p>
			</div>
			<div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1">
				<button
					aria-live="polite"
					className={`${BUTTON} group data-[copy-status=success]:bg-success data-[copy-status=success]:text-success-foreground relative`}
					data-copy-command-button
					data-copy-default-label="Copy cloud-init URL"
					id="fit-cloud-copy"
					type="button"
				>
					<span className="group-data-copy-status:invisible">Copy cloud-init URL</span>
					<span className="absolute" data-copy-feedback />
				</button>
				<a
					className={LINK}
					href="#fit-cloud-init"
					id="fit-cloud-view"
					rel="noopener"
					target="_blank"
				>
					View YAML<span className="sr-only"> (opens in a new tab)</span>
				</a>
				<a className={LINK} download href="#fit-cloud-init" id="fit-cloud-download">
					Download YAML
				</a>
			</div>
		</details>
	);
}

function initialBenchmarks(initial: ReturnType<typeof initialSelection>) {
	if (initial.recipe) {
		return calculatorChoices.find(({ value }) => value === initial.selection)?.benchmarks;
	}
}

const directoryHref = (local: boolean) => (local ? '#models' : '/will-it-fit#models');

function FitIntroduction({
	directory,
	hidden,
	modelId,
}: {
	directory: boolean;
	hidden: boolean;
	modelId?: string;
}) {
	return (
		<div hidden={hidden} id="fit-intro">
			<p className="text-muted-foreground mt-4 text-lg">
				Choose a model to see GPU requirements and hourly cost, or{' '}
				<a
					className="text-hot-orange-contrast font-medium underline underline-offset-4"
					href={directoryHref(directory)}
				>
					browse all model guides
				</a>
				.
			</p>
			{directory ? (
				<p className="text-muted-foreground mt-2">
					Looking for a training benchmark?{' '}
					<a
						className="text-hot-orange-contrast font-medium underline underline-offset-4"
						href="/tinygrad"
					>
						Train modded-NanoGPT with tinygrad on 1–8 MI300X GPUs
					</a>
					.
				</p>
			) : null}
			<p className="text-muted-foreground mt-2">
				Try the “
				<AppLink
					className="text-hot-orange-contrast font-medium underline underline-offset-4"
					href={demoPath(modelId)}
					id="fit-demo"
				>
					{PRIVATE_INFERENCE.label}
				</AppLink>
				” demonstration.
			</p>
		</div>
	);
}

export function ModelFit({
	standalone = false,
	guide,
}: {
	standalone?: boolean;
	guide?: ModelPage;
}) {
	const Title = standalone ? 'h1' : 'h2';
	const initial = initialSelection(guide);
	const updates = initialBenchmarks(initial);
	const { fit, memory, model, summary, tools } = initial;
	const warning = launchWarning(initial.recipe);
	const checkpoint = guide?.checkpoint ?? DEFAULT_MODEL.id;
	const worldflow = checkpoint === WORLDFLOW_MODEL;
	const hasModelDirectory = standalone && !guide;
	return (
		<section className="scroll-mt-20" id="will-it-fit">
			<InlineCopyTemplate />
			<div className="mx-auto max-w-7xl px-5 py-12 lg:px-8 lg:py-16">
				{guide ? (
					<AppLink className={`${LINK} mb-3`} href="/will-it-fit">
						<ArrowLeft aria-hidden="true" size={18} /> Back to Will It Fit
					</AppLink>
				) : null}
				<Title className="text-4xl font-semibold text-balance wrap-anywhere sm:text-5xl lg:text-6xl">
					{guide ? (
						<>
							<span id="fit-heading">{guide.name}</span> on{' '}
							<span className="text-hot-orange-contrast">AMD MI300X</span>
						</>
					) : (
						<>
							Will it fit on an{' '}
							<span className="text-hot-orange-contrast">MI300X?</span>
						</>
					)}
				</Title>
				<p
					className="text-muted-foreground mt-4 text-lg"
					hidden={!worldflow}
					id="fit-video-intro"
				>
					<a
						className="text-hot-orange-contrast font-medium underline underline-offset-4"
						href={WORLDFLOW_REPO}
					>
						WorldFlow
					</a>{' '}
					turns an English prompt into a five-second video on one MI300X. Review the{' '}
					<a
						className="underline underline-offset-4"
						href={`https://huggingface.co/${WORLDFLOW_MODEL}/blob/main/LICENSE`}
					>
						LTX-2 license
					</a>{' '}
					and{' '}
					<a
						className="underline underline-offset-4"
						href="https://ai.google.dev/gemma/terms"
					>
						Gemma terms
					</a>{' '}
					before renting. Organizations with at least $10 million in annual revenue,
					including affiliates, need a paid license.
				</p>
				<FitIntroduction
					directory={hasModelDirectory}
					hidden={worldflow}
					modelId={model?.id}
				/>
				<noscript>
					{guide && memory ? (
						<p>
							Estimate for{' '}
							{Math.min(
								DEFAULT_CONTEXT,
								initial.recipe?.memory?.layout?.maxContext ?? DEFAULT_CONTEXT
							).toLocaleString('en-US')}{' '}
							tokens per request and {DEFAULT_SEQUENCES} concurrent requests.
						</p>
					) : null}
					Enable JavaScript to use the calculator, or{' '}
					<a className="underline" href={PRIVATE_INFERENCE.href}>
						run a model privately
					</a>
					.
				</noscript>
				<div
					className="scroll-mt-24"
					data-fit-calculator
					data-fit-placement={standalone ? 'standalone' : 'homepage'}
					id="serving-recipes"
					inert={!guide}
				>
					<div className="mt-6 scroll-mt-24" id="fit-workspace" tabIndex={-1}>
						<ModelChoices guide={guide} initial={initial} />
						<ModelOptions initial={initial} />
						<RecipeTabs />
						<div
							className="bg-card border-border @container relative mt-4 border p-5 sm:p-7"
							id="fit-output"
						>
							<div
								aria-hidden="true"
								className="absolute inset-5 overflow-hidden sm:inset-7"
								id="fit-loading"
							>
								<p
									className="text-muted-foreground font-mono text-sm wrap-anywhere"
									id="fit-loading-name"
								>
									Loading model…
								</p>
								<div className="bg-muted mt-3 h-8 w-3/5" />
								<div className="bg-muted mt-2 h-5 w-4/5" />
							</div>
							<p hidden id="fit-wait">
								Search for a model or choose one from the{' '}
								<a
									className="text-hot-orange-contrast font-medium underline underline-offset-4"
									href={directoryHref(hasModelDirectory)}
								>
									model guides
								</a>
								{hasModelDirectory ? ' below' : ''}. You can also paste a link from{' '}
								<a
									className="text-hot-orange-contrast font-medium underline underline-offset-4"
									href={MI300X_MODELS_URL}
									rel="noopener"
									target="_blank"
								>
									Hugging Face
									<span className="sr-only"> (opens in a new tab)</span>
								</a>
								, vLLM Recipes, or the SGLang Cookbook.
							</p>
							{OPEN_LICENSES.map(({ checkpoint: id, license, notice, href }) => (
								<p
									className="border-hot-orange-contrast mb-4 border-l-2 ps-3 text-sm"
									data-fit-license={id.toLowerCase()}
									hidden={id !== checkpoint}
									key={id}
								>
									<a className="underline underline-offset-4" href={href}>
										OpenUncensored · {license}
									</a>
									{notice ? `: ${notice}` : null}
								</p>
							))}
							<p
								className="border-hot-orange-contrast mb-4 border-l-2 ps-3 text-sm"
								data-fit-license={PENANCE_MODEL.toLowerCase()}
								hidden={checkpoint !== PENANCE_MODEL}
							>
								<a
									className="underline underline-offset-4"
									href={`${checkpointUrl(PENANCE_MODEL)}/tree/${pinnedRevision(PENANCE_MODEL)}`}
								>
									Penance adapter
								</a>{' '}
								(
								<a
									className="underline"
									href="https://www.apache.org/licenses/LICENSE-2.0"
								>
									Apache-2.0
								</a>
								) on{' '}
								<a
									className="underline underline-offset-4"
									href={`${PENANCE_HUB}/tree/${PENANCE_PIN}`}
								>
									Blackfrost DERISKED FP8
								</a>{' '}
								(
								<a
									className="underline"
									href={`${PENANCE_HUB}/blob/${PENANCE_PIN}/LICENSE`}
								>
									MIT
								</a>
								).{' '}
								<a className="underline underline-offset-4" href={PENANCE_LAUNCHER}>
									Review the launcher
								</a>
							</p>
							<div className="-mb-3" hidden={initial.blocked} id="fit-result">
								<a
									className="text-muted-foreground mb-3 block w-fit font-mono text-sm wrap-anywhere underline-offset-4 hover:underline"
									href={checkpointUrl(checkpoint)}
									id="fit-name"
								>
									{checkpointLabel(checkpoint)}
								</a>
								<div aria-atomic="true" aria-live="polite">
									<div className="flex flex-wrap items-baseline justify-between gap-3">
										<p
											className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-2xl font-semibold wrap-anywhere sm:text-3xl"
											id="fit-title"
										>
											<span id="fit-title-label">{summary.title.label}</span>
											<span className="whitespace-nowrap" id="fit-hardware">
												{summary.title.gpus !== null && (
													<>
														{' '}
														<strong>{summary.title.gpus}</strong> ×
														MI300X
													</>
												)}
											</span>
										</p>
										<p
											className="text-hot-orange-contrast font-mono text-2xl font-semibold"
											id="fit-rate"
										>
											{summary.rate}
										</p>
									</div>
									<p
										className="text-muted-foreground mt-2 text-sm"
										id="fit-terms"
									>
										{summary.terms}
									</p>
									<div className="flex flex-wrap items-center gap-x-2">
										<strong
											className="fit-tested mt-2"
											hidden={!initial.recipe?.testedVersion}
											id="fit-tested"
										>
											{testStatus(initial.recipe)}
										</strong>
										<time
											className="text-muted-foreground mt-2 text-sm whitespace-nowrap tabular-nums empty:hidden"
											dateTime={
												updates?.retest.at ?? initial.recipe?.testedAt
											}
											id="fit-tested-date"
										>
											{updates?.retest.at ?? initial.recipe?.testedAt}
										</time>
										<strong
											className="fit-tools mt-2"
											hidden={!tools}
											id="fit-tools"
										>
											{tools ? TOOL_LABELS[tools] : ''}
										</strong>
									</div>
									<p
										className="mt-2 text-sm wrap-anywhere"
										hidden={!warning}
										id="fit-launch-change"
									>
										{warning}
									</p>
								</div>
								<div className="mt-4" hidden id="fit-rent">
									<a
										aria-describedby="fit-title fit-rate fit-terms fit-rent-note"
										className={`${BUTTON} w-full py-3 sm:w-auto`}
										href="https://console.hotaisle.app"
										id="fit-rent-link"
										rel="noopener noreferrer"
										target="_blank"
									>
										Rent this configuration
										<ArrowUpRight aria-hidden="true" size={18} />
									</a>
									<p
										className="text-muted-foreground mt-2 text-sm"
										id="fit-rent-note"
									>
										Check availability and confirm in the Console. Opens in a
										new tab.
									</p>
								</div>
								<RecipeNotices recipe={initial.recipe} />
								<div className="mt-4 space-y-3 pb-3" hidden id="fit-weights-only">
									<p>
										That’s the size of the weight files on Hugging Face. If you
										keep all the weights on the GPUs at their published
										precision, you’ll need about that much memory just to load
										them. Some engines can keep part of the model in system RAM
										instead.
									</p>
									<p>
										We can’t yet estimate the extra memory this model needs to
										process your requests, so we can’t recommend a GPU count or
										quote an hourly price.
									</p>
									<p>
										We haven’t verified a way to run this model on MI300X, so
										we’re not showing launch commands.
									</p>
								</div>
								<details
									className="mt-5"
									id="fit-sizing"
									open={!initial.recipe?.memory?.layout}
								>
									<summary
										hidden={!initial.recipe?.memory?.layout}
										id="fit-sizing-toggle"
									>
										Estimate memory for your workload
									</summary>
									<RecipeMemory fit={memory} recipe={initial.recipe} />
									<div hidden={!memory} id="fit-memory">
										<p
											className="text-muted-foreground mt-3 text-sm"
											hidden
											id="fit-estimate-only"
										>
											We haven’t tested this checkpoint on MI300X. Check the{' '}
											<a
												className="underline underline-offset-4"
												href={`https://huggingface.co/${checkpoint}`}
												id="fit-model-card"
												rel="noopener"
												target="_blank"
											>
												Hugging Face model card
												<span className="sr-only">
													{' '}
													(opens in a new tab)
												</span>
											</a>{' '}
											for setup instructions.
										</p>
										<MemoryChart fit={memory} recipe={initial.recipe} />
										<details className="mt-4 open:pb-4" id="fit-memory-method">
											<summary>How we estimate memory</summary>
											<p className="text-muted-foreground text-sm">
												<span id="fit-estimate-note">
													{initial.recipe
														? recipeAssumptions(initial.recipe)
														: fit?.estimateNote}
												</span>{' '}
												<span
													hidden={!!initial.recipe}
													id="fit-model-notes"
												>
													<span id="fit-weight-note">
														FP8 keeps embeddings and the output head in
														BF16.
													</span>{' '}
													<span id="fit-cache-note">
														The KV cache stores keys and values in BF16.
														Models with sliding windows may use less
														memory.
													</span>
												</span>
											</p>
										</details>
									</div>
								</details>
								<RecipeBenchmark recipe={initial.recipe} updates={updates} />
								<div hidden id="fit-validation" />
								<div hidden={!fit} id="fit-estimate">
									<div hidden={!fit?.command} id="fit-launch">
										<details className="open:pb-4" id="fit-launch-commands">
											<summary id="fit-launch-summary">
												View {fit?.engineName} launch commands
											</summary>
											<p
												className="text-muted-foreground text-sm"
												id="fit-instructions"
											>
												{fit?.instructions}
											</p>
											<p
												className="mt-2 text-sm"
												hidden={!model?.gated}
												id="fit-gated"
											>
												Request access on Hugging Face, then run{' '}
												<code data-inline-command>hf auth login</code> on
												the machine.
											</p>
											<p
												className="mt-2 text-sm empty:mt-0"
												id="fit-launch-note"
											/>
											<CommandBlock
												command={fit?.command ?? ''}
												id="fit-command"
												label={fit ? `Start ${fit.engineName}` : ''}
											/>
											<CommandBlock
												command={fit?.checkCommand ?? ''}
												id="fit-check"
												label="Check from another SSH session"
											/>
										</details>
									</div>
									<AppLink
										className={LINK}
										hidden={!fit || fit.remaining >= 0}
										href="/contact"
										id="fit-contact"
									>
										Ask about larger deployments
									</AppLink>
								</div>
								<div
									className="border-border border-t py-4"
									hidden
									id="fit-node-picker"
								>
									<SettingHeading className="font-medium" name="node" />
									<SelectField className="mt-2" id="fit-node" />
								</div>
								<RecipePrompt recipe={initial.recipe} />
								<RecipeCommands initial={initial} updates={updates} />
								<CloudInit initial={initial} />
								<div
									className="border-border border-t pt-4 pb-3"
									hidden={!initial.recipe}
									id="fit-rental"
								>
									<a
										className={`${BUTTON} max-w-full py-3 text-center`}
										href="https://console.hotaisle.app"
										id="fit-console"
										rel="noopener"
										target="_blank"
									>
										Open Hot Aisle console
										<ArrowUpRight
											aria-hidden="true"
											className="shrink-0"
											size={18}
										/>
										<span className="sr-only"> (opens in a new tab)</span>
									</a>
								</div>
								<div
									className="border-border border-t"
									hidden={!fit?.command}
									id="fit-actions"
								>
									<AppLink
										className={LINK}
										href="/quick-start"
										id="fit-quick-start"
									>
										Open Quick Start to provision compute{' '}
										<ArrowRight aria-hidden="true" size={17} />
									</AppLink>
								</div>
							</div>
						</div>
						<RecipeHistory />
					</div>
				</div>
			</div>
		</section>
	);
}
