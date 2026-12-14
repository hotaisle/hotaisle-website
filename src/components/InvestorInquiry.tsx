import { ArrowRight } from 'lucide-react';
import { AppLink } from '@/components/AppLink.tsx';

const CONTROL =
	'bg-background text-foreground border-border focus-visible:outline-hot-orange-contrast mt-2 w-full rounded-md border px-4 py-3 font-normal focus-visible:outline-2 focus-visible:outline-offset-2';
const INTENTS = [
	{ value: 'lead', label: 'I’m interested in leading the round' },
	{ value: 'introduction', label: 'I can introduce a potential lead' },
] as const;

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
					<form
						action="/api/investor-inquiry"
						aria-labelledby="inquiry-title"
						hidden
						id="investor-contact"
						method="post"
					>
						<div className="grid gap-5 font-medium sm:grid-cols-2">
							<fieldset className="min-w-0 sm:col-span-2">
								<legend>How would you like to help?</legend>
								<div className="mt-2 grid gap-2">
									{INTENTS.map(({ value, label }) => (
										<label
											className="border-border hover:border-hot-orange-contrast has-checked:border-hot-orange-contrast has-checked:bg-hot-orange/5 flex min-h-12 cursor-pointer items-center gap-3 rounded-md border px-4 py-2 font-normal"
											htmlFor={`inquiry-${value}`}
											key={value}
										>
											<input
												className="accent-hot-orange-contrast focus-visible:outline-hot-orange-contrast size-4 shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 dark:scheme-dark"
												defaultChecked={value === 'lead'}
												id={`inquiry-${value}`}
												name="intent"
												required
												type="radio"
												value={value}
											/>
											{label}
										</label>
									))}
								</div>
							</fieldset>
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
								Your email
								<input
									aria-describedby="inquiry-email-help"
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
							<span className="block" id="inquiry-email-help">
								A real person at Hot Aisle replies to every inquiry. We won’t send
								you spam.
							</span>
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
