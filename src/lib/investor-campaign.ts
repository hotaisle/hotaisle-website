const CREATIVE = /^week(?:0[1-9]|10)_[a-z0-9_]{1,36}$/u;
const ALLOWED_SOURCES = new Set(['twitter', 'linkedin', 'x']);
const ALLOWED_MEDIA = new Set(['paid_social', 'organic_social']);
const ALLOWED_TERMS = new Set(['investor_keywords', 'infra_followers', 'week01_engagers']);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function investorCampaign(value: unknown) {
	if (!isRecord(value) || value.utm_campaign !== 'lead_investor') {
		return null;
	}
	const { utm_content: spot, utm_medium: medium, utm_source: source, utm_term: term } = value;
	if (
		typeof source !== 'string' ||
		!ALLOWED_SOURCES.has(source) ||
		typeof medium !== 'string' ||
		!ALLOWED_MEDIA.has(medium) ||
		typeof spot !== 'string' ||
		!CREATIVE.test(spot)
	) {
		return null;
	}
	const group = typeof term === 'string' && ALLOWED_TERMS.has(term) ? term : '';
	return {
		utm_source: source,
		utm_medium: medium,
		utm_campaign: 'lead_investor',
		utm_content: spot,
		utm_term: group,
	};
}
