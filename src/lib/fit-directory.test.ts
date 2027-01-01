import { describe, expect, test } from 'bun:test';
import { MODEL_CHOICES } from '@/lib/fit-directory.ts';

describe('Model directory', () => {
	test('distinguishes publisher collisions without renaming unrelated quantizations', () => {
		const label = (checkpoint: string) =>
			MODEL_CHOICES.find((choice) => choice.checkpoint === checkpoint)?.label;
		expect(label('zai-org/GLM-4.6-FP8')).toBe('GLM-4.6-FP8');
		expect(label('RedHatAI/GLM-4.6-FP8')).toBe('RedHatAI/GLM-4.6-FP8');
		expect(label('RedHatAI/GLM-4.6-FP8-dynamic')).toBe('GLM-4.6-FP8-dynamic');
		expect(label('RedHatAI/GLM-5.2-FP8')).toStartWith('RedHatAI/GLM-5.2-FP8');
		expect(label('tencent-community/WeVisOne-VL-4B')).toStartWith('tencent-community/');
	});

	test('keeps separate links and BF16 labels for the two Granite configurations', () => {
		const model = 'granite-3.1-1b-a400m-instruct';
		const choices = MODEL_CHOICES.filter(
			({ checkpoint }) => checkpoint === `ibm-granite/${model}`
		);
		expect(choices).toMatchObject([
			{
				id: `vllm-ibm-granite-${model}-default_generic`,
				label: `${model} · Default`,
				detail: 'vLLM Default · BF16',
			},
			{
				id: `vllm-ibm-granite-${model}-mps_bf16_generic`,
				label: `${model} · MPS BF16`,
				detail: 'vLLM MPS BF16',
			},
		]);
	});
});
