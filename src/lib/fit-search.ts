const SEPARATORS = /[^a-z0-9]+/gu;
const WORD_BREAK = /\s+/u;
const MODEL_PREFIX = /^(?:NVIDIA-|vllm-)/u;
const GENERATION = /^(?:Qwen|LFM|Hy|Ling-|Llama-|GLM-|Kimi-K|MiniMax-[HM]|DeepSeek-[RV])\d+/u;
const COMPOUND_NAME =
	/^(?:DeepSeek-OCR|Qwen-Image|K2-Horizon|gpt-oss|stable-diffusion|stable-audio)/u;
const NAME_SEPARATOR = /[.-]/u;
const FAMILY_LABELS: Record<string, string> = {
	FastPAN2: 'PAN2',
	gemma: 'Gemma',
	granite: 'Granite',
	HunyuanOCR: 'Hunyuan',
	jina: 'Jina',
	translategemma: 'TranslateGemma',
};

export function modelFamily({ checkpoint }: { checkpoint: string }) {
	// Group by the model, not the publisher of a quantized checkpoint. A generation
	// includes minor releases and specializations like Qwen3.8 and Qwen3Guard.
	const [, model] = checkpoint.split('/');
	const name = model.replace(MODEL_PREFIX, '');
	const family =
		GENERATION.exec(name)?.[0] ??
		COMPOUND_NAME.exec(name)?.[0] ??
		name.split(NAME_SEPARATOR, 1)[0];
	return FAMILY_LABELS[family] ?? family;
}

// Hub IDs, friendly recipe names and search queries use different punctuation.
export function modelSearchText(value: string) {
	return value.toLowerCase().replace(SEPARATORS, '');
}

export function modelSearchTerms(query: string) {
	return query.split(WORD_BREAK).map(modelSearchText).filter(Boolean);
}

export function matchesModel(text: string, terms: readonly string[]) {
	return terms.every((term) => text.includes(term));
}

// Keep keyboard, screen reader and visual order identical without replacing links or options.
export function orderModels(list: HTMLElement, ...groups: Iterable<Element>[]) {
	let next = list.firstElementChild;
	for (const group of groups) {
		for (const item of group) {
			if (item === next) {
				next = next.nextElementSibling;
			} else if (list.moveBefore) {
				list.moveBefore(item, next);
			} else {
				list.insertBefore(item, next);
			}
		}
	}
}
