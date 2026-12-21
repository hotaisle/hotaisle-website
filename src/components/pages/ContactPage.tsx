import { InquiryForm } from '@/components/InquiryForm.tsx';
import { createPageMetadata } from '@/lib/metadata.ts';

const CONTACT_EXAMPLES = [
	{
		title: 'GPU rentals',
		description: 'How many GPUs do you need, and for how long?',
	},
	{
		title: 'Support',
		description: 'What went wrong? Include the error message if you have one.',
	},
	{
		title: 'Partnerships',
		description: 'What would you like to work on together?',
	},
] as const;

export function generateMetadata() {
	return createPageMetadata({
		description:
			'Contact Hot Aisle for AMD inference capacity, infrastructure deployments, partnerships, or customer support.',
		path: '/contact',
		title: 'Contact Hot Aisle',
	});
}

export default function ContactPage() {
	return (
		<div className="animation-fade-in bg-background text-foreground">
			<div className="container mx-auto max-w-6xl px-6">
				<header className="border-border border-b py-8 lg:py-10">
					<div className="flex flex-wrap items-baseline justify-between gap-4">
						<h1
							className="text-5xl font-black tracking-tighter md:text-6xl"
							id="inquiry-title"
						>
							Contact us
						</h1>
						<p className="text-lg">
							Prefer email?{' '}
							<a
								className="hover:text-hot-orange-contrast font-medium underline underline-offset-4"
								href="mailto:hello@hotaisle.ai"
							>
								hello@hotaisle.ai
							</a>
						</p>
					</div>
					<dl className="mt-8 grid gap-5 md:grid-cols-3 md:gap-10">
						{CONTACT_EXAMPLES.map(({ title, description }) => (
							<div key={title}>
								<dt className="text-xl font-bold">{title}</dt>
								<dd className="text-muted-foreground mt-1 text-lg leading-7">
									{description}
								</dd>
							</div>
						))}
					</dl>
				</header>

				<div className="grid items-start gap-8 py-8 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16 lg:py-10">
					<div className="min-w-0 has-[form[hidden]]:hidden lg:col-start-2">
						<InquiryForm kind="contact" placement="contact" />
					</div>
					<figure className="border-border bg-muted max-w-md border p-3 lg:col-start-1 lg:row-start-1 dark:bg-black">
						<video
							autoPlay
							className="h-auto w-full"
							height={688}
							loop
							muted
							playsInline
							width={464}
						>
							<source src="/assets/contact/contact.mp4" type="video/mp4" />
						</video>
						<figcaption className="border-border text-muted-foreground mt-3 border-t pt-3 font-mono text-xs dark:border-white/20 dark:text-neutral-400">
							The Hot Aisle team at our booth
						</figcaption>
					</figure>
				</div>
			</div>
		</div>
	);
}
