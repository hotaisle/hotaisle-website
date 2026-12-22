import { InquiryEmailHelp, InquiryForm } from '@/components/InquiryForm.tsx';
import type { FeedbackPlacement } from '@/lib/inquiry.ts';

export function InferenceFeedback({ placement }: { placement: FeedbackPlacement }) {
	return (
		<section aria-labelledby="inquiry-title" className="mx-auto max-w-7xl px-5 lg:px-8">
			<div className="border-border grid items-start gap-8 border-t py-12 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.25fr)] lg:gap-14 lg:py-16">
				<div className="max-w-md">
					<h2 className="text-4xl font-semibold sm:text-5xl" id="inquiry-title">
						Contact us
					</h2>
					<p className="text-muted-foreground mt-5 text-lg leading-7">
						We welcome questions, corrections, and feedback. Let us know if there’s a
						model or recipe you’d like us to add.
					</p>
					<p className="text-muted-foreground mt-5 text-lg leading-7">
						<InquiryEmailHelp />
					</p>
					<p className="mt-5 text-lg">
						Prefer email?{' '}
						<a
							className="hover:text-hot-orange-contrast font-medium underline underline-offset-4"
							href="mailto:hello@hotaisle.ai"
						>
							hello@hotaisle.ai
						</a>
					</p>
				</div>
				<InquiryForm kind="contact" placement={placement} />
			</div>
		</section>
	);
}
