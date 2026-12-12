import { ArrowRight } from 'lucide-react';
import { AppLink } from '@/components/AppLink.tsx';

const CONTROL =
	'bg-background text-foreground border-border focus-visible:outline-hot-orange-contrast mt-2 w-full rounded-md border px-4 py-3 font-normal focus-visible:outline-2 focus-visible:outline-offset-2';

export function InvestorInquiry() {
	return (
		<section
			aria-labelledby="inquiry-title"
			className="border-border scroll-mt-24 border-t"
			id="investor-inquiry"
			tabIndex={-1}
		>
			<div className="mx-auto grid max-w-7xl gap-8 px-5 py-12 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16 lg:px-8 lg:py-16">
				<div className="max-w-lg">
					<h2 className="text-4xl font-semibold sm:text-5xl" id="inquiry-title">
						Let’s talk about leading the round
					</h2>
					<p className="text-muted-foreground mt-5 text-lg leading-7">
						We’d love to show you what it costs to bring the next GPU racks online,
						who’s waiting for capacity and how the investment could work.
					</p>
					<p className="mt-5 text-lg">
						You can also email{' '}
						<a
							className="hover:text-hot-orange-contrast font-medium underline underline-offset-4"
							data-investor-email=""
							href="mailto:hello@hotaisle.ai?subject=Leading%20Hot%20Aisle%E2%80%99s%20round"
						>
							hello@hotaisle.ai
						</a>
						.
					</p>
				</div>
				<div className="max-w-2xl">
					<form
						action="/api/investor-inquiry"
						aria-labelledby="inquiry-title"
						hidden
						id="investor-contact"
						method="post"
					>
						<div className="grid gap-5 font-medium sm:grid-cols-2">
							<label className="sm:col-span-2" htmlFor="inquiry-intent">
								How would you like to help?
								<select className={CONTROL} id="inquiry-intent" name="intent">
									<option value="lead">
										I’m interested in leading the round
									</option>
									<option value="introduction">
										I can introduce a potential lead
									</option>
								</select>
							</label>
							<label htmlFor="inquiry-name">
								Your name
								<input
									autoComplete="name"
									className={CONTROL}
									id="inquiry-name"
									maxLength={100}
									name="name"
									required
									type="text"
								/>
							</label>
							<label htmlFor="inquiry-email">
								Work email
								<input
									autoComplete="email"
									className={CONTROL}
									id="inquiry-email"
									maxLength={254}
									name="email"
									required
									type="email"
								/>
							</label>
							<label className="sm:col-span-2" htmlFor="inquiry-firm">
								Firm (optional)
								<input
									autoComplete="organization"
									className={CONTROL}
									id="inquiry-firm"
									maxLength={150}
									name="firm"
									type="text"
								/>
							</label>
							<label className="sm:col-span-2" htmlFor="inquiry-note">
								What would you like to discuss? (optional)
								<textarea
									className={CONTROL}
									id="inquiry-note"
									maxLength={1200}
									name="note"
									rows={3}
								/>
							</label>
							<label hidden htmlFor="inquiry-fax">
								Leave this field blank
								<input
									autoComplete="off"
									id="inquiry-fax"
									name="fax"
									tabIndex={-1}
									type="text"
								/>
							</label>
						</div>
						<p className="text-muted-foreground my-5 text-sm leading-6">
							Hot Aisle will use these details to respond to your inquiry. Please
							leave out confidential information.{' '}
							<AppLink
								className="underline underline-offset-4"
								href="/policies/privacy-policy"
							>
								Privacy policy
							</AppLink>
						</p>
						<button
							className="bg-foreground text-background inline-flex min-h-12 items-center gap-2 px-6 py-3 text-lg font-medium transition-opacity hover:opacity-80 disabled:opacity-60"
							type="submit"
						>
							Send inquiry <ArrowRight aria-hidden="true" className="h-4 w-4" />
						</button>
					</form>
					<p
						aria-live="polite"
						className="mt-4 text-lg font-medium"
						id="inquiry-status"
						role="status"
						tabIndex={-1}
					/>
				</div>
			</div>
		</section>
	);
}
