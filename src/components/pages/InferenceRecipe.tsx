import { ArrowRight, Check, Clipboard } from 'lucide-react';
import { AppLink } from '@/components/AppLink.tsx';
import { InlineCopyTemplate } from '@/components/CopyCommand.tsx';
import type { DemoRecipe } from '@/lib/inference-recipes.ts';
import {
	agentPrompt,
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
	'focus-visible:outline-hot-orange-contrast inline-flex min-h-12 items-center justify-center gap-2 px-5 py-3 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2';
const PROMPT_PANEL = 'border-border bg-muted/40 border p-4 wrap-anywhere whitespace-pre-wrap';
const CHOICE_CARD =
	'bg-card border-border hover:border-muted-foreground focus-visible:outline-hot-orange-contrast border focus-visible:outline-2 focus-visible:outline-offset-2';
const RUN_METHODS = [
	{ id: 'assistant', label: 'AI assistant', description: 'Your assistant runs the commands.' },
	{ id: 'manual', label: 'Web console', description: 'You run the commands over SSH.' },
] as const;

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
			className={`${ACTION} group data-[copy-status=success]:border-success data-[copy-status=success]:bg-success data-[copy-status=success]:text-success-foreground relative border data-[copy-status=success]:hover:opacity-100 ${primary ? 'bg-hot-orange border-transparent text-white hover:brightness-90 active:brightness-75' : 'border-muted-foreground hover:opacity-85'}`}
			data-copy-command-button
			data-copy-command-text={value}
			data-copy-default-label={label}
			type="button"
		>
			<span className="inline-flex items-center gap-2 group-data-copy-status:invisible">
				{primary ? <Clipboard aria-hidden="true" size={18} /> : null}
				{label}
			</span>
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
		<nav aria-labelledby="pick-model" className="grid gap-3 md:grid-cols-3">
			{RECIPES.map((item) => (
				<AppLink
					aria-current={item.slug === recipe.slug ? 'page' : undefined}
					className={`${CHOICE_CARD} group aria-[current=page]:border-hot-orange-contrast aria-[current=page]:bg-hot-orange/5 block p-5`}
					href={recipePath(item)}
					key={item.slug}
				>
					<span className="flex items-center justify-between gap-2 text-xl font-semibold">
						{item.name}
						<Check
							aria-hidden="true"
							className="text-hot-orange-contrast hidden size-5 shrink-0 group-aria-[current=page]:block"
						/>
						<ArrowRight
							aria-hidden="true"
							className="size-5 shrink-0 group-aria-[current=page]:hidden"
						/>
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

function RunMethods() {
	return (
		<div
			aria-label="How to run the demo"
			className="mt-4 mb-6 grid grid-cols-2 gap-3"
			role="tablist"
		>
			{RUN_METHODS.map(({ id, label, description }) => (
				<button
					aria-controls={id}
					aria-describedby={`${id}-description`}
					aria-labelledby={`${id}-label`}
					aria-selected={id === 'assistant'}
					className={`${CHOICE_CARD} group aria-selected:border-hot-orange-contrast aria-selected:bg-hot-orange/5 flex flex-col gap-1 p-3 text-left sm:p-5`}
					id={`${id}-tab`}
					key={id}
					role="tab"
					tabIndex={id === 'assistant' ? 0 : -1}
					type="button"
				>
					<span className="flex w-full items-center justify-between gap-2 font-semibold sm:text-xl">
						<span id={`${id}-label`}>{label}</span>
						<Check
							aria-hidden="true"
							className="text-hot-orange-contrast hidden size-5 shrink-0 group-aria-selected:block"
						/>
						<ArrowRight
							aria-hidden="true"
							className="size-5 shrink-0 group-aria-selected:hidden"
						/>
					</span>
					<span
						className="text-muted-foreground text-sm sm:text-lg"
						id={`${id}-description`}
					>
						{description}
					</span>
				</button>
			))}
		</div>
	);
}

function SamplePrompt({ recipe }: { recipe: DemoRecipe }) {
	return (
		<div>
			<h3 className="text-lg font-semibold">
				Sample prompt for <span data-demo-field="name">{recipe.name}</span>
			</h3>
			<p className="mt-3">
				Once the network check passes, the demo sends this example to the model
				automatically. You don’t need to copy it.
			</p>
			<blockquote className={`${PROMPT_PANEL} mt-3`} data-demo-field="sample">
				{recipe.sample}
			</blockquote>
		</div>
	);
}

function VerifyDemo() {
	return (
		<details className="border-border mt-4 mb-8 border-y">
			<summary className="min-h-12 cursor-pointer py-3 font-medium">
				How to verify network isolation over SSH
			</summary>
			<div className="grid items-start gap-5 pt-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-12">
				<div>
					<p>
						Before sending the sample prompt, the demo checks the model name, network
						mode and interfaces. You can also inspect the running container yourself.
					</p>
					<p className="mt-4">
						Once vLLM is ready, run these commands over SSH. You should see only the
						loopback interface (<code>lo</code>) and vLLM listening on{' '}
						<code>127.0.0.1:8000</code>. If you see another interface or a different
						address, stop before entering a prompt.
					</p>
				</div>
				<dl className="border-border bg-muted/40 space-y-3 border p-5">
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
			</div>
			<Snippet label="Copy inspection commands" value={DEMO_INSPECT} />
			<p className="text-muted-foreground mb-5 text-sm">{DEMO_VERIFICATION_SCOPE}</p>
		</details>
	);
}

export default function InferenceRecipe({ recipe }: { recipe: DemoRecipe }) {
	const prompt = agentPrompt(recipe);
	return (
		<div className="mx-auto max-w-7xl px-5 pb-10 lg:px-8 lg:pb-16">
			<InlineCopyTemplate />
			<div className="mt-5 space-y-4 text-lg leading-8 sm:text-xl">
				<p>
					In this demo, you’ll ask <span data-demo-field="name">{recipe.name}</span> to{' '}
					<span data-demo-field="goal">{recipe.goal}</span>. We’ve written the prompt so
					you can jump right in.
				</p>
				<p>
					You’ll rent a virtual machine (VM) from Hot Aisle. Think of it as your own
					computer inside a larger server. Renting one works much like it does on AWS or
					Google Cloud.
				</p>
				<p>
					Here’s the fun part: your VM includes an AMD MI300X GPU with 192 GB of
					blazing-fast HBM3 VRAM. That’s enough to run a 70-billion-parameter model on one
					GPU and chat with it right from your laptop.
				</p>
				<p>
					The VM downloads the model and runs it in a container, a separate workspace
					inside the VM. The container can use the GPU, but it can’t connect to the
					internet or other machines.
				</p>
				<p>
					Why does that matter? If you asked the model to summarize a confidential
					contract, you’d want to know it couldn’t send a copy elsewhere. The demo checks
					that the container is offline before sending the sample prompt.
				</p>
				<p>
					The VM stays online, so you can connect securely over SSH to see the reply, run
					the check yourself and review which SSH keys have access.{' '}
					<AppLink
						className={LINK}
						href="/blog/case-for-small-distributed-on-demand-ai-compute"
					>
						Our approach to sovereign inference
					</AppLink>
				</p>
			</div>
			<VerifyDemo />
			<h2 className="mb-5 text-3xl font-semibold sm:text-4xl" id="pick-model">
				Step 1 – Pick your model demo
			</h2>
			<RecipePicker recipe={recipe} />
			<p className="text-muted-foreground mt-4 text-sm">
				Estimates use {MI300X_VM_PRICE} and include time spent downloading and starting the
				model. Setup speed varies.
			</p>
			<p className="mt-3 text-sm">
				The VM doesn’t expire automatically. Billing continues until it’s released.{' '}
				<strong>Check the Hot Aisle console after the demo to confirm it’s gone.</strong>
			</p>
			<section className="border-border mt-8 border-t pt-8" data-demo-methods>
				<h2 aria-live="polite" className="text-3xl font-semibold sm:text-4xl">
					Step 2 – <span data-demo-field="task">{recipe.task}</span> with{' '}
					<span data-demo-field="name">{recipe.name}</span>
				</h2>
				<p className="mt-4">
					Choose how to run the demo. Both options use the same sample prompt.
				</p>
				<RunMethods />
				<div
					aria-labelledby="assistant-tab"
					className="scroll-mt-24"
					id="assistant"
					role="tabpanel"
				>
					<div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-12">
						<div>
							<h3 className="mb-2 text-lg font-semibold">Run with an AI assistant</h3>
							<p>
								Next, copy the setup prompt and paste it into an AI assistant with
								terminal access.
							</p>
							<div className="my-5 flow-root" data-demo-prompt>
								<div className="float-start me-5">
									<Copy
										label="Copy AI setup prompt"
										primary
										value={plainText(prompt)}
									/>
								</div>
								<details>
									<summary className="text-muted-foreground hover:text-foreground float-start min-h-12 cursor-pointer py-3 font-medium">
										Review prompt
									</summary>
									<div className="clear-both pt-4">
										<p className={PROMPT_PANEL}>
											{inlineCode(prompt, (command, position) => (
												<code data-inline-command key={position}>
													{command}
												</code>
											))}
										</p>
									</div>
								</details>
							</div>
							<p>
								Your assistant will ask before installing the Hot Aisle CLI or
								renting a VM. We ask it to release the VM when the demo ends, but
								please confirm it did in the Hot Aisle console.
							</p>
						</div>
						<SamplePrompt recipe={recipe} />
					</div>
				</div>
				<div
					aria-labelledby="manual-tab"
					className="scroll-mt-24"
					hidden
					id="manual"
					role="tabpanel"
				>
					<div className="grid items-start gap-6 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:gap-12">
						<div>
							<h3 className="text-lg font-semibold">
								Run from the Hot Aisle web console
							</h3>
							<p
								className="text-muted-foreground mt-4 font-mono text-sm wrap-anywhere"
								data-demo-field="model"
							>
								{recipe.model}
							</p>
							<p className="text-muted-foreground mt-2">
								1 × MI300X · BF16 · 8,192 tokens
							</p>
							<p className="mt-4">{MACHINE_SETUP}</p>
							<a
								className={`${ACTION} bg-foreground text-background mt-6 hover:opacity-85`}
								href="https://console.hotaisle.app"
								rel="noopener"
								target="_blank"
							>
								Open Hot Aisle web console{' '}
								<ArrowRight aria-hidden="true" size={18} />
							</a>
							<div className="mt-6">
								<SamplePrompt recipe={recipe} />
							</div>
						</div>
						<ol className="marker:text-hot-orange-contrast list-decimal space-y-7 pl-6 leading-7 marker:font-mono">
							<li className="pl-2" data-demo-cloud-init>
								<h4 className="mb-2 text-xl font-semibold">
									Choose a new 1-GPU VM
								</h4>
								<p>
									Cloud-init is a tool that sets up your VM the first time it
									starts. For this demo, it follows instructions in a YAML file to
									download the model and start it in a container with no external
									network access.
								</p>
								<p className="mt-4">
									<a
										className={LINK}
										href={`${recipePath(recipe)}.yaml`}
										rel="noopener"
										target="_blank"
									>
										Review the cloud-init file for{' '}
										<span data-demo-field="name">{recipe.name}</span>
									</a>
									. Then select <strong>Custom cloud-init</strong> in the console
									and paste the URL shown below.
								</p>
								<Snippet label="Copy URL" value={recipeURL(recipe)} />
								Confirm the price and minimum, launch the VM and set a{' '}
								<span data-demo-field="minutes">{recipe.minutes}</span>-minute timer
								now.
							</li>
							<li className="pl-2">
								<h4 className="mb-2 text-xl font-semibold">
									Connect and check the network
								</h4>
								Use the console’s SSH command. In that session run the check below.
								It waits for setup, shows the GPU and network, then sends the
								example to vLLM.
								<Snippet label="Copy check" value={DEMO_CHECK} />
								If setup takes longer, check the remaining time before retrying.
								Release the VM even if the demo fails.
							</li>
							<li className="pl-2">
								<h4 className="mb-2 text-xl font-semibold">
									Chat directly over SSH
								</h4>
								Start a fresh chat on the VM. Type directly in the terminal. Press
								Ctrl+C to exit.
								<Snippet label="Copy chat command" value={DEMO_CHAT} />
							</li>
							<li className="pl-2">
								<h4 className="mb-2 text-xl font-semibold">Release the demo VM</h4>
								Save any work you need. In the console, confirm the demo machine’s
								name, end the rental and check the receipt in history. Ending the
								rental deletes its data. Closing SSH or powering down the VM leaves
								billing active.
							</li>
						</ol>
					</div>
				</div>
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
