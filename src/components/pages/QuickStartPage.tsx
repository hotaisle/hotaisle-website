import { ArrowUpRight } from 'lucide-react';
import { AppLink } from '@/components/AppLink.tsx';
import { ConsoleLink } from '@/components/ConsoleLink.tsx';
import CopyCommand from '@/components/CopyCommand.tsx';
import { EmbeddedTerminal } from '@/components/EmbeddedTerminal.tsx';
import { InferenceLinks } from '@/components/InferenceLinks.tsx';
import { InquiryForm } from '@/components/InquiryForm.tsx';
import { OptimizedImage } from '@/components/OptimizedImage.tsx';
import { ResourceLinkList } from '@/components/ResourceLinkList.tsx';
import { TerminalTyping } from '@/components/TerminalTyping.tsx';
import { VideoPreview } from '@/components/VideoPreview.tsx';
import { CONSOLE_WALKTHROUGH } from '@/lib/console-walkthrough.ts';
import { createPageMetadata } from '@/lib/metadata.ts';
import { MI300X_BARE_METAL_PRICE, MI300X_BARE_METAL_TERMS } from '@/lib/pricing.ts';

const MODEL_FIT_PATH = '/will-it-fit';
const CONSOLE_SCREENSHOT = {
	alt: 'Hot Aisle web console showing a running MI300X machine, its SSH command, GPU usage, and a server illustration',
	dark: '/assets/quickstart/hotaisle-console-dark.jpg',
	height: 1080,
	light: '/assets/quickstart/hotaisle-console.jpg',
	width: 1920,
} as const;
const CONSOLE_SCREENSHOT_VARIANTS = [
	{ pictureClassName: 'dark:hidden', src: CONSOLE_SCREENSHOT.light },
	{ pictureClassName: 'hidden dark:block', src: CONSOLE_SCREENSHOT.dark },
] as const;

const FIRST_LAUNCH_STEPS = [
	{
		description: 'Sign in on the web or via SSH and create a team.',
		title: 'Create an account',
	},
	{
		description: 'Add credits with Stripe or crypto stablecoins (USDT and USDC).',
		title: 'Add credits',
	},
	{
		description: 'Launch a VM or choose the 8-GPU bare-metal server and hold to reserve it.',
		title: 'Choose your GPUs',
	},
] as const;

const NEXT_STEP_RESOURCES = [
	{
		description:
			'See how many MI300X GPUs your model needs and how much they’ll cost per hour.',
		href: MODEL_FIT_PATH,
		label: 'Open GPU memory calculator',
		title: 'Will it fit?',
	},
	{
		description:
			'Start your container with an external volume so your work remains available after the container exits.',
		href: 'https://rocm.docs.amd.com/en/latest/install/docker-containers.html',
		label: 'View Docker guide',
		title: 'Quickstart with AMD',
	},
	{
		description:
			'Automate deployments and make better use of your VM capacity with our dstack API integration.',
		href: 'https://dstack.ai/blog/hotaisle/',
		label: 'View dstack integration',
		title: 'Automate with dstack',
	},
	{
		description:
			'Build a private ChatGPT-style interface with Open WebUI, vLLM, and an SSH tunnel to your GPU VM.',
		href: '/blog/chatxyz-openwebui-hotaisle',
		label: 'Read blog post',
		title: 'ChatXYZ + Open WebUI',
	},
	{
		description:
			'Connect OpenCode to a self-hosted vLLM server on Hot Aisle with SSH tunneling and AMD MI300X GPUs.',
		href: '/blog/opencode-vllm-hotaisle',
		label: 'Read blog post',
		title: 'OpenCode + vLLM',
	},
	{
		description: 'Use AMD’s official installation guide to get PyTorch running with ROCm.',
		href: 'https://rocm.docs.amd.com/projects/install-on-linux/en/latest/install/3rd-party/pytorch-install.html',
		label: 'View PyTorch guide',
		title: 'PyTorch official guide',
	},
	{
		description:
			'Follow the TinyGrad project setup instructions for an alternative lightweight stack.',
		href: 'https://github.com/tinygrad/tinygrad/#installation',
		label: 'View TinyGrad repository',
		title: 'TinyGrad setup',
	},
] as const;

const PROGRAMMATIC_RESOURCES = [
	{
		description: 'Reference the Hot Aisle API directly from your application or automation.',
		href: '/docs/api',
		label: 'Read API docs',
		title: 'API docs',
	},
	{
		description: 'Use the command line to inspect and manage compute from your terminal.',
		href: 'https://github.com/hotaisle/hotaisle-cli',
		label: 'View CLI',
		title: 'CLI',
	},
] as const;

const VM_PROGRAMMATIC_RESOURCES = [
	...PROGRAMMATIC_RESOURCES,
	{
		description: 'Configure a VM at first boot with repeatable cloud-init templates.',
		href: 'https://github.com/hotaisle/cloud-init-templates',
		label: 'View templates',
		title: 'Cloud-init templates',
	},
] as const;

export function generateMetadata() {
	return createPageMetadata({
		description:
			'Get started with Hot Aisle through the web console or SSH, from account setup to your first GPU workload.',
		path: '/quick-start',
		title: 'Quick Start',
	});
}

export default function QuickStartPage() {
	return (
		<div className="bg-background text-foreground">
			<div className="container mx-auto max-w-6xl px-6">
				<header className="border-border border-b pt-8 pb-6 md:pt-14">
					<div className="grid items-center gap-8 lg:grid-cols-[1.2fr_0.8fr]">
						<div>
							<h1 className="text-foreground text-4xl font-black tracking-tighter sm:text-6xl xl:text-7xl">
								<span data-quick-start="general">
									From sign-in to isolated compute
								</span>
								<span data-quick-start="rental">8× AMD MI300X</span>
							</h1>
							<p
								className="text-muted-foreground mt-5 max-w-xl text-lg leading-relaxed md:text-xl"
								data-quick-start="general"
							>
								Sign in, add credits and launch your first GPU workload from your
								browser or via SSH.
							</p>
							<div data-quick-start="rental">
								<p className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
									1.5 TB of GPU memory
								</p>
								<p className="text-muted-foreground mt-5 text-lg">
									Rent the whole Dell PowerEdge XE9680 on demand.
								</p>
								<p className="text-hot-orange-contrast mt-5 font-mono text-2xl font-bold sm:text-3xl">
									{MI300X_BARE_METAL_PRICE}
								</p>
								<p className="text-muted-foreground mt-1">
									{MI300X_BARE_METAL_TERMS}
								</p>
							</div>
							<div className="mt-6 grid max-w-lg gap-3 sm:w-fit">
								<ConsoleLink
									className="bg-foreground text-background focus-visible:outline-hot-orange-contrast inline-flex min-h-12 items-center justify-center gap-3 px-6 py-3 text-lg font-semibold transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-4"
									placement="hero"
								>
									<span data-quick-start="general">Open web console</span>
									<span data-quick-start="rental">Launch your server</span>
									<ArrowUpRight aria-hidden="true" size={20} />
								</ConsoleLink>
								<div
									className="grid gap-3 sm:grid-cols-2"
									data-quick-start="general"
								>
									<InferenceLinks modelFitHref={MODEL_FIT_PATH} />
								</div>
							</div>
						</div>
						<div className="mx-auto w-full max-w-md" data-quick-start="rental">
							<img
								alt="Dell PowerEdge XE9680 server"
								className="h-auto w-full"
								fetchPriority="high"
								height={316}
								loading="lazy"
								src="/assets/compute/hero-compact.webp"
								width={544}
							/>
						</div>
						<div className="mx-auto w-full max-w-sm" data-quick-start="general">
							<figure className="border-border relative max-w-sm overflow-hidden border bg-black">
								<OptimizedImage
									alt="3D pixel-art terminal workstation for provisioning cloud compute"
									className="aspect-4/3 w-full object-cover"
									fetchPriority="high"
									height={1086}
									loading="lazy"
									pictureClassName="hidden dark:block"
									responsiveWidths={[480, 672, 800]}
									sizes="(max-width: 640px) calc(100vw - 3rem), 384px"
									src="/assets/quickstart/terminal-provisioning-pixel-art.png"
									width={1448}
								/>
								<OptimizedImage
									alt=""
									aria-hidden="true"
									className="aspect-4/3 w-full object-cover"
									fetchPriority="high"
									height={1086}
									loading="lazy"
									pictureClassName="dark:hidden"
									responsiveWidths={[480, 672, 800]}
									sizes="(max-width: 640px) calc(100vw - 3rem), 384px"
									src="/assets/quickstart/terminal-provisioning-pixel-art-light.png"
									width={1448}
								/>
								<div className="absolute right-[8%] bottom-[11%] left-[8%] overflow-hidden font-mono text-[0.55rem] text-emerald-600 sm:text-xs dark:text-green-400">
									<TerminalTyping />
								</div>
							</figure>
						</div>
					</div>

					<h2 className="sr-only">First launch steps</h2>
					<div className="ha-inset-dividers ha-inset-dividers-md-3 bg-border mt-8 grid gap-y-px md:grid-cols-3">
						{FIRST_LAUNCH_STEPS.map((step, index) => (
							<div className="bg-background p-6" key={step.title}>
								<h3 className="text-foreground flex items-baseline gap-3 text-2xl font-bold">
									<span className="text-hot-orange-contrast shrink-0 font-mono font-normal">
										{String(index + 1).padStart(2, '0')}
									</span>
									<span>{step.title}</span>
								</h3>
								<p className="text-muted-foreground mt-4 max-w-sm leading-relaxed">
									{step.description}
								</p>
							</div>
						))}
					</div>
				</header>

				<section className="border-border border-b py-12">
					<div className="grid gap-8 lg:grid-cols-[0.75fr_1.25fr] lg:items-start">
						<h2 className="text-foreground text-4xl font-black md:text-5xl">
							Connect via Web
						</h2>
						<div>
							<p className="border-border bg-muted/35 border-l-hot-orange-contrast max-w-xl border border-l-2 px-4 py-3 text-base leading-relaxed">
								<span className="text-hot-orange-contrast font-mono text-xs font-bold tracking-widest uppercase">
									New
								</span>{' '}
								<span className="text-foreground">hotaisle-console is here.</span>{' '}
								<AppLink
									className="text-hot-orange-contrast hover:text-foreground font-medium underline underline-offset-4"
									href="/blog/introducing-hotaisle-console"
								>
									Read the announcement
								</AppLink>
							</p>
							<p className="text-muted-foreground mt-6 max-w-xl text-lg leading-relaxed">
								Sign in to the Hot Aisle web console to create your team, add
								credits, and launch and manage GPU machines from your browser.
							</p>
							<ConsoleLink
								className="text-hot-orange-contrast hover:text-foreground mt-6 inline-flex items-center gap-2 text-xl font-bold"
								placement="web_guide"
							>
								Open console.hotaisle.app
								<ArrowUpRight aria-hidden="true" size={24} />
							</ConsoleLink>
							<p className="text-muted-foreground mt-4 text-sm leading-relaxed">
								The console is open source.{' '}
								<a
									className="text-hot-orange-contrast hover:text-foreground font-medium"
									href="https://github.com/hotaisle/hotaisle-console"
									rel="noopener"
									target="_blank"
								>
									View hotaisle-console on GitHub
								</a>
							</p>
						</div>
					</div>
					<figure className="mt-8">
						<div className="ha-console-screenshot-stage">
							<VideoPreview
								{...CONSOLE_WALKTHROUGH}
								className="ha-console-screenshot border-border bg-card border"
							>
								{CONSOLE_SCREENSHOT_VARIANTS.map(({ pictureClassName, src }) => (
									<OptimizedImage
										alt={CONSOLE_SCREENSHOT.alt}
										className="block h-auto w-full"
										decoding="async"
										height={CONSOLE_SCREENSHOT.height}
										key={src}
										loading="lazy"
										pictureClassName={pictureClassName}
										responsiveWidths={[480, 672, 800]}
										sizes="(max-width: 1152px) calc(100vw - 4.25rem), 1084px"
										src={src}
										width={CONSOLE_SCREENSHOT.width}
									/>
								))}
							</VideoPreview>
						</div>
						<figcaption className="text-muted-foreground mt-3 text-center text-sm">
							Click to play the video
						</figcaption>
					</figure>
				</section>

				<section className="border-border border-b py-12">
					<div className="grid gap-8 lg:grid-cols-[0.75fr_1.25fr] lg:items-start">
						<h2 className="text-foreground text-4xl font-black md:text-5xl">
							Connect via SSH
						</h2>
						<div>
							<p
								className="text-muted-foreground hidden max-w-xl text-lg leading-relaxed"
								data-terminal-supported-copy
							>
								This is a live terminal connected exclusively to{' '}
								<span className="text-success">admin.hotaisle.app</span>, so you can
								explore our unique platform right here, right now. For regular use,
								we recommend one of the terminal apps listed below.
							</p>
							<p
								className="text-muted-foreground max-w-xl text-lg leading-relaxed"
								data-terminal-fallback-copy
							>
								Log in to the Hot Aisle terminal UI with your favorite console
								application and create your team, add credits, and provision
								compute.
							</p>
						</div>
					</div>
					<EmbeddedTerminal />
					<div className="mt-8">
						<CopyCommand command="ssh admin.hotaisle.app" />
					</div>
					<p className="text-muted-foreground mt-4 text-sm leading-relaxed">
						For a terminal app, use{' '}
						<a
							className="text-hot-orange-contrast hover:text-foreground font-medium"
							href="https://ghostty.org/"
							rel="noopener"
							target="_blank"
						>
							Ghostty
						</a>{' '}
						on macOS and Linux, or{' '}
						<a
							className="text-hot-orange-contrast hover:text-foreground font-medium"
							href="https://wezterm.org/"
							rel="noopener"
							target="_blank"
						>
							WezTerm
						</a>{' '}
						on Windows.
					</p>
				</section>

				<section className="border-border border-b">
					<div className="ha-inset-dividers ha-inset-dividers-lg-2 grid lg:grid-cols-[0.95fr_1.05fr]">
						<div className="py-10 lg:pr-16 xl:pr-20">
							<h2 className="text-foreground max-w-sm text-5xl font-black tracking-tighter md:text-6xl">
								Next steps
							</h2>
							<p className="text-muted-foreground mt-6 max-w-md text-lg leading-relaxed">
								Your machine already comes with a recent ROCm setup, and Docker or
								Podman is ready to go. AMD recommends using their dev containers,
								which is a lot easier than installing everything by hand, and their
								docs are solid. If you have any feedback, we’d be happy to pass it
								along to them.
							</p>
						</div>
						<div className="pb-10 lg:py-10 lg:pl-16">
							<ResourceLinkList resources={NEXT_STEP_RESOURCES} />
						</div>
					</div>

					<div className="ha-inset-dividers ha-inset-dividers-lg-2 border-border grid border-t lg:grid-cols-[0.95fr_1.05fr]">
						<div className="py-10 lg:pr-16 xl:pr-20">
							<h2 className="text-foreground max-w-md text-4xl font-black tracking-tighter md:text-5xl">
								Build from your own tooling
							</h2>
							<p className="text-muted-foreground mt-6 max-w-md text-lg leading-relaxed">
								Use the API and CLI to automate your deployments.
								<span data-quick-start="general">
									{' '}
									You can configure VMs at first boot with cloud-init templates.
								</span>
							</p>
						</div>
						<div className="pb-10 lg:py-10 lg:pl-16">
							<div data-quick-start="general">
								<ResourceLinkList resources={VM_PROGRAMMATIC_RESOURCES} />
							</div>
							<div data-quick-start="rental">
								<ResourceLinkList resources={PROGRAMMATIC_RESOURCES} />
							</div>
						</div>
					</div>
				</section>

				<section className="border-border grid grid-cols-1 items-start gap-8 border-b py-12 lg:grid-cols-[0.75fr_1.25fr]">
					<div className="max-w-md">
						<h2
							className="text-foreground text-4xl font-black text-balance md:text-5xl"
							id="inquiry-title"
						>
							Talk to a real person
						</h2>
						<p className="text-muted-foreground mt-5 text-lg leading-7">
							You’ll hear from one of us, not an AI bot or a support agent.
						</p>
						<p className="mt-5 text-lg">
							Prefer email?{' '}
							<a
								className="text-hot-orange-contrast hover:text-foreground font-medium underline underline-offset-4"
								href="mailto:hello@hotaisle.ai"
							>
								hello@hotaisle.ai
							</a>
						</p>
					</div>
					<InquiryForm kind="contact" placement="quick_start" />
				</section>
			</div>
		</div>
	);
}
