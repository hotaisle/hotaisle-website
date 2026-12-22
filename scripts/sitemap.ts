import { readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, sep } from 'node:path';
import { Readable } from 'node:stream';
import { parseSitemap, parseSitemapIndex } from 'sitemap';

export const SITE_URL = 'https://hotaisle.xyz';
const PUBLIC_SITEMAP = 'sitemap.xml';
const SITEMAP_INDEX = 'sitemap-index.xml';
const INDEX_PAGE = 'index.html';

async function readGeneratedSitemap(directory: string) {
	const index = await readFile(join(directory, SITEMAP_INDEX));
	const parts = await parseSitemapIndex(Readable.from(index));
	if (!parts.length) {
		throw new Error(`${SITEMAP_INDEX} lists no sitemaps`);
	}

	const urls = new Set<string>();
	const [first] = await Promise.all(
		parts.map(async (part, number) => {
			const file = `sitemap-${number}.xml`;
			if (part.url !== `${SITE_URL}/${file}`) {
				throw new Error(`Unexpected sitemap in ${SITEMAP_INDEX}: ${part.url}`);
			}
			const contents = await readFile(join(directory, file));
			const entries = await parseSitemap(Readable.from(contents));
			if (!entries.length) {
				throw new Error(`${file} lists no pages`);
			}
			for (const { url } of entries) {
				if (!url.startsWith(`${SITE_URL}/`)) {
					throw new Error(`${file} contains a missing or invalid page URL: ${url}`);
				}
				urls.add(url);
			}
			return contents;
		})
	);
	// Serve the URLs directly unless Astro needs multiple files to fit the sitemap limits.
	return { urls, xml: parts.length === 1 ? first : index };
}

export async function publishSitemap(directory: string): Promise<void> {
	const { xml } = await readGeneratedSitemap(directory);
	await writeFile(join(directory, PUBLIC_SITEMAP), xml);
}

// Astro emits one index.html per page, but error pages and individual reports are flat files.
export function staticPagePath(file: string) {
	if (basename(file) !== INDEX_PAGE) {
		return;
	}
	return file === INDEX_PAGE ? '/' : `/${dirname(file).replaceAll(sep, '/')}`;
}

export async function validateSitemap(
	directory: string,
	files?: Iterable<string>
): Promise<number> {
	const [{ urls, xml }, published, paths] = await Promise.all([
		readGeneratedSitemap(directory),
		readFile(join(directory, PUBLIC_SITEMAP)),
		files ?? readdir(directory, { recursive: true }),
	]);
	if (!published.equals(xml)) {
		throw new Error(`${PUBLIC_SITEMAP} does not match the generated sitemap`);
	}

	for (const file of paths) {
		const route = staticPagePath(file);
		if (!route) {
			continue;
		}
		const url = new URL(route, SITE_URL).href;
		if (!urls.has(url)) {
			throw new Error(`${PUBLIC_SITEMAP} is missing ${url}`);
		}
	}
	return urls.size;
}
