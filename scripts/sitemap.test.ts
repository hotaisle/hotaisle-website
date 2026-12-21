import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { publishSitemap, validateSitemap } from './sitemap.ts';

const NAMESPACE = 'http://www.sitemaps.org/schemas/sitemap/0.9';
const HOME = '<url><loc>https://hotaisle.xyz/</loc></url>';
const POST = '<url><loc>https://hotaisle.xyz/blog/post</loc></url>';
const ALL_PAGES = `${HOME}${POST}`;
const PAGES = ['index.html', 'blog/post/index.html', '404.html'];
const urlset = (pages: string) => `<urlset xmlns="${NAMESPACE}">${pages}</urlset>`;

async function withSite(parts: readonly string[], run: (directory: string) => Promise<void>) {
	const directory = await mkdtemp(join(tmpdir(), 'hotaisle-sitemap-'));
	try {
		await mkdir(join(directory, 'blog/post'), { recursive: true });
		const locations = parts.map(
			(_, i) => `<sitemap><loc>https://hotaisle.xyz/sitemap-${i}.xml</loc></sitemap>`
		);
		await Promise.all([
			...PAGES.map((page) => writeFile(join(directory, page), '<!doctype html>')),
			...parts.map((xml, i) => writeFile(join(directory, `sitemap-${i}.xml`), xml)),
			writeFile(
				join(directory, 'sitemap-index.xml'),
				`<sitemapindex xmlns="${NAMESPACE}">${locations.join('')}</sitemapindex>`
			),
		]);
		await run(directory);
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
}

describe('public sitemap', () => {
	test('publishes page URLs directly and blocks a subsequently emptied file', async () => {
		await withSite([urlset(ALL_PAGES)], async (directory) => {
			await publishSitemap(directory);
			const file = join(directory, 'sitemap.xml');
			expect(await readFile(file, 'utf8')).toBe(urlset(ALL_PAGES));
			expect(await validateSitemap(directory)).toBe(2);
			await writeFile(file, '');
			await expect(validateSitemap(directory)).rejects.toThrow('sitemap.xml');
		});
	});

	test('keeps all parts discoverable when the site spans multiple sitemaps', async () => {
		await withSite([urlset(HOME), urlset(POST)], async (directory) => {
			await publishSitemap(directory);
			const index = await readFile(join(directory, 'sitemap.xml'), 'utf8');
			expect(index).toContain('https://hotaisle.xyz/sitemap-0.xml');
			expect(index).toContain('https://hotaisle.xyz/sitemap-1.xml');
			expect(await validateSitemap(directory)).toBe(2);
		});
	});

	test.each([
		{ name: 'empty index', parts: [] },
		{ name: 'zero-byte sitemap', parts: [''] },
		{ name: 'empty URL set', parts: [urlset('')] },
		{ name: 'missing location', parts: [urlset('<url/>')] },
		{ name: 'truncated sitemap', parts: [`<urlset>${HOME}`] },
		{ name: 'empty second part', parts: [urlset(ALL_PAGES), urlset('')] },
	])('rejects $name before publishing', async ({ parts }) => {
		await withSite(parts, async (directory) => {
			await expect(publishSitemap(directory)).rejects.toThrow();
		});
	});

	test('rejects a populated sitemap that misses a generated post', async () => {
		await withSite([urlset(HOME)], async (directory) => {
			await publishSitemap(directory);
			await expect(validateSitemap(directory)).rejects.toThrow(
				'https://hotaisle.xyz/blog/post'
			);
		});
	});
});
