export const MI300X_VM_CENTS = 299;
export const MI300X_BARE_METAL_CENTS = 339;
export const MI300X_MINIMUM_HOURS = 8;

export const MI300X_VM_PRICE = `$${(MI300X_VM_CENTS / 100).toFixed(2)}/GPU/hr`;
export const GRANDFATHERED_MI300X_VM_PRICE = '$1.99/GPU/hr';
export const MI300X_BARE_METAL_PRICE = `$${(MI300X_BARE_METAL_CENTS / 100).toFixed(2)}/GPU/hr`;
export const MI300X_BARE_METAL_TERMS = `${MI300X_MINIMUM_HOURS}-hour minimum for all 8 GPUs.`;

export const MI300X_RENTAL_OFFERS = [
	{ gpus: 1, priceCents: MI300X_VM_CENTS, minimumMinutes: 1, type: 'VM' },
	{ gpus: 2, priceCents: MI300X_VM_CENTS, minimumMinutes: 60, type: 'VM' },
	{ gpus: 4, priceCents: MI300X_VM_CENTS, minimumMinutes: 120, type: 'VM' },
	{
		gpus: 8,
		priceCents: MI300X_BARE_METAL_CENTS,
		minimumMinutes: MI300X_MINIMUM_HOURS * 60,
		type: 'bare metal',
	},
] as const;

export type MI300XRentalOffer = (typeof MI300X_RENTAL_OFFERS)[number];

export function allocationHourlyPrice(offer: MI300XRentalOffer): number {
	return (offer.priceCents * offer.gpus) / 100;
}

export function rentalTerms(offer: MI300XRentalOffer): string {
	return `${offer.gpus}x: $${allocationHourlyPrice(offer).toFixed(2)}/hr · ${offer.minimumMinutes}-minute minimum`;
}
