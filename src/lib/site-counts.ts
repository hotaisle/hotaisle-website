export const METRICS_PATH = '/api/site-metrics';
export const SITE_ORIGINS = ['https://hotaisle.xyz', 'https://www.hotaisle.xyz'];
// Delivery receipts are server-only. Never include them in this allowlist.
export const SITE_COUNTERS = [
	'pricing_view',
	'pricing_quick_start',
	'pricing_fit',
	'quick_start_view',
	'quick_start_console',
	'capacity_view',
	'capacity_open',
	'provision_view',
	'provision_open',
	'contact_view',
	'contact_submit',
	'investor_view',
	'investor_cta',
	'investor_form',
	'investor_submit',
	'investor_email',
] as const;
export type SiteCounter = (typeof SITE_COUNTERS)[number];
