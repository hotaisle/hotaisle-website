import { ArrowRight, Check } from 'lucide-react';
import { AppLink } from '@/components/AppLink.tsx';
import { InlineCopyTemplate } from '@/components/CopyCommand.tsx';
import type { DemoRecipe } from '@/lib/inference-recipes.ts';
import {
	agentPrompt,
	CLI_BREW_INSTALL,
	CLI_INSTALL_URL,
	DEMO_CHAT,
	DEMO_CHECK,
	DEMO_INSPECT,
	DEMO_VERIFICATION_SCOPE,
	MACHINE_SETUP,
	RECIPES,
	recipeCost,
	recipePath,
	recipeURL,
} from '@/lib/inference-recipes.ts';
import { inlineCode, plainText } from '@/lib/inline-code.ts';
import { MI300X_VM_PRICE } from '@/lib/pricing.ts';

const LINK =
	'text-hot-orange-contrast hover:text-foreground font-medium underline underline-offset-4';
const ACTION =
	'focus-visible:outline-hot-orange-contrast inline-flex min-h-12 items-center justify-center gap-2 px-5 py-3 font-semibold hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2';

function Copy({
	value,
	label,
	primary = false,
}: {
	value: string;
	label: string;
	primary?: boolean;
}) {
	return (
		<button
			aria-live="polite"
			className={`${ACTION} group data-[copy-status=success]:border-success data-[copy-status=success]:bg-success data-[copy-status=success]:text-success-foreground relative border data-[copy-status=success]:hover:opacity-100 ${primary ? 'border-current text-red-700 dark:text-red-400' : 'border-muted-foreground'}`}
			data-copy-command-button
			data-copy-command-text={value}
			data-copy-default-label={label}
			type="button"
		>
			<span className="group-data-copy-status:invisible">{label}</span>
			<span className="absolute inline-flex items-center gap-2">
				<Check
					aria-hidden="true"
					className="hidden size-5 group-data-[copy-status=success]:block"
				/>
				<span data-copy-feedback />
			</span>
		</button>
	);
}

function Snippet({ value, label }: { value: string; label: string }) {
	return (
		<div className="border-border bg-card my-4 flex flex-wrap items-center justify-between gap-3 border p-4">
			<code className="min-w-0 flex-[1_1_20rem] text-sm wrap-anywhere whitespace-pre-wrap">
				{value}
			</code>
			<Copy label={label} value={value} />
		</div>
	);
}

function RecipePicker({ recipe }: { recipe: DemoRecipe }) {
	return (
		<nav aria-label="Inference recipes" className="grid gap-3 md:grid-cols-3">
			{RECIPES.map((item) => (
				<AppLink
					aria-current={item.slug === recipe.slug ? 'page' : undefined}
					className="bg-card border-border hover:border-muted-foreground aria-[current=page]:border-hot-orange-contrast aria-[current=page]:bg-hot-orange/5 focus-visible:outline-hot-orange-contrast block border p-5 focus-visible:outline-2 focus-visible:outline-offset-2"
					href={recipePath(item)}
					key={item.slug}
				>
					<span className="flex items-center justify-between gap-2 text-xl font-semibold">
						{item.name}
						{item.slug === recipe.slug ? (
							<Check
								aria-hidden="true"
								className="text-hot-orange-contrast size-5 shrink-0"
							/>
						) : (
							<ArrowRight aria-hidden="true" className="size-5 shrink-0" />
						)}
					</span>
					<span className="text-muted-foreground mt-1 block">{item.task}</span>
					<span className="text-hot-orange-contrast mt-3 block font-mono text-xl font-semibold">
						{item.minutes} min · ~{recipeCost(item.minutes)}
					</span>
				</AppLink>
			))}
		</nav>
	);
}

function VerifyDemo() {
	return (
		<aside className="border-border bg-muted/40 border p-5 sm:p-7 lg:top-[calc(var(--recipe-header-height)+1rem)] lg:overflow-y-auto lg:peer-has-[details[open]]:sticky lg:peer-has-[details[open]]:max-h-[calc(100dvh-var(--recipe-header-height)-2rem)]">
			<h2 className="text-2xl font-semibold">What is sovereign inference?</h2>
			<p className="mt-4">
				A public API endpoint doesn’t tell you who can read your prompts or what the
				provider logs. On your private VM, you can log in and review which SSH keys are
				authorized. Before you enter sensitive data, you can inspect the model container’s
				network configuration.
			</p>
			<p className="mt-4">
				A configuration mistake could expose the model’s API or let the container send data
				out. Checking the running container over SSH can catch that before you enter your
				own prompt.
			</p>
			<p className="mt-4">
				The VM downloads the image and model weights, then stays online for SSH. The model
				runs in a separate container with only a loopback interface (lo). That means other
				machines can’t connect directly to vLLM, and the container has no network route to
				send your prompts or responses to an outside service.
			</p>
			<dl className="border-border mt-6 space-y-3 border-y py-5">
				<div className="flex flex-wrap justify-between gap-2">
					<dt>Access to VM</dt>
					<dd className="font-mono">SSH</dd>
				</div>
				<div className="flex flex-wrap justify-between gap-2">
					<dt>Network mode</dt>
					<dd className="font-mono">none</dd>
				</div>
				<div className="flex flex-wrap justify-between gap-2">
					<dt>Interface</dt>
					<dd className="font-mono">lo</dd>
				</div>
				<div className="flex flex-wrap justify-between gap-2">
					<dt>vLLM inside container</dt>
					<dd className="font-mono">127.0.0.1:8000</dd>
				</div>
			</dl>
			<p className="mt-5">
				If your SSH output doesn’t match these values, stop. The demo also checks the
				network mode, interfaces and model name before sending the sample prompt.
			</p>
			<details className="border-border mt-4 border-y">
				<summary className="min-h-12 cursor-pointer py-3 font-medium">
					Check from the VM yourself
				</summary>
				<p className="text-sm leading-6">
					Once vLLM is ready, run these commands over SSH. They use the VM’s own Linux
					tools to list interfaces and the listener on port 8000 in the model’s network
					namespace. Look for only <code>lo</code> and <code>127.0.0.1:8000</code>.
				</p>
				<Snippet label="Copy inspection commands" value={DEMO_INSPECT} />
			</details>
			<p className="text-muted-foreground mt-4 text-sm">{DEMO_VERIFICATION_SCOPE}</p>
			<AppLink
				className={`${LINK} mt-4 inline-flex min-h-12 items-center`}
				href="/blog/case-for-small-distributed-on-demand-ai-compute"
			>
				How we think about sovereign inference
			</AppLink>
		</aside>
	);
}

export default function InferenceRecipe({ recipe }: { recipe: DemoRecipe }) {
	const prompt = agentPrompt(recipe);
	return (
		<div className="mx-auto max-w-7xl px-5 pb-10 lg:px-8 lg:pb-16">
			<InlineCopyTemplate />
			<p className="text-muted-foreground mt-5 mb-8 max-w-5xl text-lg leading-8 text-pretty sm:text-xl">
				Run a model on your own MI300X virtual machine. Verify that its container has no
				external network access, then watch it answer your prompt.
			</p>
			<RecipePicker recipe={recipe} />
			<p className="text-muted-foreground mt-4 text-sm">
				Estimates use {MI300X_VM_PRICE} and include time spent downloading and starting the
				model. Setup speed varies.{' '}
				<strong className="text-foreground">
					The VM won’t expire automatically. Release it to end billing.
				</strong>
			</p>
			<div className="border-border mt-8 grid items-start gap-8 border-t pt-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-12">
				<section className="peer">
					<h2 className="text-3xl font-semibold text-balance sm:text-4xl">
						{recipe.task} with {recipe.name}
					</h2>
					<p className="mt-4">
						Paste the prompt into an agent with terminal access. It uses the Hot Aisle
						CLI’s built-in skill to check the price, ask for your approval, run the demo
						and verify the VM was released.
					</p>
					<p className="mt-4">
						With Homebrew, run <code data-inline-command>{CLI_BREW_INSTALL}</code>. For
						Linux packages or a binary download, see the{' '}
						<a className={LINK} href={CLI_INSTALL_URL} rel="noopener" target="_blank">
							Hot Aisle CLI installation guide
						</a>
						.
					</p>
					<p className="mt-4">
						Use a funded team and a registered SSH key. Keep credentials and sensitive
						prompts out of the assistant. For your own prompts, use the interactive SSH
						session directly.
					</p>
					<div className="mt-5 flow-root">
						<div className="float-start me-5">
							<Copy label="Copy AI setup prompt" primary value={plainText(prompt)} />
						</div>
						<details>
							<summary className="float-start min-h-12 cursor-pointer py-3 font-medium">
								Review the AI setup prompt
							</summary>
							<p className="clear-both pt-4 wrap-anywhere whitespace-pre-wrap">
								{inlineCode(prompt, (command, position) => (
									<code data-inline-command key={position}>
										{command}
									</code>
								))}
							</p>
						</details>
					</div>
					<h3 className="mt-6 text-lg font-semibold">What the model will receive</h3>
					<blockquote className="border-hot-orange-contrast mt-3 border-l-2 pl-5">
						{recipe.sample}
					</blockquote>
				</section>
				<VerifyDemo />
			</div>
			<section
				className="border-border mt-10 grid scroll-mt-2 items-start gap-6 border-t pt-10 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:gap-12"
				id="manual"
			>
				<div>
					<h2 className="text-3xl font-semibold sm:text-4xl">
						Run it from the Hot Aisle web console
					</h2>
					<p className="text-muted-foreground mt-4 font-mono text-sm wrap-anywhere">
						{recipe.model}
					</p>
					<p className="text-muted-foreground mt-2">1 × MI300X · BF16 · 8,192 tokens</p>
					<a
						className={`${ACTION} bg-foreground text-background mt-6`}
						href="https://console.hotaisle.app"
						rel="noopener"
						target="_blank"
					>
						Open Hot Aisle web console <ArrowRight aria-hidden="true" size={18} />
					</a>
				</div>
				<ol className="marker:text-hot-orange-contrast list-decimal space-y-7 pl-6 leading-7 marker:font-mono">
					<li className="pl-2">
						<h3 className="mb-2 text-xl font-semibold">Choose a new 1-GPU VM</h3>
						Select <strong>Custom cloud-init</strong>.{' '}
						<a
							className={LINK}
							href={`${recipePath(recipe)}.yaml`}
							rel="noopener"
							target="_blank"
						>
							Review the startup file
						</a>{' '}
						and paste its URL. {MACHINE_SETUP}
						<Snippet label="Copy URL" value={recipeURL(recipe)} />
						Confirm the price and minimum, launch the VM and set a {recipe.minutes}
						-minute timer now.
					</li>
					<li className="pl-2">
						<h3 className="mb-2 text-xl font-semibold">
							Connect and check the network
						</h3>
						Use the console’s SSH command. In that session run the check below. It waits
						for setup, shows the GPU and network, then sends the example to vLLM.
						<Snippet label="Copy check" value={DEMO_CHECK} />
						If setup takes longer, check the remaining time before retrying. Release the
						VM even if the demo fails.
					</li>
					<li className="pl-2">
						<h3 className="mb-2 text-xl font-semibold">Chat directly over SSH</h3>
						Start a fresh chat on the VM. Type directly in the terminal. Press Ctrl+C to
						exit.
						<Snippet label="Copy chat command" value={DEMO_CHAT} />
					</li>
					<li className="pl-2">
						<h3 className="mb-2 text-xl font-semibold">Release the demo VM</h3>
						Save any work you need. In the console, confirm the demo machine’s name, end
						the rental and check the receipt in history. Ending the rental deletes its
						data. Closing SSH or powering down the VM leaves billing active.
					</li>
				</ol>
			</section>
			<AppLink
				className={`${LINK} mt-10 inline-flex min-h-12 items-center gap-2`}
				href="/will-it-fit"
			>
				Estimate memory and cost for a different model{' '}
				<ArrowRight aria-hidden="true" size={17} />
			</AppLink>
		</div>
	);
}
