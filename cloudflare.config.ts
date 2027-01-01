import { bindings, defineConfig, exports } from 'cf/config';

export default defineConfig(({ mode }) => ({
	worker: {
		assets: {
			htmlHandling: 'drop-trailing-slash',
			notFoundHandling: '404-page',
			runWorkerFirst: [
				'/api/attribution',
				'/api/contact-inquiry',
				'/api/investor-inquiry',
				'/api/machine-status',
				'/api/mcp',
				'/api/model-fit',
				'/api/model-fit/cloud-init.yaml',
				'/api/site-metrics',
				'/api/terminal',
				'/api/ws',
				'/private-inference',
				'/private-inference.html',
				'/private-inference/*',
				'/recipes',
				'/recipes.html',
				'/recipes/*',
				'/tinygrad',
				'/tinygrad.html',
				'/tinygrad/*',
				'/will-it-fit',
				'/will-it-fit.html',
				'/will-it-fit/*',
			],
		},
		compatibilityDate: '2026-07-26',
		compatibilityFlags: ['nodejs_compat'],
		domains: ['hotaisle.xyz', 'www.hotaisle.xyz', 'blog.hotaisle.xyz', 'mta-sts.hotaisle.xyz'],
		entrypoint: './src/worker/index.ts',
		env: {
			ASSETS: bindings.assets(),
			ATTRIBUTION_QUEUE: bindings.queue({ name: 'hotos-attribution' }),
			ATTRIBUTION_LIMIT: bindings.rateLimit({
				namespace: '391126104',
				simple: { limit: 60, period: 60 },
			}),
			HOTAISLE_WEBSITE_SECRET: bindings.secret(),
			IMAGES: bindings.images({}),
			INQUIRY_DEV_ORIGIN: mode === 'development' && bindings.text('https://localhost:4174'),
			INQUIRY_EMAIL: bindings.sendEmail({
				allowedDestinationAddresses: ['hello@hotaisle.ai'],
				allowedSenderAddresses: ['support@hotaisle.app'],
			}),
			INQUIRY_RATE_LIMIT: bindings.rateLimit({
				namespace: '391126103',
				simple: { limit: 4, period: 60 },
			}),
			MCP_RATE_LIMIT: bindings.rateLimit({
				namespace: '391126105',
				simple: { limit: 60, period: 60 },
			}),
			MODEL_FIT_LIMITS: bindings.durableObject({
				exportName: 'ModelFitLimiter',
				worker: 'hotaisle-website',
			}),
			MACHINE_STATUS_HUB: bindings.durableObject({
				exportName: 'MachineStatusHub',
				worker: 'hotaisle-website',
			}),
		},
		exports: {
			MachineStatusHub: exports.durableObject({ storage: 'sqlite' }),
			ModelFitLimiter: exports.durableObject({ storage: 'sqlite' }),
		},
		name: 'hotaisle-website',
		observability: {
			enabled: true,
			headSamplingRate: 1,
			issues: { enabled: true },
			logs: { enabled: true, invocationLogs: true },
			traces: { enabled: true },
		},
	},
}));
