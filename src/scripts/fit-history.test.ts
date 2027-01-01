/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { Window as TestWindow } from 'happy-dom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RecipeHistory, RecipeTabs } from '@/components/RecipeHistory.tsx';
import type { ModelChoice } from '@/lib/fit-directory.ts';
import type { FitHistory, HistoryEvent, StreamingPoint } from '@/lib/fit-history.ts';
import { setupRecipeHistory } from '@/scripts/fit-history.ts';

const recipe: ModelChoice = {
	id: 'llama-cpp-step-3-5-flash-int4',
	checkpoint: 'stepfun-ai/Step-3.5-Flash-INT4',
	label: 'Step 3.5 Flash',
	detail: 'llama.cpp',
	value: 'https://huggingface.co/stepfun-ai/Step-3.5-Flash-GGUF-Q4_K_S',
};
const blocked: ModelChoice = {
	...recipe,
	blocked: true,
	id: 'vllm-stepfun-ai-step-3.5-flash-int4',
	value: 'https://recipes.vllm.ai/stepfun-ai/Step-3.5-Flash?hardware=mi300x&variant=int4',
	detail: 'vLLM',
};
const history = ({ id, checkpoint, detail, blocked: unavailable }: ModelChoice): FitHistory => ({
	selection: id,
	checkpoint,
	comparisons: ['No controlled results.'],
	events: [
		{
			checkpoint,
			at: '2026-12-27T21:28:12Z',
			kind: 'historical',
			engine: detail,
			revision: '1234',
			status: unavailable ? 'unavailable' : 'passed',
			detail: unavailable ? 'No launch.' : 'Changed <b>GPU count</b>',
			throughput: unavailable
				? undefined
				: [
						[1, '101.10'],
						[4, '215.00'],
						[24, '1,024.98'],
					],
		},
	],
});

const localTime = (iso: string) =>
	new Date(iso).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'medium' });

function fixture(suffix = '') {
	const site = new TestWindow({ url: `https://hotaisle.xyz/will-it-fit${suffix}` });
	const doc = site.document as unknown as Document;
	doc.body.innerHTML = `<div id="fit-workspace">
		${renderToStaticMarkup(createElement(RecipeTabs))}
		<div id="fit-output"><input aria-label="Context" value="16384"></div>
		${renderToStaticMarkup(createElement(RecipeHistory))}
	</div>`;
	const pending: { url: string; signal: AbortSignal; resolve: (response: Response) => void }[] =
		[];
	Object.assign(site, {
		fetch: (url: string, { signal }: { signal: AbortSignal }) => {
			const { promise, resolve } = Promise.withResolvers<Response>();
			pending.push({ url, signal, resolve });
			return promise;
		},
	});
	const show = setupRecipeHistory(doc, site as unknown as Window);
	const panel = doc.querySelector<HTMLElement>('#fit-history');
	const overview = doc.querySelector<HTMLElement>('#fit-output');
	const historyTab = doc.querySelector<HTMLButtonElement>('#fit-history-tab');
	const overviewTab = doc.querySelector<HTMLButtonElement>('#fit-overview-tab');
	const retry = doc.querySelector<HTMLButtonElement>('#fit-history-retry');
	if (!(panel && overview && historyTab && overviewTab && retry)) {
		throw new Error('Missing history view');
	}
	const toggle = async () => {
		const tab = panel.hidden ? historyTab : overviewTab;
		tab.click();
		await site.happyDOM.waitUntilComplete();
	};
	const reply = async (index: number, data: FitHistory | Response) => {
		pending[index].resolve(data instanceof Response ? data : Response.json(data));
		await site.happyDOM.waitUntilComplete();
	};
	return {
		doc,
		panel,
		overview,
		historyTab,
		overviewTab,
		pending,
		retry,
		show,
		toggle,
		reply,
		site,
	};
}

describe('Recipe history view', () => {
	test('navigates tabs without fetching until activation or resetting the calculator', async () => {
		const {
			doc,
			show,
			toggle,
			reply,
			site,
			pending,
			panel,
			overview,
			historyTab,
			overviewTab,
		} = fixture(`?model=${recipe.id}&sequences=8#share`);
		try {
			const initial = site.location.href;
			const entries = site.history.length;
			show(recipe);
			const data = history(recipe);
			data.events[0].kind = 'experiment';
			data.events[0].latestExperiment = true;
			overviewTab.focus();
			site.document.activeElement?.dispatchEvent(
				new site.KeyboardEvent('keydown', { key: 'ArrowRight' })
			);
			expect(doc.activeElement).toBe(historyTab);
			expect(overviewTab.getAttribute('aria-selected')).toBe('true');
			expect(overview.hidden).toBe(false);
			expect(panel.hidden).toBe(true);
			expect(pending).toHaveLength(0);
			expect(site.location.href).toBe(initial);
			await toggle();
			expect(site.location.search).toBe(`?model=${recipe.id}&sequences=8&tab=history`);
			expect(site.location.hash).toBe('#share');
			await reply(0, data);
			expect(panel.hidden).toBe(false);
			expect(overview.hidden).toBe(true);
			expect(historyTab.getAttribute('aria-selected')).toBe('true');
			expect(panel.querySelector('li h4')?.textContent).toBe('Passed');
			expect(panel.querySelector('li')?.textContent).toContain('Experiment');
			expect(panel.querySelector('li')?.textContent).toContain('1,024.98');
			expect(doc.querySelector<HTMLElement>('#fit-workspace')?.hidden).toBe(false);
			expect(panel.querySelector('#fit-history-comparisons details')).toBeNull();
			expect(panel.querySelector('#fit-history-comparisons p')?.textContent).toBe(
				'No controlled results.'
			);
			await toggle();
			expect(panel.hidden).toBe(true);
			expect(overview.hidden).toBe(false);
			expect(site.location.href).toBe(initial);
			await toggle();
			expect(doc.querySelector('input')?.value).toBe('16384');
			expect(site.history.length).toBe(entries);
			expect(pending).toHaveLength(1);
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([
		{ label: 'shared revision', change: {}, shared: true },
		{ label: 'different revision', change: { revision: '5678' }, shared: false },
		{ label: 'different checkpoint', change: { checkpoint: 'other/model' }, shared: false },
	])('shows $label and all batch rates once, inline', async ({ change, shared }) => {
		const { panel, show, toggle, reply, site } = fixture();
		try {
			show(recipe);
			await toggle();
			const data = history(recipe);
			const [event] = data.events;
			data.events = [event, { ...event, ...change }, event];
			await reply(0, data);
			expect(panel.querySelector('#fit-history-revision')?.textContent).toBe(
				shared ? 'Revision: 1234' : ''
			);
			expect(panel.querySelectorAll('li table')).toHaveLength(3);
			expect(panel.querySelector('li details')).toBeNull();
			expect(panel.querySelectorAll('li h3')).toHaveLength(1);
			for (const [index, row] of panel.querySelectorAll('li').entries()) {
				const { checkpoint, revision } = data.events[index];
				expect(row.querySelector('tbody tr:last-child td')?.textContent).toBe('1,024.98');
				expect(row.textContent?.match(/1,024\.98/gu)).toHaveLength(1);
				if (shared) {
					expect(row.textContent).not.toContain(revision);
				} else {
					expect(row.textContent).toContain(`${checkpoint} · ${revision}`);
				}
			}
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([
		[
			recipe.checkpoint,
			'6930492fee9ffd6f13c2e665a94244c60d2d7d83',
			'https://huggingface.co/stepfun-ai/Step-3.5-Flash-GGUF-Q4_K_S/tree/',
		],
		[
			'reflection/Beam-1.0-501B-A23B',
			'26ffcbfd40e0167180348f80658bc36f33fe9b10',
			'https://huggingface.co/reflection/Beam-1.0-501B-A23B/tree/',
		],
		[
			'tencent-community/WeVisOne-VL-4B',
			'855d2a73ac0b929f668e6ac4f5deccc667aba99b',
			'https://modelscope.cn/models/tencent-community/WeVisOne-VL-4B/files?Revision=',
		],
		['Unknown checkpoint', 'a'.repeat(40), ''],
		['org/../redirect', 'b'.repeat(40), ''],
		['org/model', 'abcdef1', 'https://huggingface.co/org/model/tree/'],
		['org/model', 'c'.repeat(64), 'https://huggingface.co/org/model/tree/'],
		['org/model', 'Unpinned', ''],
		['org/model', 'g'.repeat(40), ''],
	])('links only a pinned source for %s at %s', async (checkpoint, revision, base) => {
		const { panel, show, toggle, reply, site } = fixture();
		try {
			const choice = { ...recipe, checkpoint };
			show(choice);
			await toggle();
			const data = history(choice);
			data.events[0].revision = revision;
			if (base.includes('modelscope.cn')) {
				data.events[0].modelScope = true;
			}
			await reply(0, data);
			const note = panel.querySelector('#fit-history-revision');
			expect(note?.textContent).toBe(`Revision: ${revision}`);
			const link = note?.querySelector('a');
			if (base) {
				expect(link?.href).toBe(`${base}${revision}`);
				expect(link?.rel).toBe('noopener');
			} else {
				expect(link).toBeNull();
			}
		} finally {
			await site.happyDOM.close();
		}
	});

	test('links abbreviated revision changes and comparisons to the full source of each checkpoint', async () => {
		const { panel, show, toggle, reply, site } = fixture();
		try {
			show(recipe);
			await toggle();
			const data = history(recipe);
			const [current] = data.events;
			current.revision = 'a'.repeat(40);
			const source = {
				checkpoint: 'org/previous',
				revision: 'b'.repeat(40),
				modelScope: true as const,
			};
			current.previousWeights = source;
			data.comparisons = [{ label: 'Two builds', source, gpu: '2 × MI300X' }];
			await reply(0, data);
			const previous = `https://modelscope.cn/models/org/previous/files?Revision=${source.revision}`;
			const links = panel.querySelectorAll<HTMLAnchorElement>('li a');
			expect(Array.from(links, (link) => link.href)).toEqual([
				previous,
				`${recipe.value}/tree/${current.revision}`,
			]);
			const match = panel.querySelector<HTMLAnchorElement>('#fit-history-comparisons a');
			expect(match?.href).toBe(previous);
			expect(match?.textContent).toBe(source.revision.slice(0, 10));
		} finally {
			await site.happyDOM.close();
		}
	});

	test('links each differing revision beside its measurement', async () => {
		const { panel, show, toggle, reply, site } = fixture();
		try {
			show(recipe);
			await toggle();
			const data = history(recipe);
			const hashes = ['a'.repeat(40), 'b'.repeat(40)];
			data.events = hashes.map((revision) => ({ ...data.events[0], revision }));
			await reply(0, data);
			expect(
				Array.from(panel.querySelectorAll<HTMLAnchorElement>('li a'), (link) => link.href)
			).toEqual(hashes.map((hash) => `${recipe.value}/tree/${hash}`));
		} finally {
			await site.happyDOM.close();
		}
	});

	test('pages older runs and resets the range when filtering from the last page', async () => {
		const { panel, show, toggle, pending, reply, site } = fixture();
		try {
			show(recipe);
			await toggle();
			const data = history(recipe);
			const [run] = data.events;
			data.events = Array.from({ length: 17 }, (_, i) => ({
				...run,
				at: new Date(Date.parse(run.at) - i * 1000).toISOString(),
				revision: i === 16 ? '5678' : run.revision,
				kind: i % 3 === 0 ? 'experiment' : 'catalog',
				status: i % 3 === 0 ? 'passed' : 'previous',
				throughput: i % 3 === 0 ? run.throughput : undefined,
			}));
			data.events[1] = {
				...data.events[1],
				status: 'current',
				throughput: run.throughput,
				measuredAt: run.at,
				energy: { 1: { watts: '418', joulesPerToken: '4.13' } },
			};
			await reply(0, data);
			const method = panel.querySelector('#fit-history-method');
			expect(method?.textContent).toContain('joules per output token');
			const newer = panel.querySelector<HTMLButtonElement>('#fit-history-newer');
			const older = panel.querySelector<HTMLButtonElement>('#fit-history-older');
			const filter = panel.querySelector<HTMLSelectElement>('#fit-history-filter');
			if (!(newer && older && filter)) {
				throw new Error('Missing paging controls');
			}
			const dates = () =>
				Array.from(
					panel.querySelectorAll<HTMLTimeElement>('li time[title]'),
					(time) => time.dateTime
				);
			const all = data.events.map((event) => event.measuredAt ?? event.at);
			expect(dates()).toEqual(all.slice(0, 8));
			expect(panel.querySelector('li')?.textContent).toContain('1234');
			expect(newer.disabled).toBe(true);
			older.click();
			expect(dates()).toEqual(all.slice(8, 16));
			expect(method?.textContent).not.toContain('joules per output token');
			older.click();
			expect(dates()).toEqual(all.slice(16));
			expect(panel.querySelector('output')?.textContent).toBe('17–17 of 17');
			expect(older.disabled).toBe(true);
			expect(panel.ownerDocument.activeElement).toBe(newer);
			filter.value = 'Experiments';
			filter.dispatchEvent(new site.Event('change') as unknown as Event);
			expect(dates()).toEqual(all.filter((_, i) => i % 3 === 0));
			expect(older.hidden).toBe(true);
			filter.value = 'Measurements';
			filter.dispatchEvent(new site.Event('change') as unknown as Event);
			expect(dates()).toEqual(all.filter((_, i) => i === 1 || i % 3 === 0));
			expect(method?.textContent).toContain('joules per output token');
			filter.value = 'All entries';
			filter.dispatchEvent(new site.Event('change') as unknown as Event);
			expect(dates()).toEqual(all.slice(0, 8));
			older.click();
			newer.click();
			expect(dates()).toEqual(all.slice(0, 8));
			expect(panel.ownerDocument.activeElement).toBe(older);
			expect(pending).toHaveLength(1);
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([
		[undefined, 'b1234', 'Current recipe · Untested'],
		['b1234', 'b1234', 'Current recipe · Tested'],
		['b1234', 'b1235', 'Current recipe · Untested'],
	] as const)(
		'distinguishes the tested build (%s) from the current build (%s)',
		async (testedVersion, build, label) => {
			const { panel, show, toggle, reply, site } = fixture();
			try {
				show({ ...recipe, testedVersion });
				await toggle();
				const data = history(recipe);
				const [run] = data.events;
				run.kind = 'experiment';
				data.events.push({
					...run,
					build,
					kind: 'catalog',
					status: 'current',
					throughput: undefined,
				});
				await reply(0, data);
				expect(
					Array.from(panel.querySelectorAll('li h4'), (title) => title.textContent)
				).toEqual(['Passed', label]);
			} finally {
				await site.happyDOM.close();
			}
		}
	);

	test('points to the reproducible older command only when that launcher is available', async () => {
		const { panel, show, toggle, reply, site } = fixture();
		try {
			const data = history(recipe);
			const [past] = data.events;
			past.build = 'b1234';
			data.events.unshift({
				...past,
				kind: 'catalog',
				status: 'current',
				build: 'b1235',
				throughput: undefined,
			});
			show({
				...recipe,
				testedVersion: past.build,
				benchmarks: {
					retest: { at: past.at, throughput: [[1, '101.10']] },
					testedLauncher: { path: '/recipe-launch/step.sh', command: 'bash step.sh' },
				},
			});
			await toggle();
			await reply(0, data);
			const note = panel.querySelector('#fit-history-recipe');
			expect(note?.textContent).toContain('llama.cpp b1234 command from Overview');
			expect(note?.textContent).toContain('current recipe uses b1235 and hasn’t been tested');
			show(blocked);
			await reply(1, history(blocked));
			expect(note?.textContent).toBe('');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('dates current throughput by the measurement, not the catalog change', async () => {
		const { panel, show, toggle, reply, site } = fixture();
		try {
			show(recipe);
			await toggle();
			const data = history(recipe);
			const [run] = data.events;
			data.events = [
				{
					...run,
					at: '2026-12-28T04:08:36.137Z',
					kind: 'catalog',
					status: 'current',
					measuredAt: run.at,
				},
			];
			await reply(0, data);
			const dates = Array.from(
				panel.querySelectorAll<HTMLTimeElement>('li time'),
				(date) => date.dateTime
			);
			expect(dates).toEqual([run.at, data.events[0].at]);
			expect(panel.querySelector('li time')?.textContent).toContain('Measured');
			expect(panel.querySelector('li h4')?.textContent).toBe('Current recipe · Tested');
			expect(panel.textContent).toContain(`Published ${localTime(data.events[0].at)}`);
			expect(panel.querySelector('caption')?.textContent).toBe(
				`Throughput measured ${localTime(run.at)}`
			);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('compares a batch across configurations and includes older runs on the same reference', async () => {
		const { panel, show, toggle, reply, site } = fixture();
		try {
			show(recipe);
			await toggle();
			const data = history(recipe);
			const earlier = {
				...data.events[0],
				configuration: 1,
				gpu: '1 × MI300X',
				build: '1.0',
				workload: 'Completion',
				bareMetal: true,
				at: new Date(2026, 11, 27, 21).toISOString(),
			};
			const measuredAt = new Date(2026, 11, 30, 11).toISOString();
			const publishedAt = new Date(2026, 11, 31, 11).toISOString();
			data.configurations = {
				1: ['1 × MI300X', 'Sequence limit: 256'],
				2: ['1 × MI300X', 'Sequence limit: 512'],
			};
			data.events = [
				{
					...earlier,
					at: publishedAt,
					kind: 'catalog',
					status: 'current',
					measuredAt,
					throughput: [
						[4, '430.00'],
						[1, '101.10'],
						[24, '1,024.98'],
					],
				},
				{
					...earlier,
					at: new Date(2026, 11, 30, 12).toISOString(),
					configuration: 2,
					configurationLabel: 'Portable launcher',
				},
				earlier,
			];
			for (const hour of [18, 17, 16]) {
				data.events.push({
					...earlier,
					kind: 'experiment',
					at: new Date(2026, 11, 27, hour).toISOString(),
					gpu: '2 × MI300X',
					status: 'failed',
					detail: 'The model failed to load.',
					workload: 'Engine readiness',
					throughput: undefined,
				});
			}
			await reply(0, data);
			const note = panel.querySelector('#fit-history-failures');
			expect(note?.textContent).toContain('3 failed attempts on 2 × MI300X');
			expect(note?.textContent).toContain('separate runs on 1 × MI300X');
			expect(panel.textContent?.match(/The model failed to load\./gu)).toHaveLength(1);
			expect(panel.querySelectorAll('#fit-history-rows time')).toHaveLength(3);
			const settings = panel.querySelector<HTMLDetailsElement>('#fit-history-configurations');
			expect(settings?.hidden).toBeFalse();
			const [base, portable, shared] = settings?.querySelectorAll('dd') ?? [];
			expect(base.textContent).toContain('Sequence limit: 256');
			expect(portable.textContent).toContain('Portable launcher · Sequence limit: 512');
			expect(shared.textContent).toBe('1 × MI300X');
			const [alternate, current, original] =
				panel.querySelectorAll<HTMLLIElement>('article li');
			const includeEarlier = panel.querySelector<HTMLInputElement>(
				'article input[type="checkbox"]'
			);
			expect(includeEarlier?.checked).toBeTrue();
			expect(original.hidden).toBeFalse();
			expect(current.textContent).toContain('Config 1');
			expect(alternate.textContent).toContain('Portable launcher');
			expect(alternate.textContent).toContain('Config 2');
			expect(current.querySelector('time')?.getAttribute('datetime')).toBe(measuredAt);
			expect(current.textContent).toContain(`Measured ${localTime(measuredAt)}`);
			expect(original.textContent).toContain(`Measured ${localTime(earlier.at)}`);
			expect(current.textContent).toContain(`Published ${localTime(publishedAt)}`);
			panel.querySelector<HTMLInputElement>('article input[value="4"]')?.click();
			expect(current.textContent).toContain('430.00 tokens/s');
			expect(current.textContent).toContain('Reference');
			expect(alternate.textContent).toContain('215.00 tokens/s');
			expect(alternate.textContent).toContain('-50%');
			includeEarlier?.click();
			expect(original.hidden).toBeTrue();
			expect(current.hidden).toBeFalse();
			expect(alternate.hidden).toBeFalse();
			includeEarlier?.click();
			expect(original.hidden).toBeFalse();
			expect(original.querySelector('time')?.getAttribute('datetime')).toBe(earlier.at);
			expect(original.textContent).toContain('-50%');
			expect(panel.querySelector('article li details, article li table')).toBeNull();

			show(blocked);
			expect(note?.textContent).toBe('');
			await reply(1, new Response(null, { status: 503 }));
			expect(panel.textContent).not.toContain('2 × MI300X');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('compares only runs sharing a workload identity and a batch size', async () => {
		const { panel, show, toggle, reply, site } = fixture();
		try {
			show(recipe);
			await toggle();
			const data = history(recipe);
			const run: HistoryEvent = {
				...data.events[0],
				build: '1.0',
				gpu: '1 × MI300X',
				bareMetal: true,
				workload: 'Completion',
				workloadId: 'a91c',
				throughput: [[1, '101.10']],
			};
			const other = { ...run, workloadId: 'c508' };
			data.events = [
				{ ...run, configuration: 1 },
				{ ...run, configuration: 2, throughput: [[1, '200.00']] },
				{ ...other, configuration: 3 },
				{ ...other, configuration: 4, throughput: [[4, '301.00']] },
			];
			await reply(0, data);
			const plot = panel.querySelector('.fit-comparison');
			expect(plot?.querySelectorAll('li')).toHaveLength(2);
			expect(plot?.textContent).toContain('Config 1');
			expect(plot?.textContent).toContain('Config 2');
			expect(panel.querySelectorAll('#fit-history-rows table')).toHaveLength(2);
			expect(panel.querySelector('#fit-history-rows')?.textContent).toContain('301.00');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('combines readings by run without borrowing missing power from another experiment', async () => {
		const { panel, show, toggle, reply, site } = fixture();
		try {
			show(recipe);
			await toggle();
			const data = history(recipe);
			const first: HistoryEvent = {
				...data.events[0],
				kind: 'experiment',
				configuration: 1,
				build: '1.0',
				gpu: '1 × MI300X',
				bareMetal: false,
				workload: 'Completion',
				energy: { 1: { watts: '300', joulesPerToken: '2.97' } },
			};
			data.events = [
				first,
				{
					...first,
					configuration: 2,
					energy: { 1: { watts: '450', joulesPerToken: '4.45' } },
				},
				{
					...first,
					kind: 'catalog',
					status: 'current',
					configuration: 5,
					energy: undefined,
					measuredAt: first.at,
				},
				{ ...first, configuration: 3, workload: 'Chat' },
				{ ...first, configuration: 4, status: 'failed', throughput: undefined },
			];
			await reply(0, data);
			const visible = () =>
				Array.from(
					panel.querySelectorAll('article li:not([hidden])'),
					(row) => row.textContent
				);
			expect(visible()).toHaveLength(3);
			const article = panel.querySelector('article');
			expect(article?.hasAttribute('data-energy')).toBeFalse();
			panel.querySelector<HTMLInputElement>('article input[value="1"]')?.click();
			expect(article?.hasAttribute('data-energy')).toBeTrue();
			expect(visible()).toHaveLength(3);
			expect(visible()[0]).toContain('101.10 tokens/s');
			expect(visible()[0]).toContain('300 W');
			expect(visible()[0]).toContain('2.97 J/token');
			expect(visible()[1]).toContain('450 W');
			expect(visible()[1]).toContain('4.45 J/token');
			expect(visible()[1]).not.toContain('+50%');
			expect(visible()[2]).toContain('Reference');
			expect(visible()[2]).not.toContain('300 W');
			expect(visible()[2]).toContain('—');
			panel.querySelector<HTMLInputElement>('article input[value="4"]')?.click();
			expect(article?.hasAttribute('data-energy')).toBeFalse();
			expect(article?.textContent).not.toContain('450 W');
			expect(panel.querySelector('#fit-history-rows')?.textContent).toContain('Chat');
			expect(panel.querySelector('#fit-history-rows')?.textContent).toContain('Failed');
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([
		['vLLM PR #70294', 'vllm-project/vllm/pull/70294'],
		['SGLang PR #61546', 'sgl-project/sglang/pull/61546'],
		['AITER PR #9534', 'ROCm/aiter/pull/9534'],
		['AITER unified attention (#8424)', 'ROCm/aiter/pull/8424'],
	])('links %s to its upstream pull request in launch settings', async (label, path) => {
		const { panel, show, toggle, reply, site } = fixture();
		try {
			show(recipe);
			await toggle();
			const data = history(recipe);
			data.configurations = { 1: [label, 'Sequence limit: 512'] };
			await reply(0, data);
			const settings = panel.querySelector('#fit-history-configurations dd');
			const link = settings?.querySelector('a');
			expect(link?.textContent).toBe(label);
			expect(link?.href).toBe(`https://github.com/${path}`);
			expect(link?.target).toBe('_blank');
			expect(link?.rel).toBe('noopener');
			expect(settings?.textContent).toContain(`${label} · Sequence limit: 512`);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('distinguishes the published command from a patch and the patch’s own previous run', async () => {
		const { panel, show, toggle, reply, site } = fixture();
		try {
			show(recipe);
			await toggle();
			const data = history(recipe);
			const patch = {
				...data.events[0],
				at: '2026-12-27T21:28:12Z',
				kind: 'experiment' as const,
				engine: 'vLLM',
				configuration: 3,
				configurationLabel: 'Patched key indexer',
				gpu: '4 × MI300X',
				build: '1.0 (patched)',
				workload: 'Completion',
				bareMetal: true,
			};
			data.events = [
				{
					...patch,
					at: '2026-12-30T22:14:16Z',
					latestExperiment: true,
					indexPatch: {
						component: 'key indexer',
						project: 'vllm-project/vllm',
						pr: 70_294,
					},
					throughput: [
						[16, '714.03'],
						[64, '1,555.25'],
					],
				},
				{
					...patch,
					at: '2026-12-28T08:25:28Z',
					measuredAt: '2026-12-30T13:54:01Z',
					kind: 'catalog',
					status: 'current',
					configuration: 1,
					configurationLabel: undefined,
					build: '1.0',
					throughput: [
						[64, '1,544.83'],
						[16, '726.52'],
					],
				},
				{
					...patch,
					throughput: [
						[16, '687.72'],
						[64, '1,471.23'],
					],
				},
			];
			await reply(0, data);
			const intro = panel.querySelector('#fit-history-recipe');
			expect(intro?.textContent).toContain('Current recipe (Configuration 1)');
			expect(intro?.textContent).toContain('command you can copy from Overview');
			expect(intro?.textContent).toContain('Configuration 3 replaced vLLM’s key indexer');
			expect(intro?.querySelector('a')?.href).toBe(
				'https://github.com/vllm-project/vllm/pull/70294'
			);
			expect(intro?.textContent).toContain('1.7% lower at 16 requests');
			expect(intro?.textContent).toContain('0.7% higher at 64 requests');
			const [latest, published, earlier] = panel.querySelectorAll('article li');
			expect(panel.querySelector('article header')?.textContent).toContain('Build 1.0');
			expect(published.textContent).toContain('Current recipe · Tested');
			expect(published.textContent).not.toContain('Patched build');
			expect(latest.textContent).toContain('Patched build');
			expect(published.textContent).toContain('1,544.83');
			expect(latest.textContent).toContain('1,555.25');
			expect(latest.textContent).toContain('+0.7%');
			expect(latest.textContent).not.toContain('+5.7%');
			expect(earlier.textContent).toContain('1,471.23');
			panel.querySelector<HTMLInputElement>('article input[value="16"]')?.click();
			expect(latest.textContent).toContain('714.03');
			expect(latest.textContent).toContain('-1.7%');
		} finally {
			await site.happyDOM.close();
		}
	});

	test('distinguishes request length, configured context and missing GPU readings', async () => {
		const { panel, show, toggle, reply, site } = fixture();
		try {
			show(recipe);
			await toggle();
			const data = history(recipe);
			const [event] = data.events;
			event.workload = '512 input tokens + 128 output tokens = 640 tokens per request';
			event.context = 8192;
			event.throughput = [
				[1, '101.10'],
				[16, '215.00'],
				[64, '1,024.98'],
			];
			event.energy = { 16: { watts: '490', joulesPerToken: '2.28' } };
			await reply(0, data);
			const scroll = panel.querySelector<HTMLElement>('li [role="region"]');
			expect(scroll?.tabIndex).toBe(0);
			expect(scroll?.getAttribute('aria-label')).toContain(localTime(event.at));
			expect(scroll?.querySelector('table')?.getAttribute('aria-describedby')).toBe(
				'fit-history-method'
			);
			expect(
				Array.from(panel.querySelectorAll('th[scope="col"]'), (cell) => cell.textContent)
			).toEqual(['Batch (requests)', 'Output tokens/s', 'Avg GPU W', 'J/output token']);
			expect(
				Array.from(panel.querySelectorAll('tbody tr'), (row) =>
					Array.from(row.children, (cell) => cell.textContent)
				)
			).toEqual([
				['1', '101.10', '—', '—'],
				['16', '215.00', '490', '2.28'],
				['64', '1,024.98', '—', '—'],
			]);
			expect(panel.textContent).toContain(event.workload);
			expect(panel.textContent).toContain('Max context: 8,192 tokens');
			expect(panel.textContent).toContain(
				'all assigned GPUs, including idle draw, not the whole server'
			);
			show(blocked);
			expect(panel.querySelector('#fit-history-method')?.textContent).toBe('');
			expect(panel.querySelector('li table')).toBeNull();
		} finally {
			await site.happyDOM.close();
		}
	});

	test('keeps throughput visible and expands a separately dated streaming pass in place', async () => {
		const { panel, show, toggle, reply, site, pending } = fixture();
		try {
			show(recipe);
			await toggle();
			const data = history(recipe);
			const testedAt = '2026-12-27T21:33:41Z';
			const gaps = { count: 381, p50: 7.23, p95: 9.84, p99: 12.74 };
			const point: StreamingPoint = {
				concurrency: 1,
				ttftMs: { count: 3, p50: 48, p95: 60, p99: 60 },
				firstTextMs: null,
				tpotMs: { count: 3, p50: 7.28, p95: 8, p99: 8 },
				endToEndMs: { count: 3, p50: 986, p95: 1100, p99: 1100 },
				interTokenMs: gaps,
				interChunkMs: gaps,
				tokenResolvedRequests: 3,
				scheduler: {
					status: 'partial',
					scrapes: 23,
					schedulerSlots: 4,
					running: { count: 21, p50: 1, p95: 1, p99: 1 },
					queued: { count: 21, p50: 0, p95: 0, p99: 0 },
					peakRunning: 1,
					peakQueued: 0,
					activeSharePct: { count: 21, p50: 100, p95: 100, p99: 100 },
					batchSlotUtilizationPct: { count: 21, p50: 25, p95: 25, p99: 25 },
				},
			};
			const text: StreamingPoint = {
				concurrency: 16,
				ttftMs: null,
				firstTextMs: { count: 48, p50: 72, p95: 87, p99: 91 },
				tpotMs: null,
				endToEndMs: { count: 48, p50: 1300, p95: 1400, p99: 1500 },
				interTokenMs: null,
				interChunkMs: { ...gaps, count: 4800 },
				tokenResolvedRequests: 0,
				scheduler: {
					status: 'unavailable',
					scrapes: 0,
					schedulerSlots: null,
					running: null,
					queued: null,
					peakRunning: null,
					peakQueued: null,
					activeSharePct: null,
					batchSlotUtilizationPct: null,
				},
			};
			data.events[0].throughput = [
				[1, '101.10'],
				[16, '215.00'],
			];
			data.events[0].streaming = { testedAt, schedulerPollMs: 100, points: [point, text] };
			await reply(0, data);
			expect(panel.querySelector('li table td')?.textContent).toBe('101.10');
			const details = panel.querySelector<HTMLDetailsElement>('li details');
			if (!details) {
				throw new Error('Missing streaming results');
			}
			expect(details.open).toBeFalse();
			expect(details.querySelector('summary')?.textContent).toBe(
				'Streaming latency and scheduler'
			);
			details.querySelector('summary')?.click();
			await site.happyDOM.waitUntilComplete();
			expect(details.open).toBeTrue();
			expect(details.querySelector('time')?.textContent).toBe(localTime(testedAt));
			expect(details.textContent).toContain(`Measured ${localTime(testedAt)}`);
			expect(details.querySelector('details, select')).toBeNull();
			const [tokens, chunks] = details.querySelectorAll('table');
			expect(tokens.caption?.textContent).toBe('Batch of 1 request');
			expect(chunks.caption?.textContent).toBe('Batch of 16 requests');
			expect(panel.textContent).toContain('The engine can queue requests');
			expect(details.textContent).toContain('different prompts of the same length');
			const rows = (table: HTMLTableElement) =>
				Array.from(table.querySelectorAll('tbody tr'), (row) => [
					row.querySelector('th[scope="row"]')?.textContent,
					...Array.from(row.querySelectorAll('td'), (cell) => cell.textContent),
				]);
			expect(
				Array.from(tokens.querySelectorAll('th[scope="col"]'), (th) => th.textContent)
			).toEqual(['Metric', 'n', 'p50', 'p95', 'p99']);
			expect(rows(tokens)).toEqual([
				['TTFT (ms)', '3', '48', '60', '60'],
				['TPOT (ms)', '3', '7.28', '8', '8'],
				['End to end (ms)', '3', '986', '1,100', '1,100'],
				['Token gap (ms)', '381', '7.23', '9.84', '12.74'],
				['Running', '21', '1', '1', '1'],
				['Queued', '21', '0', '0', '0'],
				['Active share (%)', '21', '100', '100', '100'],
				['Slot use (%)', '21', '25', '25', '25'],
			]);
			expect(rows(chunks)).toEqual([
				['First text (ms)', '48', '72', '87', '91'],
				['End to end (ms)', '48', '1,300', '1,400', '1,500'],
				['Chunk gap (ms)', '4,800', '7.23', '9.84', '12.74'],
			]);
			expect(details.textContent).toContain('23 scheduler samples · partial');
			expect(details.textContent).toContain('peaks: 1 running, 0 queued');
			expect(details.textContent).toContain('4 verified slots');
			expect(details.textContent).toContain('Scheduler gauges unavailable');
			expect(details.textContent).toContain('when token IDs are unavailable');
			expect(details.textContent).toContain('Chunk gaps can span multiple tokens');
			expect(details.textContent).toContain('Nearest-rank');
			expect(details.textContent).toContain('maximum');
			expect(details.textContent).toContain('not GPU utilization');
			expect(pending).toHaveLength(1);
		} finally {
			await site.happyDOM.close();
		}
	});

	test('shows build and rates inline on older pages and restores the measurement notes', async () => {
		const data = history(recipe);
		const [run] = data.events;
		run.revision = 'a'.repeat(40);
		data.events = Array.from({ length: 10 }, (_, index) => ({
			...run,
			at: new Date(Date.parse(run.at) - index * 1000).toISOString(),
			gpu: '1 × MI300X',
			build: '1.0',
			workload: 'Completion',
			bareMetal: true,
			configuration: 1,
		}));
		data.events[9].energy = { 1: { watts: '300', joulesPerToken: '2.97' } };
		const original = fixture('?tab=history&source=guide#models');
		let link: string;
		try {
			original.show(recipe);
			await original.reply(0, data);
			const { panel, site } = original;
			const heading = panel.querySelector('#fit-history-performance:not([hidden]) > h3');
			expect(heading?.textContent).toBe('Performance by run');
			panel.querySelector<HTMLButtonElement>('#fit-history-older')?.click();
			panel.querySelector<HTMLElement>('#fit-history-notes > summary')?.click();
			await site.happyDOM.waitUntilComplete();
			link = site.location.search + site.location.hash;
			expect(link).not.toContain('open=performance');
			expect(link).toContain('source=guide');
			expect(link).toEndWith('#models');
		} finally {
			await original.site.happyDOM.close();
		}

		const restored = fixture(link);
		try {
			restored.show(recipe);
			await restored.reply(0, data);
			const { panel } = restored;
			const group = panel.querySelector('#fit-history-trends > article');
			expect(group?.closest('details, [hidden]')).toBeNull();
			expect(group?.querySelectorAll('li')).toHaveLength(2);
			expect(group?.querySelector<HTMLAnchorElement>('li a')?.href).toBe(
				`${recipe.value}/tree/${run.revision}`
			);
			expect(panel.querySelector('#fit-history-notes[open]')).not.toBeNull();
			expect(group?.querySelector('li time')?.getAttribute('datetime')).toBe(
				data.events[8].at
			);
			expect(group?.querySelector('li')?.textContent).toContain('Build 1.0');
			expect(group?.querySelector('li')?.textContent).toContain('Batch 24 1,024.98');
			expect(group?.querySelector('li details, li:first-child table')).toBeNull();
			const measured = group?.querySelector('li:last-child');
			expect(measured?.querySelector('tbody tr')?.textContent).toContain('300');
			expect(measured?.querySelector('tbody tr')?.textContent).toContain('2.97');
			expect(measured?.textContent?.match(/101\.10/gu)).toHaveLength(1);
		} finally {
			await restored.site.happyDOM.close();
		}
	});

	test.each([
		{ query: '?tab=history', selected: true },
		{ query: '?tab=history&tab=history', selected: false },
		{ query: '?tab=unknown', selected: false },
	])('restores the selected recipe tab from $query', async ({ query, selected }) => {
		const { panel, overview, show, pending, reply, site } = fixture(query);
		try {
			show(recipe);
			expect(panel.hidden).toBe(!selected);
			expect(overview.hidden).toBe(selected);
			expect(pending).toHaveLength(selected ? 1 : 0);
			expect(site.location.search).toBe(selected ? '?tab=history' : '');
			if (selected) {
				await reply(0, history(recipe));
				expect(panel.textContent).toContain('1,024.98');
			}
		} finally {
			await site.happyDOM.close();
		}
	});

	test('ignores late results even if the fetch implementation ignores cancellation', async () => {
		const { doc, panel, overview, pending, show, toggle, reply, site } = fixture();
		try {
			show(recipe);
			expect(pending).toHaveLength(0);
			await toggle();
			show(blocked);
			expect(pending[0].signal.aborted).toBe(true);
			expect(pending[1].url).toBe('/recipe-history/vllm-stepfun-ai-step-3.5-flash-int4.json');
			await reply(1, history(blocked));
			await reply(0, history(recipe));
			expect(panel.textContent).toContain('Unavailable');
			expect(panel.textContent).toContain('No launch.');
			expect(panel.textContent).not.toContain('tokens/s');
			show({ ...recipe, id: 'estimate', value: recipe.checkpoint });
			expect(site.location.search).toBe('');
			expect(panel.hidden).toBe(true);
			expect(overview.hidden).toBe(false);
			expect(overview.hasAttribute('role')).toBe(false);
			expect(doc.querySelector<HTMLElement>('#fit-tabs')?.hidden).toBe(true);
			expect(panel.querySelector('li')).toBeNull();
			expect(pending).toHaveLength(2);
		} finally {
			await site.happyDOM.close();
		}
	});

	test.each([
		{ label: 'network failure', result: new Response('private error', { status: 503 }) },
		{ label: 'wrong selection', result: history(blocked) },
		{ label: 'wrong checkpoint', result: { ...history(recipe), checkpoint: 'other/model' } },
	])('allows retry after $label, without stale or unescaped data', async ({ result }) => {
		const { panel, retry, show, toggle, reply, site } = fixture();
		try {
			show(recipe);
			await toggle();
			await reply(0, result);
			expect(retry.hidden).toBe(false);
			expect(panel.textContent).not.toContain('private error');
			retry.click();
			await reply(1, history(recipe));
			const headers = panel.querySelectorAll('table th[scope="col"]');
			expect(Array.from(headers, (th) => th.textContent)).toEqual([
				'Batch (requests)',
				'Output tokens/s',
			]);
			const rows = panel.querySelectorAll('table tbody tr');
			expect(
				Array.from(rows, (row) => [
					row.querySelector('th[scope="row"]')?.textContent,
					row.querySelector('td')?.textContent,
				])
			).toEqual([
				['1', '101.10'],
				['4', '215.00'],
				['24', '1,024.98'],
			]);
			expect(panel.textContent).toContain('No controlled results.');
			expect(panel.textContent).toContain('Changed <b>GPU count</b>');
			expect(panel.querySelector('b')).toBeNull();
			expect(panel.querySelector('li time')?.getAttribute('datetime')).toBe(
				'2026-12-27T21:28:12Z'
			);
			show();
			expect(panel.hidden).toBe(true);
			expect(panel.querySelector('table')).toBeNull();
		} finally {
			await site.happyDOM.close();
		}
	});
});
