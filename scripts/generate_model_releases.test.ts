import { describe, expect, test } from 'bun:test';
import revisions from '@/data/recipes/revisions.json';
import { PENANCE_MODEL } from '@/lib/penance.ts';
import { QWEN_GGUF } from '@/lib/step-gguf.ts';
import type { HubFetch } from '@/worker/hugging-face.ts';
import { refreshCheckpoint } from './generate_model_releases.ts';

const ID = 'example/decoder';
const SHA = 'a'.repeat(40);
const META = { id: ID, sha: SHA, createdAt: '2026-04-10T01:23:45Z' };
const WEIGHTS = { safetensors: { totalFileSize: 10_000_000_000 } };
const CONFIG = {
	architectures: ['LlamaForCausalLM'],
	hidden_size: 4096,
	max_position_embeddings: 8192,
	num_attention_heads: 32,
	num_hidden_layers: 28,
	num_key_value_heads: 8,
	vocab_size: 32_000,
};

function listing(siblings: unknown[], sha = SHA): HubFetch {
	return (url) => {
		if (url.includes('blobs=true')) {
			return Promise.resolve(Response.json({ ...META, sha, siblings }));
		}
		return Promise.resolve(Response.json(url.includes('/raw/') ? CONFIG : META));
	};
}

describe('Recipe memory refresh', () => {
	test.each([true, false])(
		'counts the base even with an adapter-only cache (rebuild %s)',
		async (rebuild) => {
			const revision = revisions[PENANCE_MODEL];
			const previous = {
				date: '2026-12-16',
				snapshot: { revision, weightBytes: 95_051_736 },
			};
			const refreshed = await refreshCheckpoint(
				PENANCE_MODEL,
				previous,
				listing([]),
				rebuild
			);
			expect(refreshed).toEqual({
				date: '2026-12-16',
				snapshot: { revision, weightBytes: 510_391_765_080 },
			});
		}
	);

	test('selects one GGUF, not its draft, projector or neighboring quantizations', async () => {
		const [q4, q6, q8] = QWEN_GGUF;
		const siblings = [
			{ rfilename: q4.file, size: 36_000_000_000 },
			{ rfilename: q6.file, size: 51_000_000_000 },
			{ rfilename: q8.file, size: 59_000_000_000 },
			{ rfilename: `mtp-${q4.file}`, size: 900_000_000 },
			{ rfilename: 'mmproj-Qwen4-35B-A3B-Uncensored-BF16.gguf', size: 800_000_000 },
		];
		const request: HubFetch = (url) => {
			if (!url.includes(`/${q4.repository}/revision/${q4.revision}?`)) {
				return Promise.resolve(new Response(null, { status: 404 }));
			}
			return Promise.resolve(
				Response.json({ ...META, id: q4.repository, sha: q4.revision, siblings })
			);
		};
		expect((await refreshCheckpoint(q4.checkpoint, {}, request)).snapshot).toEqual({
			revision: q4.revision,
			weightBytes: 36_000_000_000,
		});
		siblings.shift();
		expect((await refreshCheckpoint(q4.checkpoint, {}, request)).snapshot).toBeUndefined();
	});

	test('excludes optional MTP files even if the Hub total includes them', async () => {
		const id = 'OpenUncensored/Inkling-2-Mini-Uncensored';
		const sha = revisions[id];
		const siblings = [
			{ rfilename: 'model.safetensors', size: 19_000_000_000 },
			{ rfilename: 'mtp.safetensors', size: 1_000_000_000 },
		];
		const request: HubFetch = (url) =>
			Promise.resolve(
				url.includes('/raw/')
					? new Response(null, { status: 404 })
					: Response.json({
							...META,
							id,
							sha,
							siblings,
							safetensors: { totalFileSize: 20_000_000_000 },
						})
			);
		expect((await refreshCheckpoint(id, {}, request)).snapshot).toEqual({
			revision: sha,
			weightBytes: 19_000_000_000,
		});
	});

	test('uses pinned bytes even if access to the configuration is gated', async () => {
		const id = 'openai/gpt-oss-20b';
		const pin = revisions[id];
		const request: HubFetch = (url) => {
			if (url.includes('/raw/')) {
				return Promise.resolve(new Response(null, { status: 403 }));
			}
			const sha = url.includes(`/revision/${pin}?`) ? pin : SHA;
			return Promise.resolve(Response.json({ ...META, id, sha, ...WEIGHTS }));
		};
		const { snapshot } = await refreshCheckpoint(id, {}, request);
		expect(snapshot).toEqual({ revision: pin, weightBytes: 10_000_000_000 });
	});

	test.each([
		{ id: 'openai/gpt-oss-20b', revision: revisions['openai/gpt-oss-20b'] },
		{ id: ID, revision: SHA },
	])(
		'rebuilds an unchanged $id layout without losing it on a Hub outage',
		async ({ id, revision }) => {
			const previous = {
				date: '2025-08-01',
				snapshot: { revision, weightBytes: WEIGHTS.safetensors.totalFileSize },
			};
			const request: HubFetch = (url) =>
				Promise.resolve(
					Response.json(
						url.includes('/raw/') ? CONFIG : { ...META, id, sha: revision, ...WEIGHTS }
					)
				);
			expect(await refreshCheckpoint(id, previous, request)).toEqual(previous);
			const rebuilt = await refreshCheckpoint(id, previous, request, true);
			expect(rebuilt.snapshot?.layout).toEqual({
				heads: 32,
				kvHeads: 8,
				headDim: 128,
				layers: 28,
				maxContext: 8192,
			});
			const gated: HubFetch = (url, options) =>
				url.includes('/raw/')
					? Promise.resolve(new Response(null, { status: 403 }))
					: request(url, options);
			expect(await refreshCheckpoint(id, rebuilt, gated, true)).toEqual(rebuilt);
		}
	);

	test('drops stale weights when a new pin cannot be verified', async () => {
		const id = 'openai/gpt-oss-20b';
		const date = '2025-08-01';
		const previous = { date, snapshot: { revision: SHA, weightBytes: 1234 } };
		const request: HubFetch = () => Promise.resolve(Response.json({ ...META, id, ...WEIGHTS }));
		expect(await refreshCheckpoint(id, previous, request)).toEqual({ date });
	});

	test('refreshes a moving revision without reusing its old layout or changing its date', async () => {
		const previous = {
			date: '2026-01-01',
			snapshot: { revision: 'b'.repeat(40), weightBytes: 1_234_000 },
		};
		const { snapshot, date } = await refreshCheckpoint(
			ID,
			previous,
			listing([{ rfilename: 'consolidated.safetensors', size: 987_654_321 }])
		);
		expect(date).toBe(previous.date);
		expect(snapshot).toEqual({
			revision: SHA,
			weightBytes: 987_654_321,
			layout: { heads: 32, kvHeads: 8, headDim: 128, layers: 28, maxContext: 8192 },
		});
	});

	test('accepts a renamed Hub repository but not an unrelated metadata response', async () => {
		const id = 'new-owner/decoder';
		const request: HubFetch = (url) => {
			const { pathname, search } = new URL(url);
			if (pathname === `/api/models/${ID}`) {
				const headers = { location: `/api/models/${id}${search}` };
				return Promise.resolve(new Response(null, { status: 307, headers }));
			}
			const data = pathname.includes('/raw/') ? CONFIG : { ...META, id, ...WEIGHTS };
			return Promise.resolve(Response.json(data));
		};
		const alias = await refreshCheckpoint(ID, {}, request);
		expect(alias.snapshot?.weightBytes).toBe(10_000_000_000);
		expect((await refreshCheckpoint('other/repo', {}, request)).snapshot).toBeUndefined();
	});

	test('does not discard published bytes when a recognized architecture is malformed', async () => {
		const request: HubFetch = (url) => {
			const data = url.includes('/raw/')
				? { ...CONFIG, hidden_size: 0 }
				: { ...META, ...WEIGHTS };
			return Promise.resolve(Response.json(data));
		};
		const { snapshot } = await refreshCheckpoint(ID, {}, request);
		expect(snapshot).toEqual({ revision: SHA, weightBytes: 10_000_000_000 });
	});

	test('never mixes root copies or shards from different revisions', async () => {
		const first = { rfilename: 'model-00001-of-00002.safetensors', size: 123 };
		const second = { rfilename: 'consolidated-00002-of-00002.safetensors', size: 456 };
		const wrong = listing([{ rfilename: 'model.safetensors', size: 123 }], 'b'.repeat(40));
		const mixed = await refreshCheckpoint(ID, {}, listing([first, second]));
		expect(mixed.snapshot).toBeUndefined();
		expect((await refreshCheckpoint(ID, {}, wrong)).snapshot).toBeUndefined();
	});

	test('uses only complete single-variant GGUF sets, without assuming a cache layout', async () => {
		const first = { rfilename: 'decoder-Q4-00001-of-00002.gguf', size: 123 };
		const last = { rfilename: 'decoder-Q4-00002-of-00002.gguf', size: 456 };
		const other = { ...last, rfilename: 'decoder-Q8-00002-of-00002.gguf' };
		const { snapshot } = await refreshCheckpoint(ID, {}, listing([first, last]));
		expect(snapshot).toEqual({ revision: SHA, weightBytes: 579 });
		const rebuilt = await refreshCheckpoint(ID, { snapshot }, listing([first, last]), true);
		expect(rebuilt.snapshot).toEqual(snapshot);
		expect((await refreshCheckpoint(ID, {}, listing([first, other]))).snapshot).toBeUndefined();
	});
});
