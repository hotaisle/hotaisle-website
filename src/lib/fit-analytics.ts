// Only these fixed labels may cross the analytics boundary. Never include repository
// names, model/recipe URLs, generated commands, or error text.
export const FIT_ACTIONS = [
	'preset',
	'lookup',
	'recipe_lookup',
	'invalid_lookup',
	'recipe',
	'fit_1',
	'fit_2',
	'fit_4',
	'fit_8',
	'no_fit',
	'launch_copy',
	'cloud_copy',
	'cloud_download',
	'quick_start',
	'console',
	'rent_estimate',
	'rent_recipe',
] as const;

// Per public catalog selection, independent of the visit and GA events.
export const RECIPE_COUNTERS = [
	'search',
	'loaded',
	'failed',
	'launch_copy',
	'cloud_copy',
	'cloud_download',
	'console',
	'rent_click',
] as const;
export type RecipeCounter = (typeof RECIPE_COUNTERS)[number];

// These counters contain no reference to a browser, visit or customer.
export const FIT_COUNTERS = [
	'view',
	'start',
	'calculated',
	'handoff',
	'vllm',
	'sglang',
	'choose_vllm',
	'choose_sglang',
	'model_started',
	'model_success',
	'model_error',
	'model_rate_limited',
	'recipe_started',
	'recipe_success',
	'recipe_error',
	'recipe_rate_limited',
	'invalid',
	'no_fit',
	'quick_start',
	'console',
	'rent_view',
	'rent_click',
	'rent_estimate',
	'rent_recipe',
	'launch_copy',
	'cloud_copy',
	'cloud_download',
] as const;
export type FitCounter = (typeof FIT_COUNTERS)[number];
export type FitPlacement = 'homepage' | 'standalone';
