import { ArrowRight } from 'lucide-react';
import { AppLink } from '@/components/AppLink.tsx';
import type { ContactPlacement } from '@/lib/inquiry.ts';
import {
	CONTACT_TOPICS,
	INQUIRY_LIMITS,
	INQUIRY_PATHS,
	isFeedbackPlacement,
} from '@/lib/inquiry.ts';

const CONTROL =
	'bg-background text-foreground border-border focus-visible:outline-hot-orange-contrast disabled:text-muted-foreground mt-2 w-full rounded-md border px-4 py-3 font-normal focus-visible:outline-2 focus-visible:outline-offset-2';
const INTENTS = [
	{ value: 'lead', label: 'I’m interested in leading the round' },
	{ value: 'introduction', label: 'I can introduce a potential lead' },
] as const;

type InquiryFormProps =
	{ kind: 'contact'; placement: ContactPlacement } | { kind: 'investor'; placement?: never };

function InquiryChoices({ investor }: { investor: boolean }) {
	const choices = investor ? INTENTS : CONTACT_TOPICS;
	return (
		<fieldset className="min-w-0 sm:col-span-2">
			<legend>
				{investor ? 'How would you like to help?' : 'What can we help you with?'}
			</legend>
			<div className={investor ? 'mt-2 grid gap-2' : 'mt-2 grid gap-2 sm:grid-cols-2'}>
				{choices.map(({ value, label }) => (
					<label
						className="border-border has-enabled:hover:border-hot-orange-contrast has-checked:border-hot-orange-contrast has-checked:bg-hot-orange/5 flex min-h-12 items-center gap-3 rounded-md border px-4 py-2 font-normal has-enabled:cursor-pointer"
						htmlFor={`inquiry-${value}`}
						key={value}
					>
						<input
							className="accent-hot-orange-contrast focus-visible:outline-hot-orange-contrast size-4 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 enabled:cursor-pointer dark:scheme-dark"
							defaultChecked={value === choices[0].value}
							id={`inquiry-${value}`}
							name={investor ? 'intent' : 'topic'}
							required
							type="radio"
							value={value}
						/>
						{label}
					</label>
				))}
			</div>
		</fieldset>
	);
}

export function InquiryEmailHelp() {
	return (
		<span className="block" id="inquiry-email-help">
			A real person at Hot Aisle replies to every inquiry. We won’t send you spam.
		</span>
	);
}

export function InquiryForm({ kind, placement }: InquiryFormProps) {
	const investor = kind === 'investor';
	const feedback = isFeedbackPlacement(placement);
	return (
		<form
			action={INQUIRY_PATHS[kind]}
			aria-labelledby="inquiry-title"
			data-contact-placement={placement}
			data-inquiry={kind}
			hidden
			id={investor ? 'investor-contact' : 'contact-form'}
			method="post"
		>
			<fieldset className="disabled:text-muted-foreground grid min-w-0 gap-5 font-medium sm:grid-cols-2">
				<legend className="sr-only">Inquiry details</legend>
				{feedback ? (
					<input name="topic" type="hidden" value={placement} />
				) : (
					<InquiryChoices investor={investor} />
				)}
				<label htmlFor="inquiry-name">
					Your name
					<input
						autoComplete="name"
						className={CONTROL}
						id="inquiry-name"
						maxLength={INQUIRY_LIMITS.name}
						name="name"
						required
						type="text"
					/>
				</label>
				<label htmlFor="inquiry-email">
					Your email
					<input
						aria-describedby="inquiry-email-help"
						autoCapitalize="none"
						autoComplete="email"
						autoCorrect="off"
						className={CONTROL}
						id="inquiry-email"
						maxLength={INQUIRY_LIMITS.email}
						name="email"
						required
						spellCheck={false}
						type="email"
					/>
				</label>
				{!feedback && (
					<label className="sm:col-span-2" htmlFor="inquiry-organization">
						{investor ? 'Firm' : 'Company'} (optional)
						<input
							autoComplete="organization"
							className={CONTROL}
							id="inquiry-organization"
							maxLength={INQUIRY_LIMITS.organization}
							name={investor ? 'firm' : 'company'}
							type="text"
						/>
					</label>
				)}
				<label className="sm:col-span-2" htmlFor="inquiry-message">
					{investor ? 'What would you like to discuss? (optional)' : 'Your message'}
					<textarea
						className={CONTROL}
						id="inquiry-message"
						maxLength={INQUIRY_LIMITS.message}
						name={investor ? 'note' : 'message'}
						required={!investor}
						rows={investor ? 3 : 5}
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
			</fieldset>
			<p className="text-muted-foreground my-5 text-sm leading-6">
				{!feedback && <InquiryEmailHelp />}
				Hot Aisle will use these details to respond to your inquiry. Please leave out
				confidential information.{' '}
				<AppLink className="underline underline-offset-4" href="/policies/privacy-policy">
					Privacy policy
				</AppLink>
			</p>
			<div className="flex min-h-12 flex-wrap items-center gap-4">
				<button
					className="bg-foreground text-background inline-flex min-h-12 items-center gap-2 px-6 py-2 text-lg font-medium transition-opacity hover:opacity-80 disabled:hidden"
					type="submit"
				>
					{investor ? 'Send inquiry' : 'Send message'}
					<ArrowRight aria-hidden="true" className="h-4 w-4" />
				</button>
				<p
					className="text-muted-foreground scroll-mt-24 scroll-mb-4 text-lg leading-7"
					id="inquiry-status"
					role="status"
					tabIndex={-1}
				/>
			</div>
		</form>
	);
}
