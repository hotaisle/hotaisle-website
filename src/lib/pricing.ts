export const MI300X_VM_CENTS = 299;
export const MI300X_BARE_METAL_CENTS = 339;
export const MI300X_MINIMUM_HOURS = 8;

export const MI300X_VM_PRICE = `$${(MI300X_VM_CENTS / 100).toFixed(2)}/GPU/hr`;
export const GRANDFATHERED_MI300X_VM_PRICE = '$1.99/GPU/hr';
export const MI300X_BARE_METAL_PRICE = `$${(MI300X_BARE_METAL_CENTS / 100).toFixed(2)}/GPU/hr`;
export const MI300X_BARE_METAL_TERMS = `${MI300X_MINIMUM_HOURS}-hour minimum for all 8 GPUs.`;
