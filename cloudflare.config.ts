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
				'/api/model-fit',
				'/api/model-fit/cloud-init.yaml',
				'/api/model-fit/email',
				'/api/terminal',
				'/api/ws',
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
			MODEL_FIT_EMAIL: bindings.sendEmail({
				allowedSenderAddresses: ['support@hotaisle.app'],
			}),
			MODEL_FIT_EMAIL_LIMIT: bindings.rateLimit({
				namespace: '391126105',
				scope: 'global',
				simple: { limit: 3, period: 60 },
			}),
			MODEL_FIT_LIMIT: bindings.rateLimit({
				namespace: '391126106',
				scope: 'global',
				simple: { limit: 20, period: 60 },
			}),
			MACHINE_STATUS_HUB: bindings.durableObject({
				exportName: 'MachineStatusHub',
				worker: 'hotaisle-website',
			}),
		},
		exports: {
			MachineStatusHub: exports.durableObject({ storage: 'sqlite' }),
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
