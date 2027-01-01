import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import type { Connect } from 'vite';
import { publishSitemap, SITE_URL } from './scripts/sitemap.ts';
import { wtermSourceMaps } from './scripts/vite_wterm_sourcemaps.ts';

const LOCAL_TLS_CERT_PATH = path.resolve(import.meta.dirname, './.dev-localhost-cert.pem');
const LOCAL_TLS_KEY_PATH = path.resolve(import.meta.dirname, './.dev-localhost-key.pem');
const DEV_SERVER_PORT = 4174;
const DEV_WORKER_PORT = 4175;
const HISTORY_DIR = path.resolve(import.meta.dirname, 'src/data/recipes/history');
const RECIPE_SITE = path.resolve(import.meta.dirname, 'scripts/recipe_history_site.ts');
const LEGACY_PAGE =
	/^\/(?:(?<benchmarks>benchmarks-and-analysis)|recipes(?<model>\/[^/?]+)?)\/?(?<query>\?.*)?$/u;
const hasLocalTlsCertificate = existsSync(LOCAL_TLS_CERT_PATH) && existsSync(LOCAL_TLS_KEY_PATH);
const localHttpsOptions = hasLocalTlsCertificate
	? {
			cert: readFileSync(LOCAL_TLS_CERT_PATH),
			key: readFileSync(LOCAL_TLS_KEY_PATH),
		}
	: undefined;

// Mirror public/_redirects in Astro dev, which doesn't serve Cloudflare rules.
const redirectLegacyPages: Connect.NextHandleFunction = (request, response, next) => {
	const parts = request.url?.match(LEGACY_PAGE)?.groups;
	if (!parts) {
		next();
		return;
	}
	const { benchmarks, model = '', query = '' } = parts;
	const destination = benchmarks ? '/will-it-fit' : `/private-inference${model}`;
	response.writeHead(301, { Location: `${destination}${query}` });
	response.end();
};

export default defineConfig({
	build: {
		format: 'directory',
		inlineStylesheets: 'always',
	},
	compressHTML: true,
	integrations: [
		react(),
		sitemap(),
		{
			hooks: {
				'astro:build:done': async ({ dir }) => {
					await publishSitemap(fileURLToPath(dir));
				},
			},
			name: 'public-sitemap',
		},
	],
	outDir: './dist-static',
	output: 'static',
	prefetch: true,
	server: {
		host: 'localhost',
		port: DEV_SERVER_PORT,
	},
	site: SITE_URL,
	trailingSlash: 'never',
	vite: {
		optimizeDeps: {
			// Astro scans all TSX files, including colocated Bun tests.
			entries: ['!src/**/*.test.*'],
			exclude: ['@wterm/core', '@wterm/dom', '@wterm/ghostty'],
		},
		plugins: [
			wtermSourceMaps(),
			tailwindcss(),
			{
				apply: 'serve',
				name: 'recipe-history-reload',
				hotUpdate({ file, modules }) {
					// readBatches reads the archive from disk, outside Vite’s import graph.
					if (file.endsWith('.json') && path.dirname(file) === HISTORY_DIR) {
						const site = this.environment.moduleGraph.getModulesByFile(RECIPE_SITE);
						if (site?.size) {
							return [...modules, ...site];
						}
					}
				},
			},
			{
				configureServer: (server) => () => {
					// Handle old bookmarks before Astro rejects trailing slashes.
					server.middlewares.stack.unshift({ handle: redirectLegacyPages, route: '' });
				},
				enforce: 'post',
				name: 'legacy-page-redirects',
			},
		],
		resolve: {
			alias: {
				'@': path.resolve(import.meta.dirname, './src'),
			},
		},
		server: {
			https: localHttpsOptions,
			proxy: {
				'/api': {
					secure: false,
					target: `https://localhost:${DEV_WORKER_PORT}`,
					ws: true,
				},
			},
			strictPort: true,
		},
	},
});
