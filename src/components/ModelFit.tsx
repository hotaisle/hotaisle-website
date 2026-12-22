import '@/styles/model-fit.css';
import { ArrowRight, Mail } from 'lucide-react';
import { Fragment } from 'react';
import { AppLink } from '@/components/AppLink.tsx';
import { InlineCopyTemplate } from '@/components/CopyCommand.tsx';
import sglang from '@/data/recipes/sglang.json';
import vllm from '@/data/recipes/vllm.json';
import { FIT_MODELS, MODEL_EMAIL_PATH, MODEL_LOOKUP_PATH } from '@/lib/fit-models.ts';
import { demoLink } from '@/lib/inference-recipes.ts';
import { INQUIRY_LIMITS } from '@/lib/inquiry.ts';
import {
	contextOptions,
	DEFAULT_CONTEXT,
	DEFAULT_FIT_SETTINGS,
	DEFAULT_SEQUENCES,
	estimateFit,
	formatGB,
	MAX_SEQUENCES,
} from '@/lib/model-fit.ts';
import {
	RECIPE_URL_LIMIT,
	SGLANG_BROWSE,
	SGLANG_ROOT,
	VLLM_BROWSE,
	VLLM_ORIGIN,
} from '@/lib/serving-recipes.ts';

const FIELD =
	'border-muted-foreground bg-background focus-visible:outline-hot-orange-contrast min-h-12 w-full min-w-0 border px-3 text-base font-normal focus-visible:outline-2 focus-visible:outline-offset-2 dark:scheme-dark';
const BUTTON =
	'bg-foreground text-background focus-visible:outline-hot-orange-contrast inline-flex min-h-12 shrink-0 items-center justify-center gap-2 px-5 font-semibold hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60';
const LINK_BASE =
	'text-hot-orange-contrast hover:text-foreground inline-flex min-h-12 items-center gap-2 font-medium underline-offset-4';
const LINK = `${LINK_BASE} underline`;
const MI300X_MODELS_URL =
	'https://huggingface.co/models?other=mi300x&pipeline_tag=text-generation&library=safetensors';
const [DEFAULT_MODEL] = FIT_MODELS;
const INITIAL_DEMO = demoLink(DEFAULT_MODEL.id);
const INITIAL = estimateFit(DEFAULT_MODEL, DEFAULT_FIT_SETTINGS);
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

function ChoiceGroup({
	name,
	label,
	options,
}: {
	name: string;
	label: string;
	options: readonly [string, string][];
}) {
	return (
		<fieldset className="mt-6 min-w-0" id={`fit-${name}`}>
			<legend className="text-lg font-semibold">{label}</legend>
			<p className="text-muted-foreground mt-2" hidden id={`fit-${name}-fixed`} />
			<div className="mt-2 grid grid-cols-2 gap-2" id={`fit-${name}-options`}>
				{options.map(([value, text]) => (
					<label className="cursor-pointer" htmlFor={`fit-${value}`} key={value}>
						<input
							className="peer sr-only"
							defaultChecked={value === options[0][0]}
							id={`fit-${value}`}
							name={name}
							type="radio"
							value={value}
						/>
						<span className="border-muted-foreground peer-checked:border-hot-orange-contrast peer-checked:bg-hot-orange/10 peer-checked:text-hot-orange-contrast peer-focus-visible:outline-hot-orange-contrast flex min-h-12 items-center justify-center border font-medium peer-checked:font-bold peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">
							{text}
						</span>
					</label>
				))}
			</div>
		</fieldset>
	);
}

function ModelChoices() {
	return (
		<div className="flex min-w-0 flex-col self-stretch">
			<div className="flex flex-wrap items-center justify-between gap-x-2">
				<label className="text-lg font-semibold" htmlFor="fit-model">
					Model
				</label>
				<button className={LINK} id="fit-paste" type="button">
					Paste a model or recipe URL
				</button>
			</div>
			<select className={FIELD} defaultValue={DEFAULT_MODEL.id} id="fit-model" name="model">
				{FIT_MODELS.map((model) => (
					<option key={model.id} value={model.id}>
						{model.id.split('/')[1]}
					</option>
				))}
				<optgroup label="vLLM recipes for MI300X">
					{Object.keys(vllm).map((id) => (
						<option key={id} value={`${VLLM_ORIGIN}/${id}?hardware=mi300x`}>
							{id.split('/')[1]}
						</option>
					))}
				</optgroup>
				<optgroup label="SGLang recipes for MI300X">
					{Object.entries(sglang.recipes).map(([path, { label }]) => (
						<option key={path} value={`${SGLANG_ROOT}${path}`}>
							{label}
						</option>
					))}
				</optgroup>
				<option value="">Other model or recipe…</option>
			</select>
			<div className="flex flex-wrap gap-x-3">
				<a className={LINK} href={VLLM_BROWSE} rel="noopener" target="_blank">
					vLLM Recipes
					<span className="sr-only"> (opens in a new tab)</span>
					<ArrowRight aria-hidden="true" size={17} />
				</a>
				<a className={LINK_BASE} href={SGLANG_BROWSE} rel="noopener" target="_blank">
					<span className="underline">SGLang Cookbook</span>
					<span className="text-muted-foreground font-normal">Search “mi300x”</span>
					<span className="sr-only"> (opens in a new tab)</span>
					<ArrowRight aria-hidden="true" className="shrink-0" size={17} />
				</a>
			</div>
			<form
				action={MODEL_LOOKUP_PATH}
				aria-labelledby="fit-lookup-label"
				className="mt-2"
				hidden
				id="fit-lookup"
				method="post"
			>
				<label className="font-semibold" htmlFor="fit-repo" id="fit-lookup-label">
					Hugging Face model ID or URL, vLLM or SGLang recipe URL
				</label>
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
				<p
					className="text-hot-orange-contrast mt-2 text-sm empty:mt-0"
					id="fit-lookup-status"
					role="status"
				/>
			</form>
			<RecipeInstructions />
			<div id="fit-settings">
				<ChoiceGroup
					label="Inference engine"
					name="engine"
					options={[
						['vllm', 'vLLM'],
						['sglang', 'SGLang'],
					]}
				/>
				<ChoiceGroup
					label="Weight precision"
					name="precision"
					options={[
						['bf16', 'BF16 · 16 bit'],
						['fp8', 'FP8 · 8 bit'],
					]}
				/>
				<label className="mt-6 block text-lg font-semibold" htmlFor="fit-context">
					Context per request
				</label>
				<select
					className={`${FIELD} mt-2`}
					defaultValue={DEFAULT_CONTEXT}
					id="fit-context"
					name="context"
				>
					{contextOptions(DEFAULT_MODEL).map((size) => (
						<option key={size} value={size}>
							{size.toLocaleString('en-US')} tokens
						</option>
					))}
				</select>
				<div className="mt-6 flex items-baseline justify-between gap-3">
					<label className="text-lg font-semibold" htmlFor="fit-sequences">
						Concurrent requests
					</label>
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
					className="text-muted-foreground mb-8 flex justify-between font-mono text-sm"
				>
					<span>1</span>
					<span>{MAX_SEQUENCES}</span>
				</div>
			</div>
			<AppLink className={`${BUTTON} mt-auto py-2`} href={INITIAL_DEMO.path} id="fit-demo">
				<span className="text-center text-balance" id="fit-demo-name">
					{INITIAL_DEMO.label}
				</span>
				<ArrowRight aria-hidden="true" className="shrink-0" size={18} />
			</AppLink>
		</div>
	);
}

function RecipeInstructions() {
	return (
		<div className="mt-6" hidden id="fit-recipe-instructions">
			<h3 className="text-xl font-semibold" id="fit-recipe-heading">
				Run the recipe
			</h3>
			<p aria-live="polite" className="mt-3" hidden id="fit-recipe-note" />
			<p className="mt-3">
				Review the{' '}
				<a
					className="underline underline-offset-4"
					href={VLLM_BROWSE}
					id="fit-source"
					rel="noopener"
					target="_blank"
				>
					original recipe
					<span className="sr-only"> (opens in a new tab)</span>
				</a>{' '}
				and the model license. This setup uses the network to download weights. It’s not an
				offline demo.
			</p>
			<p className="mt-3" hidden id="fit-trust">
				This recipe runs code from the model repository. Only proceed if you trust the
				publisher.
			</p>
			<p className="mt-3" id="fit-runtime" />
			<details className="mt-3">
				<summary className="cursor-pointer">Using a gated model?</summary>
				<p className="mt-2">
					Request access on Hugging Face before renting. On the machine, export a
					read-only <code>HF_TOKEN</code> scoped to this model. For Docker, add{' '}
					<code>-e HF_TOKEN</code> after <code>docker run</code>. Only share a token with
					code you trust.
				</p>
			</details>
			<p className="mt-3" hidden id="fit-cluster">
				Use a private network. Set <code>HEAD_IP</code> to the head node’s private IP and{' '}
				<code>IFACE_NAME</code> to the local network interface on each node. Start the head
				first, then run each worker’s command on its own machine.
			</p>
			<a
				className={`${BUTTON} mt-5 py-3`}
				href="https://console.hotaisle.app"
				rel="noopener"
				target="_blank"
			>
				Open Hot Aisle web console <ArrowRight aria-hidden="true" size={18} />
			</a>
			<p className="mt-3">
				Confirm the price before renting. Release the machine to stop billing.
			</p>
		</div>
	);
}

function MemoryChart() {
	return (
		<div className="mt-6">
			<div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
				<span>Memory including reserve</span>
				<span className="font-mono" id="fit-total">
					{formatGB(INITIAL.weights + INITIAL.cache + INITIAL.reserve)} of{' '}
					{INITIAL.capacity} GB
				</span>
			</div>
			<div className="fit-memory-bar bg-muted mt-3 flex h-8">
				{SEGMENTS.map(([key, label, color, description]) => (
					<Fragment key={key}>
						<button
							aria-expanded="false"
							aria-labelledby={`fit-label-${key} fit-value-${key}`}
							className={`${color} focus-visible:outline-foreground min-w-0 cursor-help [interest-delay:var(--interest-delay)] hover:brightness-110 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 motion-safe:transition-[width]`}
							id={`fit-bar-${key}`}
							{...{ interestfor: `fit-hint-${key}` }}
							popoverTarget={`fit-hint-${key}`}
							popoverTargetAction="show"
							style={{ width: `${(INITIAL[key] / INITIAL.capacity) * 100}%` }}
							type="button"
						/>
						<div
							className="bg-foreground text-background w-68 max-w-[calc(100vw-2rem)] px-4 py-3 text-sm shadow-lg"
							id={`fit-hint-${key}`}
							popover="hint"
							role="tooltip"
						>
							<p className="font-semibold" id={`fit-hint-label-${key}`}>
								{label}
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
							<span id={`fit-label-${key}`}>{label}</span>
						</dt>
						<dd className="mt-1 font-mono" id={`fit-value-${key}`}>
							{formatGB(INITIAL[key])}
						</dd>
					</div>
				))}
			</dl>
		</div>
	);
}

function CommandBlock({ command, id, label }: { command: string; id: string; label: string }) {
	return (
		<div className="bg-background border-border mt-3 min-w-0 border px-3 pb-4">
			<div className="flex items-center justify-between gap-2">
				<p className="font-medium" id={`${id}-label`}>
					{label}
				</p>
				<button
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
		</div>
	);
}

function RecipeCommands() {
	return (
		<div className="pb-3" hidden id="fit-recipe">
			<label className="mt-4 block font-medium" hidden id="fit-node-picker">
				Machine
				<select className={`${FIELD} mt-2`} id="fit-node" />
			</label>
			<CommandBlock command="" id="fit-serve" label="" />
			<div className="space-y-3" hidden id="fit-router-setup">
				<p>
					In a second SSH session, install vLLM Router with{' '}
					<code data-inline-command>uv pip install vllm-router</code> in your Python
					environment. Start it to route requests across the model replicas.
				</p>
				<CommandBlock command="" id="fit-router" label="Start vLLM Router" />
			</div>
			<CommandBlock command="" id="fit-verify" label="Check from another SSH session" />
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

function SendSetup() {
	return (
		<form
			action={MODEL_EMAIL_PATH}
			aria-labelledby="fit-email-label"
			className="border-border border-t pt-5"
			id="fit-email-form"
			method="post"
		>
			<label className="block text-lg font-semibold" htmlFor="fit-email" id="fit-email-label">
				Email me this setup and the {INITIAL.engineName} commands
			</label>
			<label hidden htmlFor="fit-fax">
				Leave blank
				<input autoComplete="off" id="fit-fax" name="fax" tabIndex={-1} type="text" />
			</label>
			<div className="mt-3 flex flex-wrap gap-2">
				<input
					aria-describedby="fit-email-help"
					aria-invalid="false"
					autoCapitalize="none"
					autoComplete="email"
					autoCorrect="off"
					className={`${FIELD} user-invalid:border-destructive flex-[1_1_13rem]`}
					id="fit-email"
					maxLength={INQUIRY_LIMITS.email}
					name="email"
					pattern=".+@.+[.].+"
					placeholder="you@example.com"
					required
					spellCheck={false}
					type="email"
				/>
				<button className={BUTTON} type="submit">
					<Mail aria-hidden="true" size={18} />
					Send setup
				</button>
			</div>
			<p
				className="data-success:text-success mt-2 text-sm empty:mt-0 data-success:font-medium"
				id="fit-email-status"
				role="status"
			/>
			<small className="text-muted-foreground mt-2 block text-sm">
				<span id="fit-email-help">One email. No account or subscription.</span>{' '}
				<AppLink
					className="whitespace-nowrap underline underline-offset-4"
					href="/policies/privacy-policy"
				>
					Privacy policy
				</AppLink>
			</small>
		</form>
	);
}

export function ModelFit({ standalone = false }: { standalone?: boolean }) {
	const Title = standalone ? 'h1' : 'h2';
	return (
		<section className="scroll-mt-20" id="will-it-fit">
			<InlineCopyTemplate />
			<div className="mx-auto max-w-7xl px-5 py-12 lg:px-8 lg:py-16">
				<Title className="text-4xl font-semibold text-balance sm:text-5xl lg:text-6xl">
					Will it fit on an <span className="text-hot-orange-contrast">MI300X?</span>
				</Title>
				<p className="text-muted-foreground mt-4 text-lg">
					Estimate memory and cost for a Hugging Face model, or run a vLLM or SGLang
					recipe on MI300X.
				</p>
				<noscript>
					Enable JavaScript to use the calculator, or{' '}
					<a className="underline" href="/recipes">
						try a private inference recipe
					</a>
					.
				</noscript>
				<div className="scroll-mt-24" data-fit-calculator id="serving-recipes" inert>
					<div className="mt-8 grid items-start gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.25fr)] lg:gap-14">
						<ModelChoices />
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
								<p
									className="text-muted-foreground mb-3 font-mono text-sm wrap-anywhere"
									id="fit-name"
								>
									{DEFAULT_MODEL.id}
								</p>
								<div aria-atomic="true" aria-live="polite">
									<div className="flex flex-wrap items-baseline justify-between gap-3">
										<p
											className="text-2xl font-semibold sm:text-3xl"
											id="fit-title"
										>
											<span id="fit-title-label">{INITIAL.title.label}</span>
											<span className="whitespace-nowrap" id="fit-hardware">
												{INITIAL.title.gpus !== null && (
													<>
														{' '}
														<strong>{INITIAL.title.gpus}</strong> ×
														MI300X
													</>
												)}
											</span>
										</p>
										<p
											className="text-hot-orange-contrast font-mono text-2xl font-semibold"
											id="fit-rate"
										>
											{INITIAL.rate}
										</p>
									</div>
									<p
										className="text-muted-foreground mt-2 text-sm"
										id="fit-terms"
									>
										{INITIAL.terms}
									</p>
								</div>
								<RecipeCommands />
								<div id="fit-estimate">
									<p
										className="text-muted-foreground mt-3 text-sm"
										hidden
										id="fit-estimate-only"
									>
										We haven’t tested this checkpoint on MI300X. Check the{' '}
										<a
											className="underline underline-offset-4"
											href={`https://huggingface.co/${DEFAULT_MODEL.id}`}
											id="fit-model-card"
											rel="noopener"
											target="_blank"
										>
											Hugging Face model card
											<span className="sr-only"> (opens in a new tab)</span>
										</a>{' '}
										for setup instructions.
									</p>
									<MemoryChart />
									<details className="mt-3 open:pb-4">
										<summary className="min-h-12 cursor-pointer py-3 font-medium">
											How we estimate memory
										</summary>
										<p className="text-muted-foreground text-sm">
											<span id="fit-estimate-note">
												{INITIAL.estimateNote}
											</span>{' '}
											<span id="fit-weight-note">
												FP8 keeps embeddings and the output head in BF16.
											</span>{' '}
											<span id="fit-cache-note">
												The KV cache stores keys and values in BF16. Models
												with sliding windows may use less memory.
											</span>
										</p>
									</details>
									<div id="fit-launch">
										<details className="border-border border-t open:pb-4">
											<summary
												className="min-h-12 cursor-pointer py-3 font-medium"
												id="fit-launch-summary"
											>
												View {INITIAL.engineName} launch commands
											</summary>
											<p
												className="text-muted-foreground text-sm"
												id="fit-instructions"
											>
												{INITIAL.instructions}
											</p>
											<p className="mt-2 text-sm" hidden id="fit-gated">
												Request access on Hugging Face, then run{' '}
												<code data-inline-command>hf auth login</code> on
												the machine.
											</p>
											<p
												className="mt-2 text-sm empty:mt-0"
												id="fit-launch-note"
											/>
											<CommandBlock
												command={INITIAL.command}
												id="fit-command"
												label={`Start ${INITIAL.engineName}`}
											/>
											<CommandBlock
												command={INITIAL.checkCommand}
												id="fit-check"
												label="Check from another SSH session"
											/>
										</details>
									</div>
									<AppLink
										className={LINK}
										hidden
										href="/contact"
										id="fit-contact"
									>
										Ask about larger deployments
									</AppLink>
								</div>
								<CloudInit />
								<div id="fit-actions">
									<SendSetup />
									<AppLink className={`${LINK} mt-2`} href="/quick-start">
										Open Quick Start to provision compute{' '}
										<ArrowRight aria-hidden="true" size={17} />
									</AppLink>
								</div>
							</div>
						</div>
					</div>
				</div>
			</div>
		</section>
	);
}
