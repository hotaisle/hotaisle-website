// Public tags are reporting labels, not proof of an ad click. Never collect full URLs or click IDs.
export const CAMPAIGN_LABEL = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,63}$/u;

const creatives = new Map([
	['fetch_more_memory_339', 'gpu_inference'],
	['fetch_more_memory_339_web', 'web_rental_intent'],
	['fetch_more_memory', 'gpu_inference'],
]);

function readLabel(params: URLSearchParams, key: string): string | null {
	const values = params.getAll(key);
	const value = values[0]?.trim() ?? '';
	return values.length < 2 && (value === '' || CAMPAIGN_LABEL.test(value)) ? value : null;
}

export function rentalCampaign(params: URLSearchParams) {
	const source = readLabel(params, 'utm_source');
	const medium = readLabel(params, 'utm_medium');
	const campaign = readLabel(params, 'utm_campaign');
	const creative = readLabel(params, 'utm_content');
	const term = readLabel(params, 'utm_term');
	if (!source || medium === null || campaign === null || creative === null || term === null) {
		return null;
	}

	const isRentalAd =
		source === 'x' &&
		medium === 'paid_social' &&
		campaign === 'mi300x_rentals' &&
		creatives.get(creative) === term;
	return { source: isRentalAd ? 'twitter' : source, medium, campaign, creative, term };
}

export const VISIT_PATTERN = /^[0-9a-f]{32}$/u;
