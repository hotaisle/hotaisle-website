import { InquiryForm } from '@/components/InquiryForm.tsx';

export function InvestorInquiry() {
	return (
		<section
			aria-labelledby="inquiry-title"
			className="border-border scroll-mt-24 border-t"
			id="investor-inquiry"
			tabIndex={-1}
		>
			<div
				className="mx-auto grid max-w-7xl scroll-mt-24 gap-8 px-5 py-8 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16 lg:px-8 lg:py-16"
				id="investor-introduction"
				tabIndex={-1}
			>
				<div className="max-w-lg">
					<h2 className="text-4xl font-semibold sm:text-5xl" id="inquiry-title">
						Let’s talk about the round
					</h2>
					<p className="text-muted-foreground mt-5 text-lg leading-7">
						We can walk you through the numbers or send you a short overview to forward
						to a potential lead.
					</p>
					<p className="mt-5 text-lg">
						Prefer email?{' '}
						<a
							className="hover:text-hot-orange-contrast font-medium underline underline-offset-4"
							data-investor-email=""
							href="mailto:hello@hotaisle.ai?subject=Hot%20Aisle%E2%80%99s%20next%20round"
						>
							hello@hotaisle.ai
						</a>
					</p>
				</div>
				<div className="max-w-2xl">
					<InquiryForm kind="investor" />
				</div>
			</div>
		</section>
	);
}
