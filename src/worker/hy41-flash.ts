import { templateSetup } from '@/worker/template-setup.ts';

const LOADER = 'a8a0566cc6225723bf522cc023754ee02259dda3';
const MODEL = 'vllm/models/hy_v4_flash/common/model.py';

// Append only the two loader lines from vLLM #77374 to the template's manifests.
export const HY41_SETUP = templateSetup({
	directory: 'hy4-flash-bf16',
	files: [
		'install.sh',
		'prs.txt',
		'vllm-needed.files',
		'vllm-needed.parts',
		'vllm-opt.files',
		'vllm-opt.parts',
	],
	append: {
		'prs.txt': `${LOADER} vllm-project/vllm#77374\n`,
		'vllm-needed.parts': `get 48a69fcec8b2d757e547252c03cd206fb0128e3f250b66c3c87ac815d6e2a66f ${LOADER} ${MODEL}
file 253fee05ccefd99d75578810a2b6d3eea0451667c5f258c1ce3d0c3f94784805 ${MODEL}
image 1 361
${LOADER} 379 380
image 362 381
`,
	},
	sha256: 'b372360025c4ebc50ff0389a9822ab728092dd531907bb75246c4fcd17bc5f7c',
	argument: '1',
	markers: ['/.hotaisle-vllm-needed', '/.hotaisle-vllm-opt'],
});
