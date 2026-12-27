import '@/styles/model-fit.css';
import { ArrowLeft, ArrowRight, ChevronDown, CircleQuestionMark, Search } from 'lucide-react';
import type { ComponentProps } from 'react';
import { Fragment } from 'react';
import { AppLink } from '@/components/AppLink.tsx';
import { InlineCopyTemplate } from '@/components/CopyCommand.tsx';
import type { ModelPage } from '@/lib/fit-catalog.ts';
import { MODEL_CHOICES } from '@/lib/fit-directory.ts';
import { FIT_MODELS, MODEL_LOOKUP_PATH, presetModel } from '@/lib/fit-models.ts';
import { demoPath, PRIVATE_INFERENCE } from '@/lib/inference-recipes.ts';
import { inlineCode } from '@/lib/inline-code.ts';
import type { FitEstimate } from '@/lib/model-fit.ts';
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
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import {
	nodeLabel,
	RECIPE_URL_LIMIT,
	recipeName,
	recipeRuntime,
	recipeSummary,
	WORLDFLOW_MODEL,
	WORLDFLOW_POSTER,
	WORLDFLOW_REPO,
} from '@/lib/serving-recipes.ts';

const FIELD =
	'border-muted-foreground bg-background focus-visible:outline-hot-orange-contrast min-h-12 w-full min-w-0 border px-3 text-base font-normal focus-visible:outline-2 focus-visible:outline-offset-2 dark:scheme-dark';
const BUTTON =
	'bg-foreground text-background focus-visible:outline-hot-orange-contrast inline-flex min-h-12 shrink-0 items-center justify-center gap-2 px-5 font-semibold hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60';
const ACTION_BUTTON = `${BUTTON} py-2 text-center`;
const LINK =
	'text-hot-orange-contrast hover:text-foreground inline-flex min-h-12 items-center gap-2 font-medium underline underline-offset-4';
const MI300X_MODELS_URL =
	'https://huggingface.co/models?other=mi300x&pipeline_tag=text-generation&library=safetensors';
const [DEFAULT_MODEL] = FIT_MODELS;
const SEARCH_CHOICES = JSON.stringify(MODEL_CHOICES);
const DEFAULT_ESTIMATE = estimateFit(DEFAULT_MODEL, DEFAULT_FIT_SETTINGS);
const SETTINGS = {
	model: {
		label: 'Search models',
		help: 'Search by model, publisher or engine. Type “tested” to find configurations we’ve run on Hot Aisle.',
	},
	configuration: {
		label: 'Configuration',
		help: 'A recipe gives you launch commands for a specific engine and GPU count. When a memory estimate is available, you can also try different settings to see what fits.',
	},
	repo: {
		label: 'Hugging Face model ID or URL, or recipe URL',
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
				className={`${FIELD} block appearance-none pe-10 text-ellipsis forced-colors:appearance-auto forced-colors:pe-3`}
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

type Choice = [value: string, text: string, id?: string, tested?: boolean];

function ChoiceGroup({
	name,
	options,
}: {
	name: 'configuration' | 'engine' | 'precision';
	options: readonly Choice[];
}) {
	return (
		<fieldset aria-labelledby={`fit-label-${name}`} className="mt-6 min-w-0" id={`fit-${name}`}>
			<legend>
				<SettingHeading group name={name} />
			</legend>
			<p className="text-muted-foreground mt-2" hidden id={`fit-${name}-fixed`} />
			<div className="mt-2 grid grid-cols-2 gap-2" id={`fit-${name}-options`}>
				{options.map(([value, text, id = value, tested]) => (
					<label className="cursor-pointer" htmlFor={`fit-${id}`} key={value}>
						<input
							className="peer sr-only"
							defaultChecked={value === options[0][0]}
							id={`fit-${id}`}
							name={name}
							type="radio"
							value={value}
						/>
						<span className="border-muted-foreground peer-checked:border-hot-orange-contrast peer-checked:bg-hot-orange/10 peer-checked:text-hot-orange-contrast peer-focus-visible:outline-hot-orange-contrast flex h-full min-h-12 flex-wrap items-center justify-center gap-x-2 gap-y-1 border px-2 py-1 text-center font-medium peer-checked:font-bold peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">
							{text}
							{!!tested && (
								<>
									{' '}
									<strong className="fit-tested">Tested</strong>
								</>
							)}
						</span>
					</label>
				))}
			</div>
		</fieldset>
	);
}

function initialSelection(guide?: ModelPage) {
	if (guide && !guide.estimate) {
		const { selection, recipe } = guide.recipes[0];
		return { selection, recipe, summary: recipeSummary(recipe) };
	}
	const model = guide ? presetModel(guide.checkpoint) : DEFAULT_MODEL;
	const fit = guide?.estimate ?? DEFAULT_ESTIMATE;
	return { selection: model?.id, model, fit, summary: fit };
}

function GuideConfigurations({ guide }: { guide: ModelPage }) {
	const options: Choice[] = [];
	if (guide.estimate) {
		options.push([guide.checkpoint, 'Memory estimate', 'estimate-option']);
	}
	for (const { selection, recipe } of guide.recipes) {
		const name = recipeName(recipe);
		options.push([
			selection,
			`${name} recipe`,
			`${name.replaceAll(' ', '-')}-option`,
			recipe.tested,
		]);
	}
	return options.length > 1 ? <ChoiceGroup name="configuration" options={options} /> : null;
}

function ModelChoices({
	guide,
	initial,
}: {
	guide?: ModelPage;
	initial: ReturnType<typeof initialSelection>;
}) {
	const { model, recipe, selection } = initial;
	return (
		<div className="flex min-w-0 flex-col">
			<div
				className="flex flex-wrap items-center justify-between gap-x-2"
				id="fit-model-label"
			>
				<SettingHeading name="model" />
				<button className={LINK} hidden={!!recipe} id="fit-paste" type="button">
					Paste a model or recipe URL
				</button>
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
					className={`${FIELD} ps-10 text-ellipsis`}
					data-choices={SEARCH_CHOICES}
					data-initial={selection}
					data-recipes={guide?.recipes.length ? JSON.stringify(guide.recipes) : undefined}
					defaultValue={MODEL_CHOICES.find((choice) => choice.value === selection)?.label}
					id="fit-model"
					placeholder="Model, publisher, engine or “tested”"
					role="combobox"
					spellCheck={false}
					type="text"
				/>
				<div
					className="bg-card border-border absolute inset-x-0 top-full z-30 mt-1 max-h-[min(22rem,40dvh)] overflow-y-auto overscroll-contain border shadow-lg"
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
			{!!guide && <GuideConfigurations guide={guide} />}
			<form
				action={MODEL_LOOKUP_PATH}
				aria-labelledby="fit-label-repo"
				className="mt-6"
				hidden={!recipe}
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
						defaultValue={recipe && selection}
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
				<p
					className="text-hot-orange-contrast mt-2 text-sm empty:mt-0"
					id="fit-lookup-status"
					role="status"
				/>
			</form>
			<RecipeInstructions recipe={recipe} />
			<div hidden={!!recipe} id="fit-settings">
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
				<SettingHeading className="mt-6 text-lg font-semibold" name="context" />
				<SelectField
					className="mt-2"
					defaultValue={DEFAULT_CONTEXT}
					id="fit-context"
					name="context"
				>
					{contextOptions(model ?? DEFAULT_MODEL).map((size) => (
						<option key={size} value={size}>
							{size.toLocaleString('en-US')} tokens
						</option>
					))}
				</SelectField>
				<div className="mt-6 flex items-center justify-between gap-3">
					<SettingHeading name="sequences" />
					<span className="text-hot-orange-contrast font-mono text-xl" id="fit-count">
						{DEFAULT_SEQUENCES}
					</span>
				</div>
				<input
					className="accent-hot-orange-contrast focus-visible:outline-hot-orange-contrast block h-12 w-full cursor-pointer focus-visible:outline-2 dark:scheme-dark"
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
	);
}

function RecipeInstructions({ recipe }: { recipe?: ServingRecipe }) {
	return (
		<div className="mt-6" hidden={!recipe} id="fit-recipe-instructions">
			<h3 className="text-xl font-semibold" id="fit-recipe-heading">
				{recipe ? `Run the ${recipeName(recipe)} recipe` : ''}
			</h3>
			<RecipeGuidance recipe={recipe} />
			<p className="mt-3" id="fit-billing">
				Confirm the price before renting. Release the machine to stop billing.
			</p>
			<a
				aria-describedby="fit-billing"
				className={`${BUTTON} mt-5 py-3`}
				href="https://console.hotaisle.app"
				id="fit-console"
				rel="noopener"
				target="_blank"
			>
				Open Hot Aisle web console <ArrowRight aria-hidden="true" size={18} />
			</a>
		</div>
	);
}

function RecipeGuidance({ recipe }: { recipe?: ServingRecipe }) {
	const worldflow = recipe?.checkpoint === WORLDFLOW_MODEL;
	return (
		<>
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
			<p className="mt-3">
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
				and the model license.
			</p>
			<p className="mt-3" hidden={!recipe?.trustRemoteCode} id="fit-trust">
				This recipe runs code from the model repository. Only proceed if you trust the
				publisher.
			</p>
			<p className="mt-3" id="fit-runtime">
				{recipe ? recipeRuntime(recipe) : null}
			</p>
			<details
				className="mt-3"
				hidden={!(recipe && presetModel(recipe.checkpoint)?.gated)}
				id="fit-recipe-gated"
			>
				<summary className="cursor-pointer">Using a gated model?</summary>
				<p className="mt-2">
					Request access on Hugging Face before renting. On the machine, export a
					read-only <code>HF_TOKEN</code> scoped to this model. For Docker, add{' '}
					<code>-e HF_TOKEN</code> after <code>docker run</code>. Only share a token with
					code you trust.
				</p>
			</details>
			<p className="mt-3" hidden={!recipe || recipe.commands.length < 2} id="fit-cluster">
				Use a private network. Set <code>HEAD_IP</code> to the head node’s private IP and{' '}
				<code>IFACE_NAME</code> to the local network interface on each node. Start the head
				first, then run each worker’s command on its own machine.
			</p>
		</>
	);
}

function MemoryChart({ fit }: { fit?: FitEstimate }) {
	const used = fit ? fit.weights + fit.cache + fit.reserve : 0;
	const scale = fit ? Math.max(used, fit.capacity) : 0;
	const segmentLabel = (key: string, label: string) =>
		key === 'remaining' && (fit?.remaining ?? 0) < 0 ? 'Short by' : label;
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
			<dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-4 xl:grid-cols-4">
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

function CommandBlock({ command, id, label }: { command: string; id: string; label: string }) {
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
					data-copy-command-text={command}
					data-copy-default-label="Copy"
					id={`${id}-copy`}
					type="button"
				>
					Copy
				</button>
			</div>
			<pre className="font-mono text-sm wrap-anywhere whitespace-pre-wrap">
				<code id={id}>{command}</code>
			</pre>
			<div id={`${id}-hints`} />
		</div>
	);
}

function RouterSetup({ command }: { command?: string }) {
	return (
		<div className="mt-3 space-y-3" hidden={!command} id="fit-router-setup">
			<p>
				In a second SSH session, install vLLM Router with{' '}
				<code data-inline-command>uv pip install vllm-router</code> in your Python
				environment. Start it to route requests across the model replicas.
			</p>
			<CommandBlock command={command ?? ''} id="fit-router" label="Start vLLM Router" />
		</div>
	);
}

function RecipeCommands({ initial }: { initial: ReturnType<typeof initialSelection> }) {
	const { recipe, summary } = initial;
	const cluster = !!recipe && recipe.commands.length > 1;
	return (
		<div className="pb-3" hidden={!recipe} id="fit-recipe">
			<div className="mt-4" hidden id="fit-node-picker">
				<SettingHeading className="font-medium" name="node" />
				<SelectField className="mt-2" id="fit-node" />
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
		</div>
	);
}

function CloudInit() {
	return (
		<details className="border-border border-t open:pb-3" hidden id="fit-cloud-init">
			<summary className="min-h-12 cursor-pointer py-3 font-medium">
				Set up with cloud-init
			</summary>
			<div className="text-muted-foreground space-y-2 text-sm">
				<p id="fit-cloud-use" />
				<p id="fit-cloud-start" />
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

export function ModelFit({
	standalone = false,
	guide,
}: {
	standalone?: boolean;
	guide?: ModelPage;
}) {
	const Title = standalone ? 'h1' : 'h2';
	const initial = initialSelection(guide);
	const { fit, model, summary } = initial;
	const checkpoint = guide?.checkpoint ?? DEFAULT_MODEL.id;
	const worldflow = checkpoint === WORLDFLOW_MODEL;
	const hasModelDirectory = standalone && !guide;
	const directoryHref = hasModelDirectory ? '#models' : '/will-it-fit#models';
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
				<div hidden={worldflow} id="fit-intro">
					<p className="text-muted-foreground mt-4 text-lg">
						Each AMD MI300X has 192 GB of memory. The GPU needs room for the model
						itself and for keeping track of your prompts and replies. That’s why
						summarizing a long report or handling several chats at once takes more
						memory than answering a quick question.
					</p>
					<p className="text-muted-foreground mt-4 text-lg">
						Search for a model or paste a Hugging Face link. We’ll show you the size of
						the model’s weights and, when we can estimate the rest of its memory needs,
						how many GPUs you’d need and what they’d cost per hour. Already have a vLLM
						or SGLang recipe? Paste its link or{' '}
						<a
							className="text-hot-orange-contrast font-medium underline underline-offset-4"
							href={directoryHref}
						>
							browse all model guides
						</a>
						.
					</p>
				</div>
				<noscript>
					{guide?.estimate ? (
						<p>
							Estimate for {DEFAULT_CONTEXT.toLocaleString('en-US')} tokens per
							request and {DEFAULT_SEQUENCES} concurrent requests.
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
					<div className="mt-8 grid items-start gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.25fr)] lg:gap-14">
						<ModelChoices guide={guide} initial={initial} />
						<div className="bg-card border-border min-w-0 border p-5 sm:p-7">
							<p hidden id="fit-wait">
								Load a{' '}
								<a
									className="text-hot-orange-contrast font-medium underline underline-offset-4"
									href={MI300X_MODELS_URL}
									rel="noopener"
									target="_blank"
								>
									Hugging Face model
									<span className="sr-only"> (opens in a new tab)</span>
								</a>{' '}
								to see its memory estimate. For launch commands, select a recipe
								above or paste a model page from vLLM Recipes or the SGLang
								Cookbook.
							</p>
							<div className="-mb-3" id="fit-result">
								<a
									className="text-muted-foreground mb-3 block w-fit font-mono text-sm wrap-anywhere underline-offset-4 hover:underline"
									href={`https://huggingface.co/${checkpoint}`}
									id="fit-name"
								>
									{checkpoint}
								</a>
								<div aria-atomic="true" aria-live="polite">
									<div className="flex flex-wrap items-baseline justify-between gap-3">
										<p
											className="text-2xl font-semibold sm:text-3xl"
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
									<p
										className="mt-2"
										hidden={!initial.recipe?.tested}
										id="fit-tested"
									>
										<strong className="fit-tested">Tested on Hot Aisle</strong>
									</p>
								</div>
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
										We haven’t verified that vLLM or SGLang can run this model
										on MI300X, so we’re not showing launch commands.
									</p>
								</div>
								<div hidden={!fit} id="fit-estimate">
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
											<span className="sr-only"> (opens in a new tab)</span>
										</a>{' '}
										for setup instructions.
									</p>
									<MemoryChart fit={fit} />
									<details className="mt-3 open:pb-4">
										<summary className="min-h-12 cursor-pointer py-3 font-medium">
											How we estimate memory
										</summary>
										<p className="text-muted-foreground text-sm">
											<span id="fit-estimate-note">{fit?.estimateNote}</span>{' '}
											<span id="fit-weight-note">
												FP8 keeps embeddings and the output head in BF16.
											</span>{' '}
											<span id="fit-cache-note">
												The KV cache stores keys and values in BF16. Models
												with sliding windows may use less memory.
											</span>
										</p>
									</details>
									<div hidden={!fit?.command} id="fit-launch">
										<details className="border-border border-t open:pb-4">
											<summary
												className="min-h-12 cursor-pointer py-3 font-medium"
												id="fit-launch-summary"
											>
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
								<CloudInit />
								<RecipeCommands initial={initial} />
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
					</div>
					<div className="mt-6 flex flex-col gap-3 md:flex-row">
						{hasModelDirectory ? null : (
							<AppLink className={ACTION_BUTTON} href={directoryHref}>
								Show all of the Will it Fit models
								<ArrowRight aria-hidden="true" className="shrink-0" size={18} />
							</AppLink>
						)}
						<AppLink
							className={`${ACTION_BUTTON} md:ml-auto`}
							hidden={worldflow}
							href={demoPath(model?.id)}
							id="fit-demo"
						>
							Run a demo with Hot Aisle
							<ArrowRight aria-hidden="true" className="shrink-0" size={18} />
						</AppLink>
					</div>
				</div>
			</div>
		</section>
	);
}
