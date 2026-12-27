export function dimension(value: unknown, max: number): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= max;
}
