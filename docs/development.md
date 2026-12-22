# Development and deployment

Astro generates the public pages as static HTML without a hydrated React runtime. Cloudflare Workers serves the site and handles [inquiries](inquiries.md), [model lookups and cloud-init downloads](inference.md), and [live machine status](machine-status.md).

## Run locally

Use Bun from the repository root. The [package manifest](../package.json) pins the package manager and dependencies. The [CI workflow](../.github/workflows/ci.yml) lists the Node.js and Bun versions used for deployment.

```bash
bun install
bun run dev
```

Open [https://localhost:4174](https://localhost:4174). The development command starts Astro and the local Worker, generates missing `.dev-localhost-cert.pem` and `.dev-localhost-key.pem` files, and prepares [site images](content.md). Local `.dev*` files are ignored by Git and excluded from static output.

Declare Worker secrets with `bindings.secret()` in [cloudflare.config.ts](../cloudflare.config.ts). Put local values in `.dev.vars`. The ignored `.cloudflare/` directory holds local state and deployment output.

## Checks and builds

| Command                | What it does                                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `bun run check`        | Checks formatting, imports, Tailwind classes, TypeScript and Astro components.                                                                               |
| `bun run typecheck`    | Generates content types with `astro sync`, then checks TypeScript and `.astro` files using the pinned `@astrojs/ts-content-mapper` with `--runExternalCode`. |
| `bun run test`         | Runs the test suite. Append a test file path for a focused run.                                                                                              |
| `bun run build`        | Generates images, builds the static site in `dist-static/` and validates the output.                                                                         |
| `bun run lighthouse`   | Builds and audits the static site, writing reports to `dist-static/lighthouse/`.                                                                             |
| `bun run build:worker` | Bundles the Worker and copies the existing static output into `.cloudflare/output/`.                                                                         |
| `bun run ci`           | Runs the full CI validation sequence, including Lighthouse and Worker packaging.                                                                             |

`/sitemap.xml` lists public pages directly unless multiple sitemap files are needed. Both the static build and Worker packaging reject an empty sitemap or one missing a public page.

## Preview and deploy

Stop `bun run dev` before running `bun run preview`. Both use port 4174. Preview builds the site, reuses complete Lighthouse reports when their inputs are unchanged, and serves the static pages, `/lighthouse` and Worker endpoints together over HTTPS. Use the [machine-status probes](machine-status.md) to check WebSocket broadcasts.

[vite.config.ts](../vite.config.ts) configures Worker bundling, static assets and HTTPS. Worker development and builds call Vite directly so framework detection doesn't select Astro's static-site commands. Keep the Cloudflare Vite plugin and `cf` CLI versions compatible.

On pushes to `main`, [GitHub Actions](../.github/workflows/README.md) validates and audits the site before deploying it. `bun run deploy` packages the existing `dist-static/` output and runs `cf deploy --prebuilt`. It does not rebuild the site.

## Repository layout

| Path                | Contents                                                                          |
| ------------------- | --------------------------------------------------------------------------------- |
| `docs/`             | Contributor guides                                                                |
| `public/`           | Static files, including the generated `assets/blog/` mirror                       |
| `scripts/`          | Build, content and maintenance scripts                                            |
| `src/components/`   | Reusable UI, homepage sections in `home/`, and navigation and footer in `layout/` |
| `src/content/`      | Blog and policy Markdown and source blog assets                                   |
| `src/data/recipes/` | Model, image and serving recipe configuration                                     |
| `src/lib/`          | Shared site logic                                                                 |
| `src/pages/`        | Astro routes                                                                      |
| `src/scripts/`      | Browser scripts                                                                   |
| `src/styles/`       | Global and route-specific styles                                                  |
| `src/worker/`       | Worker entry point, API handlers and Durable Object                               |
| `dist-static/`      | Generated static deployment output                                                |

## Contributing

All commits must be signed and verified. Set up signing before contributing so the [verified commit requirement](https://github.com/user-attachments/assets/ab086c4a-d0b8-44f9-bafd-8d3554be5855) can stay enabled.
