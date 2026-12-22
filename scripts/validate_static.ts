import { access, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { SITE_URL, staticPagePath, validateSitemap } from './sitemap.ts';

const PROJECT_ROOT = path.join(import.meta.dirname, '..');
const STATIC_OUTPUT_DIRECTORY = path.join(PROJECT_ROOT, 'dist-static');
const HTML_EXTENSION = '.html';
const MINIMUM_EXPECTED_PAGE_COUNT = 20;
const FORBIDDEN_FRAMEWORK_MARKERS = [
	'__VINEXT',
	'/_next/static/',
	'bootstrap.rsc',
	'react-server-dom',
	'vinext',
] as const;
const REQUIRED_OPEN_GRAPH_PROPERTIES = [
	'og:description',
	'og:image',
	'og:image:alt',
	'og:locale',
	'og:site_name',
	'og:title',
	'og:type',
	'og:url',
] as const;
const REQUIRED_TWITTER_NAMES = [
	'twitter:card',
	'twitter:creator',
	'twitter:description',
	'twitter:image',
	'twitter:image:alt',
	'twitter:site',
	'twitter:title',
] as const;
const TAG_ATTRIBUTE_REGEX =
	/(?<name>[^\s=]+)(?:\s*=\s*(?:"(?<doubleQuoted>[^"]*)"|'(?<singleQuoted>[^']*)'|(?<unquoted>[^\s>]+)))?/gu;
const LINK_TAG_REGEX = /<link\b[^>]*>/gu;
const META_TAG_REGEX = /<meta\b[^>]*>/gu;
const HREF_REGEX = /\shref=(?:"(?<doubleQuoted>[^"]+)"|'(?<singleQuoted>[^']+)')/gu;

interface HtmlDocument {
	html: string;
	relativePath: string;
}

const generatedHtmlDocuments = await readHtmlDocuments();
if (generatedHtmlDocuments.length < MINIMUM_EXPECTED_PAGE_COUNT) {
	throw new Error(
		`Astro generated ${generatedHtmlDocuments.length} pages; expected at least ${MINIMUM_EXPECTED_PAGE_COUNT}`
	);
}

assertNoForbiddenFrameworkMarkers(generatedHtmlDocuments);
assertCompleteSocialMetadata(generatedHtmlDocuments);
const searchIndex: { url: string }[] = JSON.parse(
	await readFile(path.join(STATIC_OUTPUT_DIRECTORY, 'search-index.json'), 'utf8')
);
const searchPaths = new Set(searchIndex.map(({ url }) => url));
for (const { relativePath } of generatedHtmlDocuments) {
	const route = staticPagePath(relativePath);
	if (route && !searchPaths.has(route)) {
		throw new Error(`${route} is missing from the site search index`);
	}
}
await assertInternalLinksResolve(generatedHtmlDocuments);
const sitemapCount = await validateSitemap(
	STATIC_OUTPUT_DIRECTORY,
	generatedHtmlDocuments.map(({ relativePath }) => relativePath)
);

console.log(
	`Validated ${generatedHtmlDocuments.length} static HTML pages and ${sitemapCount} sitemap URLs.`
);

async function readHtmlDocuments(): Promise<HtmlDocument[]> {
	const entries = await readdir(STATIC_OUTPUT_DIRECTORY, { recursive: true });
	const htmlPaths = entries.filter((entry) => entry.endsWith(HTML_EXTENSION));

	return await Promise.all(
		htmlPaths.map(async (relativePath) => ({
			html: await readFile(path.join(STATIC_OUTPUT_DIRECTORY, relativePath), 'utf8'),
			relativePath,
		}))
	);
}

function assertNoForbiddenFrameworkMarkers(documents: readonly HtmlDocument[]): void {
	for (const { html, relativePath } of documents) {
		const marker = FORBIDDEN_FRAMEWORK_MARKERS.find((candidate) =>
			html.toLowerCase().includes(candidate.toLowerCase())
		);
		if (marker) {
			throw new Error(`${relativePath} contains obsolete framework marker ${marker}`);
		}
	}
}

function assertCompleteSocialMetadata(documents: readonly HtmlDocument[]): void {
	const incompletePages: string[] = [];

	for (const { html, relativePath } of documents) {
		const metaAttributes = [...html.matchAll(META_TAG_REGEX)].map(([tag]) =>
			getTagAttributes(tag)
		);
		const linkAttributes = [...html.matchAll(LINK_TAG_REGEX)].map(([tag]) =>
			getTagAttributes(tag)
		);
		const openGraphProperties = new Set(
			metaAttributes
				.map(({ property }) => property)
				.filter((value): value is string => value !== undefined)
		);
		const twitterNames = new Set(
			metaAttributes
				.map(({ name }) => name)
				.filter((value): value is string => value !== undefined)
		);
		const canonical = linkAttributes.find(({ rel }) => rel === 'canonical')?.href;
		const route = staticPagePath(relativePath);
		if (route && canonical !== new URL(route, SITE_URL).href) {
			throw new Error(`${route} has an incorrect canonical URL: ${canonical}`);
		}
		const missingFields = [
			...(canonical ? [] : ['canonical link']),
			...REQUIRED_OPEN_GRAPH_PROPERTIES.filter(
				(property) => !openGraphProperties.has(property)
			),
			...REQUIRED_TWITTER_NAMES.filter((name) => !twitterNames.has(name)),
		];

		if (missingFields.length > 0) {
			incompletePages.push(`${relativePath}: ${missingFields.join(', ')}`);
		}
	}

	if (incompletePages.length > 0) {
		throw new Error(`Static pages are missing metadata:\n${incompletePages.join('\n')}`);
	}
}

async function assertInternalLinksResolve(documents: readonly HtmlDocument[]): Promise<void> {
	const internalLinks = new Map<string, { href: string; relativePath: string }>();

	for (const { html, relativePath } of documents) {
		for (const match of html.matchAll(HREF_REGEX)) {
			const href = match[1] ?? match[2];
			if (!href?.startsWith('/') || href.startsWith('//')) {
				continue;
			}

			const targetPath = toStaticOutputPath(href);
			if (!targetPath) {
				continue;
			}

			internalLinks.set(`${relativePath} -> ${href}`, { href: targetPath, relativePath });
		}
	}

	const checkedLinks = await Promise.all(
		[...internalLinks.entries()].map(async ([description, { href }]) => {
			const exists = await access(href)
				.then(() => true)
				.catch(() => false);
			return exists ? null : description;
		})
	);
	const missingLinks = checkedLinks.filter((link): link is string => link !== null);

	if (missingLinks.length > 0) {
		throw new Error(`Static pages contain broken internal links:\n${missingLinks.join('\n')}`);
	}
}

function toStaticOutputPath(href: string): string | null {
	const { pathname } = new URL(href, SITE_URL);
	const decodedPathname = decodeURIComponent(pathname);

	if (decodedPathname.startsWith('/api/')) {
		return null;
	}

	if (decodedPathname === '/') {
		return path.join(STATIC_OUTPUT_DIRECTORY, 'index.html');
	}

	const relativePath = decodedPathname.replace(/^\/|\/$/gu, '');
	if (!relativePath) {
		return path.join(STATIC_OUTPUT_DIRECTORY, 'index.html');
	}

	if (path.extname(relativePath)) {
		return path.join(STATIC_OUTPUT_DIRECTORY, relativePath);
	}

	return path.join(STATIC_OUTPUT_DIRECTORY, relativePath, 'index.html');
}

function getTagAttributes(tag: string): Partial<Record<string, string>> {
	const attributes: Record<string, string> = {};
	const tagBody = tag.slice(tag.indexOf(' ') + 1, tag.lastIndexOf('>'));

	for (const match of tagBody.matchAll(TAG_ATTRIBUTE_REGEX)) {
		const [, name, doubleQuotedValue, singleQuotedValue, unquotedValue] = match;
		if (!name) {
			continue;
		}

		attributes[name.toLowerCase()] =
			doubleQuotedValue ?? singleQuotedValue ?? unquotedValue ?? '';
	}

	return attributes;
}
