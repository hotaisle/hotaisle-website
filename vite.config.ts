import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';
import { validateSitemap } from './scripts/sitemap.ts';
import { httpsWebSockets } from './scripts/vite_https_websockets.ts';

const PROJECT_ROOT = import.meta.dirname;
const LOCAL_PORT = 4174;
const STATIC_DIRECTORY = resolve(PROJECT_ROOT, 'dist-static');

export default defineConfig(async ({ command }) => {
	if (command === 'build') {
		if (!existsSync(resolve(STATIC_DIRECTORY, 'index.html'))) {
			throw new Error(
				'Static site output is missing. Run bun run build before packaging the Worker.'
			);
		}
		await validateSitemap(STATIC_DIRECTORY);
	}

	const https =
		command === 'serve'
			? {
					cert: readFileSync(resolve(PROJECT_ROOT, '.dev-localhost-cert.pem')),
					key: readFileSync(resolve(PROJECT_ROOT, '.dev-localhost-key.pem')),
				}
			: undefined;

	return {
		// Astro and the Worker optimize different dependency graphs concurrently.
		cacheDir: resolve(PROJECT_ROOT, 'node_modules/.vite-worker'),
		define: {
			__dirname: JSON.stringify('/'),
			__filename: JSON.stringify('/worker.js'),
		},
		plugins: [httpsWebSockets(), cloudflare({ types: { generate: false } })],
		preview: { host: 'localhost', https, port: LOCAL_PORT, strictPort: true },
		// Astro owns the static build; copy its audited output without transforming it.
		publicDir: STATIC_DIRECTORY,
		resolve: {
			alias: {
				'@': resolve(PROJECT_ROOT, 'src'),
				'cpu-features': resolve(PROJECT_ROOT, 'src/worker/cpu-features-stub.cjs'),
			},
		},
		server: { host: 'localhost', https, port: LOCAL_PORT, strictPort: true },
	};
});
