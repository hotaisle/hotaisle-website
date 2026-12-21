export const INQUIRY_PATHS = {
	contact: '/api/contact-inquiry',
	investor: '/api/investor-inquiry',
} as const;
export type ContactPlacement = 'contact' | 'quick_start';

export const INQUIRY_LIMITS = { name: 100, email: 254, organization: 150, message: 1200 } as const;

export const CONTACT_TOPICS = [
	{ value: 'compute', label: 'Compute and deployment' },
	{ value: 'support', label: 'Customer support' },
	{ value: 'partnerships', label: 'Partnerships' },
	{ value: 'other', label: 'Other' },
] as const;
