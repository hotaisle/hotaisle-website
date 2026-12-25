export const INQUIRY_RECIPIENT = 'hello@hotaisle.ai';
export const INQUIRY_PATHS = {
	contact: '/api/contact-inquiry',
	investor: '/api/investor-inquiry',
} as const;
export const FEEDBACK_SUBJECTS = {
	will_it_fit: 'Will it fit? Feedback',
	recipes: 'Private inference demo feedback',
} as const;
export type FeedbackPlacement = keyof typeof FEEDBACK_SUBJECTS;
export type ContactPlacement = 'contact' | 'quick_start' | FeedbackPlacement;

export function isFeedbackPlacement(value: unknown): value is FeedbackPlacement {
	return typeof value === 'string' && Object.hasOwn(FEEDBACK_SUBJECTS, value);
}

export const INQUIRY_LIMITS = { name: 100, email: 254, organization: 150, message: 1200 } as const;

export const CONTACT_TOPICS = [
	{ value: 'compute', label: 'Compute and deployment' },
	{ value: 'support', label: 'Customer support' },
	{ value: 'partnerships', label: 'Partnerships' },
	{ value: 'other', label: 'Other' },
] as const;

export const INVESTOR_INTENTS = [
	{
		value: 'lead',
		label: 'I’m interested in leading the round',
		subject: 'Interest in leading the round',
	},
	{
		value: 'introduction',
		label: 'I can introduce a potential lead',
		subject: 'Potential lead introduction',
	},
	{
		value: 'investment',
		label: 'I’m interested in investing',
		subject: 'Interest in investing in Hot Aisle',
	},
] as const;
export type InvestorIntent = (typeof INVESTOR_INTENTS)[number]['value'];

export const INQUIRY_SUBJECTS: Readonly<Record<string, string>> = Object.fromEntries([
	...CONTACT_TOPICS.map(({ value, label }) => [value, label] as const),
	...Object.entries(FEEDBACK_SUBJECTS),
	...INVESTOR_INTENTS.map(({ value, subject }) => [value, subject] as const),
]);

export function isInvestorIntent(value: unknown): value is InvestorIntent {
	return INVESTOR_INTENTS.some((intent) => intent.value === value);
}
