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
