/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ModelDirectory } from '@/components/ModelDirectory.tsx';
import { MODEL_SEARCH_PAGES } from '@/lib/fit-catalog.ts';
import type { ModelDirectoryEntry } from '@/lib/fit-directory.ts';
import { MODEL_CHOICES, MODEL_DIRECTORY } from '@/lib/fit-directory.ts';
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
				tested,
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
	{ ...guide('Qwen4-35B-A3B'), featured: true },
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
const directory = renderToStaticMarkup(createElement(ModelDirectory, { entries }));

function links(root: Element) {
	return Array.from(root.querySelectorAll('li:not([hidden]) a'), (link) =>
		link.getAttribute('href')
	);
}

describe('MI300X model directory', () => {
	test('exposes every indexed guide and live variant as a link before JavaScript runs', async () => {
		const window = new Window();
		try {
			const doc = window.document as unknown as Document;
			doc.body.innerHTML = renderToStaticMarkup(
				createElement(ModelDirectory, { entries: MODEL_DIRECTORY })
			);
			const urls = Array.from(doc.querySelectorAll('details a'), (link) =>
				link.getAttribute('href')
			);
			expect(urls.sort()).toEqual(MODEL_SEARCH_PAGES.map(({ url }) => url).sort());
			const liveIds = new Set(
				MODEL_CHOICES.filter((choice) => choice.live).map(({ id }) => id)
			);
			for (const url of urls) {
				if (url?.includes('?model=')) {
					expect(liveIds.has(url.split('?model=')[1])).toBe(true);
				}
			}
			const recent = doc.querySelectorAll('[data-recent-models] li');
			const checkpoints = Array.from(recent, (item) => item.getAttribute('data-checkpoint'));
			expect(new Set(checkpoints).size).toBe(checkpoints.length);
			const dates = Array.from(recent, (item) => item.querySelector('time')?.dateTime);
			const releases = new Map(
				MODEL_DIRECTORY.map(({ checkpoint, released }) => [checkpoint, released])
			);
			const newest = Array.from(releases.values()).sort().reverse();
			expect(dates[0]).toBe(newest[0]);
			expect(dates).toEqual(newest.slice(0, dates.length));
			const choices = (checkpoint: string) =>
				doc.querySelectorAll(
					`details [data-checkpoint="${checkpoint}"] [data-model-choice]`
				);
			for (const checkpoint of [
				'Qwen/Qwen4-35B-A3B',
				'Qwen/Qwen3-30B-A3B',
				'tencent/Hy4.1-flash',
			]) {
				const tested = Array.from(choices(checkpoint)).filter((choice) =>
					choice.textContent?.includes('Tested')
				);
				expect(tested).toHaveLength(1);
				expect(tested[0].textContent).toContain('vLLM');
			}
			const [standard, optimized] = doc.querySelectorAll(
				'details a[href="/will-it-fit/deepseek-r1-0528"] [data-model-choice]'
			);
			expect(standard.textContent).toContain('SGLang');
			expect(standard.textContent).not.toContain('Tested');
			expect(optimized.textContent).toContain('SGLang AITER');
			expect(optimized.textContent).toContain('Tested');
		} finally {
			await window.happyDOM.close();
		}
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
