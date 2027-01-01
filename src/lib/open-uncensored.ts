import { QWEN_GGUF } from '@/lib/step-gguf.ts';

// These are independently published checkpoints, not aliases for their base models.
// A LoRA repository contains the adapter only, even when its name matches a full release.
interface Publication {
	adapterBase?: string;
	checkpoint: string;
	license: string;
	precision?: string;
	terms?: {
		file: 'LICENSE' | 'LICENSE.md';
		notice: string;
		adapterUsesBaseLicense?: boolean;
	};
}

const publications = new Map<string, Publication>();

function publish(
	name: string,
	precision: string,
	license: string,
	adapterBase?: string,
	terms?: Publication['terms']
) {
	const checkpoint = `OpenUncensored/${name}-Uncensored`;
	publications.set(checkpoint.toLowerCase(), { checkpoint, precision, license, terms });
	if (adapterBase) {
		const adapter = `${checkpoint}-LoRA`;
		publications.set(adapter.toLowerCase(), {
			checkpoint: adapter,
			adapterBase,
			license,
			terms,
		});
	}
}

publish('DeepSeek-V4.1-Flash-1017', 'FP8', 'MIT');
publish('DeepSeek-V4.1-Flash-1214', 'FP8', 'MIT');
publish('Ergo', 'MXFP4', 'Amazon Ergo Open-Weights License', 'Amazon-FMR/Ergo', {
	file: 'LICENSE.md',
	adapterUsesBaseLicense: true,
	notice: 'Check Amazon’s acceptable use policy and its separate agreement requirement for model-as-a-service providers above $20 million in aggregate gross revenue over 12 months.',
});
publish('GLM-5.4', 'MXFP8', 'GLM-5.4 License', undefined, {
	file: 'LICENSE',
	notice: 'Model-as-a-service providers above $10 billion in aggregate revenue over 12 months must pass Z.AI’s security review before commercial use.',
});
publish('Inkling-2-Mini', 'NVFP4 / MXFP8', 'Apache 2.0', 'thinkingmachines/Inkling-2-Mini');
publish('Inkling-2-Small', 'MXFP8', 'Apache 2.0');
publish('Ling-3.2-flash', 'FP8', 'MIT');
publish('Muse-Glimmer-1.5-30B', 'BF16', 'Apache 2.0');
publish(
	'NemoChonk-Nano-95B-A7B',
	'MXFP4 / FP8',
	'Mistral 5 Ecosystem Open-Weight License',
	'mistralai/NemoChonk-Nano-95B-A7B-Preview',
	{
		file: 'LICENSE.md',
		notice: 'Model-as-a-service providers and organizations above $1 billion in aggregate revenue over 12 months need a separate license. Check the exceptions for temporary internal evaluation and Mistral products.',
	}
);
publish('Qwen4-35B-A3B', 'BF16', 'Apache 2.0', 'Qwen/Qwen4-35B-A3B');
publish('Realtime1-Mini-Thinker', 'BF16', 'Fish Audio Community License 1.1', undefined, {
	file: 'LICENSE',
	notice: 'Hosted services require a separate written license. Commercial use is subject to a $500,000 annual revenue threshold, including affiliates.',
});

for (const { checkpoint, precision } of QWEN_GGUF) {
	publications.set(checkpoint.toLowerCase(), {
		checkpoint,
		license: 'Apache 2.0',
		precision: `GGUF ${precision}`,
	});
}

export const OPEN_UNCENSORED = Array.from(publications.values());

export function openUncensoredModel(id: string) {
	return publications.get(id.toLowerCase());
}

export function adapterNotice(base: string) {
	return `This LoRA adapter requires ${base}. It is not a standalone model. The adapter size alone cannot tell you how much GPU memory you need.`;
}
