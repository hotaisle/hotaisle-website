import { ArrowRight } from 'lucide-react';
import { AppLink, SECONDARY_LINK } from '@/components/AppLink.tsx';
import { InvestorInquiry } from '@/components/InvestorInquiry.tsx';
import { OptimizedImage } from '@/components/OptimizedImage.tsx';
import { PRIVATE_INFERENCE } from '@/lib/inference-recipes.ts';
import { createPageMetadata } from '@/lib/metadata.ts';

const EXPANSION_STORY = '/blog/case-for-small-distributed-on-demand-ai-compute';
const CUSTOMER_MAP = '/assets/investors/customer-footprint.svg';
const CUSTOMER_REACH = { cities: 324, countries: 52 } as const;
const INQUIRY_LINKS = [
	{ href: '#investor-inquiry', label: 'Discuss leading the round' },
	{ href: '#investor-introduction', label: 'Introduce an investor' },
] as const;
const RESOURCE_LINKS = [
	{ href: EXPANSION_STORY, label: 'Read our approach' },
	PRIVATE_INFERENCE,
] as const;
const OPERATING_PROOF = [
	{ label: 'Building and operating Hot Aisle', value: '3 years' },
	{ label: 'Cities with paying customers', value: CUSTOMER_REACH.cities },
	{ label: 'Backlog of compute requests', value: '3,000+ MI355X' },
] as const;

const STORY_CHAPTERS = [
	{
		id: 'customers',
		paragraphs: [
			'Our mission is to make powerful, reliable AI compute easy to access. We are obsessive about building what customers want to pay for. Their workloads, feedback, and willingness to come back guide what we build next.',
			'Customers can fund an account, provision compute, and get to work without a sales process or a long-term contract.',
		],
		title: 'Build what customers choose.',
	},
	{
		id: 'operations',
		paragraphs: [
			'Reliability is earned in daily operation. We run the infrastructure, support the people using it, and turn what production teaches us into a better service. Enterprise hardware, direct support, and SOC 2 Type 2 compliance are part of that discipline.',
			'We automate provisioning, networking, access, payments, usage tracking, billing, and the return of capacity to inventory. Customers get a simpler experience, and a lean team can operate more infrastructure with fewer manual handoffs.',
		],
		title: 'Make reliability repeatable.',
	},
	{
		id: 'expansion',
		paragraphs: [
			`Customers in ${CUSTOMER_REACH.cities} cities across ${CUSTOMER_REACH.countries} countries have paid to use Hot Aisle. Our revenue comes from prepaid compute usage across hundreds of customers, not a handful of long-term contracts. That makes us less exposed when any one customer cuts back or leaves.`,
			'We operate from one location today. The next iteration adds MI355X capacity near available power and customer demand. We deploy in smaller clusters to limit the capital at risk at any one site, and trusted infrastructure partners help us bring capacity online. Each deployment should prove its economics before we repeat it. Over time, that gives customers more choice in hardware, location, and control over where workloads run.',
		],
		title: 'Expand one proven deployment at a time.',
	},
] as const;

export function generateMetadata() {
	return createPageMetadata({
		description: `Hot Aisle runs a profitable AMD GPU cloud with 500+ paying customers in ${CUSTOMER_REACH.countries} countries. We’re looking for a lead investor to expand capacity.`,
		path: '/investors',
		title: 'Investors | Hot Aisle',
	});
}

function CustomerFootprint() {
	return (
		<figure
			className="border-border bg-muted/35 grid scroll-mt-24 items-center gap-5 border p-5 sm:p-8 lg:col-span-2 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8"
			id="customer-footprint"
		>
			<figcaption>
				<h3 className="text-2xl font-semibold">Where our customers are</h3>
				<dl className="mt-5 flex gap-x-6 gap-y-3 lg:flex-col">
					<div className="flex flex-col">
						<dt className="text-muted-foreground text-sm">Countries</dt>
						<dd className="order-first font-mono text-4xl">
							{CUSTOMER_REACH.countries}
						</dd>
					</div>
					<div className="flex flex-col">
						<dt className="text-muted-foreground text-sm">Cities</dt>
						<dd className="order-first font-mono text-4xl">{CUSTOMER_REACH.cities}</dd>
					</div>
				</dl>
				<div className="text-muted-foreground mt-5 flex flex-wrap gap-x-4 gap-y-1 text-sm lg:flex-col">
					<span className="flex items-center gap-2">
						<span
							aria-hidden="true"
							className="bg-hot-orange-contrast size-2.5 rounded-full"
						/>
						City-level
					</span>
					<span className="flex items-center gap-2">
						<span
							aria-hidden="true"
							className="border-hot-orange-contrast size-2.5 rounded-full border-2"
						/>
						Country-level only
					</span>
				</div>
				<p className="text-muted-foreground mt-3 text-sm">
					Based on payment billing address.
				</p>
			</figcaption>
			<svg
				className="h-auto w-full"
				height={474}
				role="img"
				viewBox="0 0 906 474"
				width={906}
			>
				<title>
					World map of customer locations, concentrated in North America and Europe
				</title>
				<use
					className="fill-hot-orange/5 stroke-hot-orange/25"
					href={`${CUSTOMER_MAP}#globe`}
				/>
				<use
					className="stroke-hot-orange/15 fill-none"
					href={`${CUSTOMER_MAP}#graticule`}
				/>
				<use
					className="fill-foreground/8 stroke-foreground/18"
					href={`${CUSTOMER_MAP}#land`}
				/>
				<use className="stroke-foreground/15 fill-none" href={`${CUSTOMER_MAP}#borders`} />
				<use
					className="fill-background stroke-hot-orange-contrast stroke-2"
					href={`${CUSTOMER_MAP}#country-markers`}
				/>
				<use
					className="fill-hot-orange-contrast stroke-background"
					href={`${CUSTOMER_MAP}#city-markers`}
				/>
			</svg>
		</figure>
	);
}

export default function InvestorsPage() {
	return (
		<div className="bg-background text-foreground">
			<section aria-labelledby="investors-heading" className="border-border border-b">
				<div className="mx-auto grid max-w-7xl gap-10 px-5 py-8 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:px-8 lg:py-16">
					<div>
						<h1
							className="max-w-2xl text-4xl leading-[1.08] font-bold tracking-tight sm:text-5xl xl:text-[3.25rem]"
							id="investors-heading"
						>
							<span className="block">500+ paying customers.</span>{' '}
							<span className="block">{CUSTOMER_REACH.countries} countries.</span>{' '}
							<span className="text-hot-orange-contrast">Profitable.</span>
						</h1>
						<p className="text-muted-foreground mt-5 max-w-xl text-lg leading-7">
							We’re looking for a{' '}
							<strong className="text-foreground">lead investor</strong> to expand Hot
							Aisle’s on-demand AMD GPU cloud. This round will help us lease more GPUs
							and secure data center space.
						</p>
						<div className="mt-6 grid max-w-xl gap-3 sm:grid-cols-2">
							{INQUIRY_LINKS.map(({ href, label }) => (
								<a
									className="bg-foreground text-background focus-visible:outline-hot-orange-contrast inline-flex min-h-12 items-center justify-center gap-2 px-3 py-3 text-center font-medium transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-4"
									data-investor-cta="hero"
									href={href}
									key={href}
								>
									{label}
									<ArrowRight aria-hidden="true" className="size-4 shrink-0" />
								</a>
							))}
							{RESOURCE_LINKS.map(({ href, label }) => (
								<AppLink
									className={`${SECONDARY_LINK} justify-center gap-2 px-3 py-3 text-center sm:text-sm`}
									href={href}
									key={href}
								>
									<span className="text-balance">{label}</span>
									<ArrowRight aria-hidden="true" className="size-4 shrink-0" />
								</AppLink>
							))}
						</div>
					</div>
					<figure className="mx-auto w-full max-w-3xl">
						<OptimizedImage
							alt="Pixel-art map illustrating a future network of regional Hot Aisle compute deployments"
							className="aspect-16/10 w-full object-cover"
							height={900}
							pictureClassName="dark:hidden"
							sizes="(max-width: 1024px) 100vw, 50vw"
							src="/assets/investors/global-inference-network.png"
							width={1600}
						/>
						<OptimizedImage
							alt="Pixel-art map illustrating a future network of regional Hot Aisle compute deployments"
							className="aspect-16/10 w-full object-cover"
							height={900}
							pictureClassName="hidden dark:block"
							sizes="(max-width: 1024px) 100vw, 50vw"
							src="/assets/investors/global-inference-network-dark.png"
							width={1600}
						/>
						<figcaption className="border-border text-muted-foreground mt-3 border-t pt-3 font-mono text-lg leading-7">
							How regional GPU clusters could bring compute closer to customers.
						</figcaption>
					</figure>
				</div>
			</section>

			<section
				aria-label="Our operating track record"
				className="border-border bg-muted/35 border-b"
			>
				<dl className="ha-inset-dividers ha-inset-dividers-md-3 mx-auto grid max-w-7xl md:grid-cols-3">
					{OPERATING_PROOF.map(({ label, value }) => (
						<div className="flex flex-col gap-3 px-5 py-7 lg:px-8" key={label}>
							<dt className="text-muted-foreground text-lg leading-7">{label}</dt>
							<dd className="order-first font-mono text-3xl">{value}</dd>
						</div>
					))}
				</dl>
			</section>

			<div className="mx-auto max-w-7xl px-5 lg:px-8">
				{STORY_CHAPTERS.map(({ id, title, paragraphs }) => (
					<section
						aria-labelledby={`${id}-heading`}
						className="border-border grid gap-6 border-b py-10 last:border-b-0 lg:grid-cols-[0.85fr_1.15fr] lg:gap-x-16 lg:gap-y-8 lg:py-12"
						key={id}
					>
						<div>
							<h2
								className="max-w-lg text-3xl font-semibold sm:text-4xl"
								id={`${id}-heading`}
							>
								{title}
							</h2>
						</div>
						<div className="text-muted-foreground max-w-2xl space-y-5 text-lg leading-7">
							{paragraphs.map((paragraph) => (
								<p key={paragraph}>{paragraph}</p>
							))}
							{id === 'expansion' && (
								<p>
									Jon Stevens explains the operating model, automation, and
									discipline behind the expansion in{' '}
									<AppLink
										className="text-foreground hover:text-hot-orange-contrast underline decoration-current/35 underline-offset-4"
										href={EXPANSION_STORY}
									>
										The Case for Small, Distributed, On-Demand AI Compute
									</AppLink>
									.
								</p>
							)}
						</div>
						{id === 'expansion' && <CustomerFootprint />}
					</section>
				))}
			</div>

			<section
				aria-labelledby="backing-heading"
				className="border-border bg-muted/35 border-t"
			>
				<div className="mx-auto grid max-w-7xl gap-8 px-5 py-12 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16 lg:px-8 lg:py-16">
					<h2
						className="max-w-lg text-4xl font-semibold sm:text-5xl"
						id="backing-heading"
					>
						What we&apos;re looking for in a lead investor
					</h2>
					<div className="max-w-2xl">
						<p className="text-muted-foreground text-lg leading-7">
							We chose a harder route: we built on AMD instead of NVIDIA, and we sell
							compute on demand rather than relying on a few long-term contracts. That
							gives customers room to start small, scale up when they need to, and
							release capacity when the work is done.
						</p>
						<p className="text-muted-foreground mt-5 text-lg leading-7">
							That flexibility has helped us build a profitable business in a real and
							growing niche. We have paying customers around the world and more demand
							than we can serve today. We&apos;re ready to meet that demand. What we
							need now is collateralized capital to expand.
						</p>
						<p className="text-muted-foreground mt-5 text-lg leading-7">
							The same flexibility that attracts customers makes it harder to find a
							lead. Investors in compute are used to seeing a few big customers commit
							to multiyear contracts. Our customers pay for compute as they need it.
							Many investors have told us they&apos;d join the round but aren&apos;t
							in a position to lead it, so here we are, putting our hand out and
							asking for help.
						</p>
						<p className="text-muted-foreground mt-5 text-lg leading-7">
							For the right lead, the opportunity goes beyond one big exit. It&apos;s
							a chance to come in early, help shape how people access AI compute, and
							build a business that can stay profitable by serving that need for
							decades to come.
						</p>
					</div>
				</div>
			</section>
			<InvestorInquiry />
		</div>
	);
}
