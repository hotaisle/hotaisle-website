export const PENANCE_ALIAS = 'DeepSeek-V4.1-Flash-1214-DERISKED-Penance';
export const PENANCE_MODEL = `soumyarupsarkar/${PENANCE_ALIAS}` as const;
export const PENANCE_BASE = 'Blackfrost-Research/DeepSeek-V4.1-Flash-1214-DERISKED-FP8';
export const PENANCE_LAUNCHER = '/assets/will-it-fit/penance-0b5b3256-c9a77e2b.py';
export const PENANCE_SHA256 = 'c9a77e2b952900f6d0fbbb7a6946efa4f29f45f5169719084051a254b1b0b452';
const MODEL_ID = PENANCE_MODEL.toLowerCase();
const BASE_BYTES = 510_296_713_344;
const ADAPTER_BYTES = 95_051_736;

export function isPenance(id: string) {
	return id.toLowerCase() === MODEL_ID;
}

// The launcher verifies these 48 base shards and one adapter, not the whole Hub repos.
export function penanceSnapshot(revision: string, baseRevision: string) {
	if (
		revision !== '0b5b32567a62bcf755906af3f7cfb772323ecfef' ||
		baseRevision !== '492de51351f7e1c579df7a09a947a4c27e98e1e3'
	) {
		throw new Error('Unreviewed Penance adapter or Blackfrost base revision');
	}
	return { revision, weightBytes: BASE_BYTES + ADAPTER_BYTES };
}
