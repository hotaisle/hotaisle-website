/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ModelDirectory } from '@/components/ModelDirectory.tsx';
import { MODEL_SEARCH_PAGES } from '@/lib/fit-catalog.ts';
import type { ModelDirectoryEntry } from '@/lib/fit-directory.ts';
import { groupDirectory, MODEL_CHOICES, MODEL_DIRECTORY } from '@/lib/fit-directory.ts';
import { initializeModelDirectory } from '@/scripts/model-directory.ts';

function guide(name: string, tested = false): ModelDirectoryEntry {
	const checkpoint = `Qwen/${name}`;
	return {
		checkpoint,
		choices: [
			{ checkpoint, detail: 'Memory estimate', id: name, label: name, value: checkpoint },
			{
				checkpoint,
				detail: 'SGLang',
				id: `sglang-${name}`,
				label: name,
				testedAt: tested ? '2026-12-27T05:28:54Z' : undefined,
				testedVersion: tested ? '0.5.22' : undefined,
				value: `https://docs.sglang.io/${name}`,
			},
		],
		featured: false,
		live: false,
		name,
		released: '',
		url: `/will-it-fit/${name}`,
	};
}

const entries: ModelDirectoryEntry[] = [
	{ ...guide('Qwen4-35B-A3B', true), featured: true },
	guide('Qwen3Guard-Gen-8B'),
	guide('Qwen3-14B'),
	guide('Qwen3-Coder-30B-A3B'),
	guide('Qwen3-8B'),
	guide('Qwen3.6-27B', true),
	{
		checkpoint: 'RedHatAI/Qwen3.6-27B',
		choices: [
			{
				checkpoint: 'RedHatAI/Qwen3.6-27B',
				detail: 'vLLM',
				id: 'redhat-qwen-fp8',
				label: 'Qwen3.6-27B · FP8',
				live: true,
				value: 'https://recipes.vllm.ai/RedHatAI/Qwen3.6-27B',
			},
		],
		featured: false,
		live: true,
		name: 'Qwen3.6-27B · FP8',
		released: '',
		url: '/will-it-fit?model=redhat-qwen-fp8',
	},
];
const directory = renderToStaticMarkup(createElement(ModelDirectory, groupDirectory(entries)));

function links(root: Element) {
	return Array.from(root.querySelectorAll('li:not([hidden]) > a:first-child'), (link) =>
		link.getAttribute('href')
	);
}

describe('MI300X model directory', () => {
	test('counts the default or filtered recipe opened from a search result heading', async () => {
		const window = new Window({ url: 'https://hotaisle.xyz/will-it-fit' });
		try {
			const doc = window.document as unknown as Document;
			const guides = MODEL_DIRECTORY.entries.filter(
				({ checkpoint }) => checkpoint === 'deepseek-ai/DeepSeek-R1-0528'
			);
			doc.body.innerHTML = renderToStaticMarkup(
				createElement(ModelDirectory, groupDirectory(guides))
			);
			const ids: string[] = [];
			initializeModelDirectory(doc, (id) => ids.push(id));
			const [input] = doc.querySelectorAll<HTMLInputElement>('search input');
			const [heading] = doc.querySelectorAll<HTMLElement>('details [data-guide] h4');
			doc.addEventListener('click', (event) => event.preventDefault());
			heading.click();
			expect(ids).toEqual([]);
			input.value = 'DeepSeek R1';
			input.dispatchEvent(new window.Event('input') as unknown as Event);
			heading.click();
			expect(ids).toEqual(['sglang-deepseek-r1-0528']);
			input.value = 'AITER';
			input.dispatchEvent(new window.Event('input') as unknown as Event);
			heading.click();
			expect(ids).toEqual(['sglang-deepseek-r1-0528', 'sglang-deepseek-r1-0528-aiter']);
		} finally {
			await window.happyDOM.close();
		}
	});
	test('exposes every indexed guide and live variant as a link before JavaScript runs', async () => {
		const window = new Window();
		try {
			const doc = window.document as unknown as Document;
			const catalog = createElement(ModelDirectory, MODEL_DIRECTORY);
			doc.body.innerHTML = renderToStaticMarkup(catalog);
			const urls = Array.from(doc.querySelectorAll('details li > a:first-child'), (link) =>
				link.getAttribute('href')
			);
			expect(urls.sort()).toEqual(MODEL_SEARCH_PAGES.map(({ url }) => url).sort());
			const lookupIds = new Set(
				MODEL_CHOICES.filter((choice) => choice.live || choice.lookup).map(({ id }) => id)
			);
			for (const url of urls) {
				if (url?.includes('?model=')) {
					expect(lookupIds.has(url.split('?model=')[1])).toBe(true);
				}
			}
			const recent = doc.querySelectorAll('[data-recent-models] li');
			const checkpoints = Array.from(recent, (item) => item.getAttribute('data-checkpoint'));
			expect(new Set(checkpoints).size).toBe(checkpoints.length);
			const dates = Array.from(recent, (item) => item.querySelector('time')?.dateTime);
			const releases = new Map(
				MODEL_DIRECTORY.entries.map(({ checkpoint, released }) => [checkpoint, released])
			);
			const newest = Array.from(releases.values()).sort().reverse();
			expect(dates[0]).toBe(newest[0]);
			expect(dates).toEqual(newest.slice(0, dates.length));
			const choices = (checkpoint: string) =>
				doc.querySelectorAll(
					`details [data-checkpoint="${checkpoint}"] [data-model-choice]`
				);
			for (const [checkpoint, version] of [
				['inclusionAI/Ling-3.3-flash', '0.36.0rc1.dev901+g145e89dc1'],
				['PrimeIntellect/INTELLECT-4', '0.36.0rc1.dev901+g145e89dc1'],
				['deepseek-ai/DeepSeek-V4.1-Flash-1214', '0.36.0rc1.dev901+g145e89dc1'],
				['Qwen/Qwen4-35B-A3B', '0.36.0rc1.dev879+g20a55dfe0'],
				['Qwen/Qwen3-30B-A3B', '0.36.0rc1.dev217+g124544149'],
				['tencent/Hy4.1-flash', '0.36.0rc1.dev217+g124544149 (patched)'],
			]) {
				const tested = Array.from(choices(checkpoint)).filter((choice) =>
					choice.textContent?.includes('Tested')
				);
				expect(tested).toHaveLength(1);
				expect(tested[0].textContent).toContain('vLLM');
				expect(tested[0].textContent).toContain(`Tested: ${version}`);
			}
			for (const [checkpoint, precision] of [
				['inclusionAI/Ling-3.3-flash', 'FP8'],
				['PrimeIntellect/INTELLECT-4', 'MXFP8'],
				['deepseek-ai/DeepSeek-V4.1-Flash-1214', 'FP8'],
				['tencent/Hy4.1-flash', 'BF16'],
			]) {
				expect(choices(checkpoint)[0].textContent).toContain(`vLLM · ${precision}`);
			}
			const [vllm, sglang] = choices('zai-org/GLM-5.4-FP8');
			expect(vllm.textContent).toContain('Tested: 0.34.1rc1.dev316+gd2bc78fe4 (patched)');
			expect(sglang.textContent).toContain('Tested: 1.0.1.dev20261223 (patched)');
			expect(vllm.querySelector('.fit-tested')?.getAttribute('data-tested-at')).toBe(
				'2026-12-27T08:20:28Z'
			);
			expect(sglang.querySelector('.fit-tested')?.getAttribute('data-tested-at')).toBe(
				'2026-12-27T07:45:41Z'
			);
			expect(doc.querySelector('[data-checkpoint="GensPI/Vidu-S3"]')).toBeNull();
			const [estimate, cookbook] = choices('meta-llama/Llama-3.3-70B-Instruct');
			expect(estimate.textContent).toContain('Tool calling with omp');
			expect(cookbook.textContent).toContain('Tool calling enabled');
			const [live] = choices('arcee-ai/Trinity-Large-Thinking');
			expect(live.textContent).toContain('Tool calling enabled');
			const [standard, optimized, replay, promoted] = choices('deepseek-ai/DeepSeek-R1-0528');
			const deepSeekURL = '/will-it-fit/deepseek-r1-0528';
			expect(standard.getAttribute('href')).toBe(deepSeekURL);
			for (const variant of [optimized, replay, promoted]) {
				expect(variant.getAttribute('href')).toBe(
					`${deepSeekURL}?model=${variant.getAttribute('data-model-choice')}`
				);
			}
			expect(standard.textContent).toContain('SGLang');
			expect(standard.textContent).toContain('Tested: 1.0.1');
			expect(optimized.textContent).toContain('SGLang AITER');
			expect(optimized.textContent).toContain('Tested: 17c0bb6bf (patched)');
			expect(replay.textContent).toContain('Tested: 0.5.22');
			expect(promoted.textContent).toContain('vLLM');
			expect(promoted.getAttribute('data-model-choice')).toBe(
				'vllm-deepseek-ai-deepseek-r1-r1_0528'
			);
			const coder = 'Qwen/Qwen3-Coder-480B-A35B-Instruct';
			expect(choices(coder)[0].textContent).toContain('vLLM');
			expect(choices(`${coder}-FP8`)[0].textContent).toContain('SGLang');
		} finally {
			await window.happyDOM.close();
		}
	});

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

	test('renders minor releases and specializations together, sorting sizes numerically within a generation', async () => {
		const window = new Window();
		try {
			const doc = window.document as unknown as Document;
			doc.body.innerHTML = directory;
			const [third, fourth] = doc.querySelectorAll('details');
			expect(third.querySelector('summary')?.textContent).toContain('Qwen3');
			expect(links(third)).toEqual([
				'/will-it-fit/Qwen3-8B',
				'/will-it-fit/Qwen3-14B',
				'/will-it-fit/Qwen3-Coder-30B-A3B',
				'/will-it-fit/Qwen3.6-27B',
				'/will-it-fit?model=redhat-qwen-fp8',
				'/will-it-fit/Qwen3Guard-Gen-8B',
			]);
			expect(fourth.querySelector('summary')?.textContent).toContain('Qwen4');
			expect(links(fourth)).toEqual(['/will-it-fit/Qwen4-35B-A3B']);
		} finally {
			await window.happyDOM.close();
		}
	});

	test('reveals the chosen variant in both lists without replacing saved family preferences', async () => {
		const window = new Window({ url: 'https://hotaisle.xyz/will-it-fit' });
		try {
			const doc = window.document as unknown as Document;
			doc.body.innerHTML = directory;
			const select = initializeModelDirectory(doc);
			const [third, fourth] = doc.querySelectorAll('details');
			const current = () =>
				Array.from(doc.querySelectorAll('[aria-current="true"]'), (choice) =>
					choice.closest('a')?.getAttribute('href')
				);
			third.querySelector('summary')?.click();
			select?.('sglang-Qwen4-35B-A3B');
			const variant = '/will-it-fit/Qwen4-35B-A3B?model=sglang-Qwen4-35B-A3B';
			expect(current()).toEqual([variant, variant]);
			expect(fourth.open).toBe(true);

			const [sort] = doc.querySelectorAll('select');
			sort.value = 'tested';
			sort.dispatchEvent(new window.Event('change') as unknown as Event);
			select?.('redhat-qwen-fp8');
			expect(current()).toEqual(['/will-it-fit?model=redhat-qwen-fp8']);
			sort.value = 'family';
			sort.dispatchEvent(new window.Event('change') as unknown as Event);
			expect(fourth.open).toBe(false);
			expect(links(fourth)).toEqual(['/will-it-fit/Qwen4-35B-A3B']);
			const [recent] = doc.querySelectorAll('section');
			expect(links(recent)).toEqual(['/will-it-fit/Qwen4-35B-A3B']);

			select?.('custom');
			expect(current()).toEqual([]);
			expect(third.open).toBe(true);
			select?.('Qwen4-35B-A3B');
			doc.body.innerHTML = directory;
			initializeModelDirectory(doc);
			const [savedThird, savedFourth] = doc.querySelectorAll('details');
			expect(savedThird.open).toBe(true);
			expect(savedFourth.open).toBe(false);
		} finally {
			await window.happyDOM.close();
		}
	});

	test('remembers opened and closed families across visits without saving search results', async () => {
		const window = new Window();
		try {
			const doc = window.document as unknown as Document;
			const visit = () => {
				doc.body.innerHTML = directory;
				initializeModelDirectory(doc);
				return doc.querySelectorAll('details');
			};
			for (const family of visit()) {
				family.querySelector('summary')?.click();
			}
			const [third, fourth] = visit();
			expect(third.open).toBe(true);
			expect(fourth.open).toBe(true);
			third.querySelector('summary')?.click();
			const [input] = doc.querySelectorAll('input');
			input.value = 'qwen3';
			input.dispatchEvent(new window.Event('input') as unknown as Event);
			expect(third.open).toBe(true);
			expect(fourth.open).toBe(false);

			const [nextThird, nextFourth] = visit();
			expect(nextThird.open).toBe(false);
			expect(nextFourth.open).toBe(true);
			nextFourth.querySelector('summary')?.click();
			expect([...visit()].some((family) => family.open)).toBe(false);
		} finally {
			await window.happyDOM.close();
		}
	});

	test('keeps family browsing and search usable when storage is blocked', async () => {
		const window = new Window();
		try {
			Object.defineProperty(window, 'localStorage', {
				get() {
					throw new Error('Storage blocked');
				},
			});
			const doc = window.document as unknown as Document;
			doc.body.innerHTML = directory;
			initializeModelDirectory(doc);
			const [third, fourth] = doc.querySelectorAll('details');
			fourth.querySelector('summary')?.click();
			const [input] = doc.querySelectorAll('input');
			input.value = 'qwen3';
			input.dispatchEvent(new window.Event('input') as unknown as Event);
			expect(third.open).toBe(true);
			doc.querySelector('button')?.click();
			expect(third.open).toBe(false);
			expect(fourth.open).toBe(true);
		} finally {
			await window.happyDOM.close();
		}
	});

	test('sorts across families by the matching configuration and restores the original guides', async () => {
		const window = new Window();
		try {
			const doc = window.document as unknown as Document;
			doc.body.innerHTML = directory;
			initializeModelDirectory(doc);
			const [third, fourth] = doc.querySelectorAll('details');
			const [input] = doc.querySelectorAll('input');
			const [sort] = doc.querySelectorAll('select');
			const [list] = doc.querySelectorAll<HTMLElement>('[data-sorted-models]');
			const [recent] = doc.querySelectorAll<HTMLElement>('[data-recent-models]');
			const originals = [...doc.querySelectorAll('details a')];
			const originalLinks = [...links(third), ...links(fourth)];
			const changeSort = (value: string) => {
				sort.focus();
				sort.value = value;
				sort.dispatchEvent(new window.Event('change') as unknown as Event);
			};
			fourth.open = true;
			changeSort('tested');
			expect(doc.activeElement).toBe(sort);
			expect(recent.hidden).toBe(true);
			expect(list.hidden).toBe(false);
			expect(doc.querySelector('output')?.textContent).toBe('Tested first');
			const tested = [
				'/will-it-fit/Qwen3.6-27B?model=sglang-Qwen3.6-27B',
				'/will-it-fit/Qwen4-35B-A3B?model=sglang-Qwen4-35B-A3B',
			];
			expect(links(list)).toEqual([
				...tested,
				'/will-it-fit/Qwen3-8B',
				'/will-it-fit/Qwen3-14B',
				'/will-it-fit/Qwen3-Coder-30B-A3B',
				'/will-it-fit?model=redhat-qwen-fp8',
				'/will-it-fit/Qwen3Guard-Gen-8B',
			]);
			input.value = 'qwen3.6 memory estimate';
			input.dispatchEvent(new window.Event('input') as unknown as Event);
			expect(links(list)).toEqual(['/will-it-fit/Qwen3.6-27B']);
			expect(doc.querySelector('output')?.textContent).toBe('1 search result · Tested first');
			input.value = 'tested memory estimate';
			input.dispatchEvent(new window.Event('input') as unknown as Event);
			expect(links(list)).toEqual([]);
			expect(doc.querySelector('output')?.textContent).toBe(
				'0 search results · Tested first'
			);
			doc.querySelector('button')?.click();
			expect(links(list).slice(0, 2)).toEqual(tested);
			expect(doc.activeElement).toBe(input);
			changeSort('family');
			expect(list.hidden).toBe(true);
			expect(recent.hidden).toBe(false);
			expect(third.open).toBe(false);
			expect(fourth.open).toBe(true);
			expect([...links(third), ...links(fourth)]).toEqual(originalLinks);
			for (const [index, link] of doc.querySelectorAll('details a').entries()) {
				expect(link).toBe(originals[index]);
			}
		} finally {
			await window.happyDOM.close();
		}
	});

	test('distinguishes quantizations within a shared GGUF repo from the model and adapter', async () => {
		const window = new Window();
		try {
			const doc = window.document as unknown as Document;
			const model = 'OpenUncensored/Qwen4-35B-A3B-Uncensored';
			const variants = MODEL_DIRECTORY.entries.filter(({ checkpoint }) =>
				checkpoint.startsWith(model)
			);
			doc.body.innerHTML = renderToStaticMarkup(
				createElement(ModelDirectory, groupDirectory(variants))
			);
			initializeModelDirectory(doc);
			const [input] = doc.querySelectorAll('input');
			const search = (query: string) => {
				input.value = query;
				input.dispatchEvent(new window.Event('input') as unknown as Event);
				const visible = doc.querySelectorAll<HTMLElement>(
					'details:not([hidden]) [data-checkpoint]:not([hidden])'
				);
				return Array.from(visible, (item) => item.dataset.checkpoint).sort();
			};
			const repo = `${model}-GGUF`;
			expect(search(repo)).toEqual([`${repo}-Q4_K_M`, `${repo}-Q6_K`, `${repo}-Q8_0`]);
			expect(search(`${repo} Q6_K`)).toEqual([`${repo}-Q6_K`]);
			expect(search(`${repo} Q6_K llama.cpp`)).toEqual([`${repo}-Q6_K`]);
			expect(search(`${repo} vLLM`)).toEqual([]);
			expect(search(`${model} vLLM BF16`)).toEqual([model]);
			expect(search(`${model}-LoRA tested`)).toEqual([]);
		} finally {
			await window.happyDOM.close();
		}
	});

	test('matches each canonical GGUF repository only to its runnable guide', async () => {
		const window = new Window();
		try {
			const doc = window.document as unknown as Document;
			const step = MODEL_DIRECTORY.entries.filter(({ checkpoint }) =>
				checkpoint.startsWith('stepfun-ai/Step-3.5-Flash-INT')
			);
			doc.body.innerHTML = renderToStaticMarkup(
				createElement(ModelDirectory, groupDirectory(step))
			);
			initializeModelDirectory(doc);
			const [input] = doc.querySelectorAll('input');
			for (const [query, expected] of [
				['stepfun-ai/Step-3.5-Flash-GGUF-Q4_K_S', ['/will-it-fit/step-3-5-flash-int4']],
				['stepfun-ai/Step-3.5-Flash-GGUF-Q8_0', ['/will-it-fit/step-3-5-flash-int8']],
				['Step Q4_K_S vLLM', []],
				['Step Q8_0 INT4', []],
			] as const) {
				input.value = query;
				input.dispatchEvent(new window.Event('input') as unknown as Event);
				const groups = doc.querySelectorAll('details:not([hidden])');
				expect(Array.from(groups).flatMap(links)).toEqual([...expected]);
			}
		} finally {
			await window.happyDOM.close();
		}
	});

	test('filters across publishers, labels and engines, then restores browsing after no matches', async () => {
		const window = new Window();
		try {
			const doc = window.document as unknown as Document;
			doc.body.innerHTML = directory;
			initializeModelDirectory(doc);
			const [third, fourth] = doc.querySelectorAll('details');
			const [recent] = doc.querySelectorAll('section');
			const [input] = doc.querySelectorAll('input');
			const status = doc.querySelector('output');
			const search = (value: string) => {
				input.value = value;
				input.dispatchEvent(new window.Event('input') as unknown as Event);
			};
			fourth.open = true;
			search('sglang');
			expect(status?.textContent).toBe('6 search results');
			search('redhatai/qwen3.6-27b fp8 VLLM');
			expect(status?.textContent).toBe('1 search result');
			expect(recent.hidden).toBe(true);
			expect(third.open).toBe(true);
			expect(links(third)).toEqual(['/will-it-fit?model=redhat-qwen-fp8']);
			expect(fourth.hidden).toBe(true);
			search('qwen3.6 sglang tested');
			expect(links(third)).toEqual(['/will-it-fit/Qwen3.6-27B?model=sglang-Qwen3.6-27B']);
			search('tested memory estimate');
			expect(doc.querySelector('details:not([hidden])')).toBeNull();
			search('tested vllm');
			expect(doc.querySelector('details:not([hidden])')).toBeNull();
			search('qwen3.6 memory estimate');
			expect(links(third)).toEqual(['/will-it-fit/Qwen3.6-27B']);
			search('redhatai sglang');
			expect(doc.querySelector('details:not([hidden])')).toBeNull();
			expect(status?.textContent).toBe('0 search results');
			doc.querySelector('button')?.click();
			expect(status?.textContent).toBe('Browse by family');
			expect(recent.hidden).toBe(false);
			expect(third.hidden).toBe(false);
			expect(third.open).toBe(false);
			expect(fourth.open).toBe(true);
			expect(links(fourth)).toEqual(['/will-it-fit/Qwen4-35B-A3B']);
		} finally {
			await window.happyDOM.close();
		}
	});
});
