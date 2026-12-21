<div align="center">
  <img src="public/hotaisle-logo.svg" alt="Hot Aisle Logo" width="400" />
  <br />

# Hot Aisle | AMD Exclusive AI Cloud

**Frictionless access to MI300x GPUs. No Contracts. Just Performance.**
</div>

---

## 🚀 Overview

**Hot Aisle** is a high-performance cloud platform designed to democratize access to supercomputing power. We provide instant, bare-metal and virtual machine access to AMD Instinct™ MI300x accelerators for AI training and inference at a fraction of the cost and complexity of traditional hyperscalers.

This repository contains the frontend application that powers **[hotaisle.xyz](https://hotaisle.xyz)**.

## Hosting

The site is deployed on Cloudflare Workers. Most routes are statically generated, but local and production runtime also include a small Worker surface for realtime machine-status events and websocket fanout.

### Contact and investor inquiries

`/contact` and `/quick-start` share the Contact Us form. `/investors` has a separate investor form. All three pages include a direct email link that works without JavaScript. Both forms send plain-text email from `support@hotaisle.app` to `hello@hotaisle.ai` and set `Reply-To` to the visitor’s email address. Contact messages use the selected topic as the subject. Only investor inquiries include campaign and audience details.

The forms post JSON to `/api/contact-inquiry` and `/api/investor-inquiry` respectively. The Worker validates submissions, shares a rate limit across both forms, and sends mail through the Cloudflare `INQUIRY_EMAIL` binding. No credentials go into the browser. If delivery fails, visitors can retry or use the email link.

In GA4, break down `contact_submit_click` (Send message clicks) and `contact_inquiry_submit` (accepted messages) by **Website CTA placement**: `quick_start` for Quick Start or `contact` for Contact Us. Clicks are not conversions.

GA4 counts `contact_inquiry_submit` and `investor_inquiry_submit` as separate key events only after the mail service returns a message ID. A contact submission is a lead, not a purchase. It has no monetary value and sends no form fields to analytics. The Google tag records `investor_cta_click` and `investor_email_click` separately.

Run `bun run test src/scripts/inquiry-form.test.ts` to exercise both forms with a local test inbox. After deployment, confirm inbox delivery separately for both forms.

## ✨ Key Features

-   **🔥 3D Hero**: A custom, CSS-driven 3D animation.
-   **🎨 Premium UI System**: Built with Tailwind CSS, supporting seamless Light/Dark modes.
-   **⚡ High-Performance Architecture**: Astro generates complete static HTML for every public route with no hydrated React runtime.
-   **🔍 Site-Wide Search**: Integrated Cmd+K command palette for instant navigation across documentation and blogs.
-   **🛡️ Trust & Compliance**: Dedicated security sections highlighting SOC 2 Type 2 compliance and official Dell/AMD partnerships.
-   **📝 Markdown Content Pipeline**: Robust blog and documentation engine powered by raw Markdown files with automated tag and date management.
-   **Quick Start SSH shortcut**: Click the SSH command in the terminal illustration, or focus it and press Enter or Space, to copy the full command to the clipboard.

## 📦 Getting Started

### Installation

1.  **Install dependencies:**

    ```bash
    bun install
    ```

2.  **Run the development server:**

    ```bash
    bun run dev
    ```

    Open [https://localhost:4174](https://localhost:4174) to view the application.

### Local development notes

- `bun run dev` starts Astro on HTTPS at `https://localhost:4174`.
- Local TLS certs are generated automatically if `.dev-localhost-cert.pem` or `.dev-localhost-key.pem` are missing.
- Local-only `.dev*` files are ignored by git and excluded from the static output.
- Blog images under `src/content/blog/assets` are mirrored into `public/assets/blog` before Astro builds so `/assets/blog/...` remains stable.
- Image generation can update tracked AVIF/WebP derivatives without changing their JPEG sources. Review and include those matching derivatives in media releases; CI skips image encoding.
- Astro content collections load and validate blog and policy Markdown during development and static builds.
- The `/policies` index uses the same resource list as Quick Start. Horizontal dividers separate adjacent links, not the introduction or the list edges.
- Policy detail pages use Astro’s Markdown heading IDs for the sticky desktop table of contents and the collapsible mobile list. Scrolling highlights the current heading in both the body and the table of contents, and updates the URL fragment without adding a browser history entry. Activate the heading text or its `#` to copy the permalink without scrolling; the confirmation appears above the live capacity alerts. Keep the frontmatter’s `lastModified` date (YYYY-MM-DD) above the text-column divider, not in the policy body.
- `bun run typecheck` generates Astro's content types with `astro sync`, then checks TypeScript and `.astro` components together. TypeScript 7.1 runs the pinned `@astrojs/ts-content-mapper` with `--runExternalCode`.
- The homepage plays “The Night Shift” data center advertisement (`public/assets/home/the-night-shift-v3.mp4`) on demand, with an eagerly loaded poster from the opening hands-at-the-keyboard shot. The video URL is fingerprinted at build time so returning visitors receive the latest cut. The score pairs a steady backbeat with electric piano, bass, and guitar, then resolves as the closing card invites viewers to launch their first GPU at `console.hotaisle.app`. The score uses [GarageBand Apple Loops](https://support.apple.com/en-us/102034); only the finished video is distributed. Quick Start and the Console blog post retain the separate narrated walkthrough.
- The homepage introduces the platform’s provision, meter, grow, and support capabilities before explaining hotOS, our own platform operating system. hotOS does not use Kubernetes; customers may run Kubernetes on top or run workloads directly. Check layout changes at 320px, 390px, 768px, and desktop widths. Keep grid tracks shrinkable, wrap long article URLs, and use one page-level H1 with H2/H3 headings in blog bodies.
- Social previews use the site's light palette and bundled fonts, with page-specific 1200×630 PNG cards defined in `src/lib/social-images.ts`. Run `bun run generate:social` with Chrome installed after changing card copy, the logo, fonts, or colors; commit the PNG and matching WebP/AVIF files together. Bump `SOCIAL_IMAGE_VERSION` when replacing published artwork so social crawlers receive a new image URL. Article-specific blog covers remain unchanged.

### Useful scripts

- `bun run check` runs formatting, import and Tailwind checks, TypeScript, and Astro diagnostics.
- `bun run test` runs the test suite.
- `bun run build` generates and validates all Astro static pages used for deploys. `/sitemap.xml` lists public pages directly unless the site needs multiple sitemap files. Both the build and Worker packaging reject an empty sitemap or one that omits a page.
- `bun run build:worker` bundles the Worker and copies the existing `dist-static` output into `.cloudflare/output` for deployment.
- `bun run lighthouse` builds and audits the static site, then writes the reports to `dist-static/lighthouse`.
- `bun run ci` runs the complete local equivalent of the CI validation job, including Lighthouse.
- `bun run deploy` packages the existing `dist-static` output and deploys it through `cf deploy --prebuilt`. GitHub Actions builds, validates, audits, and then deploys that exact static output on pushes to `main`.
- `bun run generate:mermaid` refreshes committed Mermaid diagram assets after diagram source changes.
- `bun run preview` builds the site, refreshes Lighthouse only when relevant inputs changed, includes the reports at `/lighthouse`, and serves the complete static output with the local Cloudflare Worker over HTTPS at `https://localhost:4174`.
- `bun run machine-status:local` posts a sample machine-status event to the local Worker.
- `bun run machine-status:production` opens the production websocket, posts production machine-status events, and waits for matching broadcasts.

### Previewing with the Worker (WSS / machine-status)

`bun run preview` generates the production-equivalent site, reuses the last complete Lighthouse report set when its inputs are unchanged, then packages and previews the deployment with the Cloudflare Vite plugin and generated localhost TLS certificate. The preview serves the static assets, reports, and these Worker endpoints from the same origin:

```bash
bun run preview
```

- `POST /api/machine-status`
- `GET /api/ws`

Preview cannot run alongside `bun run dev` because both use port 4174.

Cloudflare configuration lives in `cloudflare.config.ts`; `vite.config.ts` configures Worker bundling, static assets, and local HTTPS. The `cf` CLI and Cloudflare Vite v2 plugin are pinned to matching release candidates. CI uses Node.js 24.22.3 to meet the `cf` CLI's Node.js 24.22.0 minimum on the Node.js 24 LTS line. Worker development and builds invoke Vite directly so framework detection does not select Astro's separate static-site commands. Declare Worker secrets in `cloudflare.config.ts` with `bindings.secret()`; set local values in the ignored `.dev.vars` file. Generated deployment output and local state live in the ignored `.cloudflare` directory.

### Realtime machine-status events

The local Worker exposes:

- `POST /api/machine-status`
- `GET /api/ws`

`POST /api/machine-status` expects the shared secret header:

```text
x-hotaisle-auth: <secret>
```

Local dev defaults:

- URL: `https://localhost:4174/api/machine-status`
- Secret: `dev-secret`

Payloads:

```json
{ "type": "bm", "status": "deleted" }
```

```json
{ "type": "vm", "gpuCount": 4, "status": "reserved" }
```

Test from the repo with:

```bash
bun run machine-status:local
bun run machine-status:local bm reserved
bun run machine-status:local vm reserved 4
```

Optional overrides:

```bash
HOTAISLE_WEBSITE_SECRET=your-secret \
HOTAISLE_MACHINE_STATUS_URL=https://localhost:4174/api/machine-status \
bun run machine-status:local vm deleted 8
```

### Production machine-status probe

The production Worker exposes:

- `POST https://hotaisle.xyz/api/machine-status`
- `GET wss://hotaisle.xyz/api/ws`

To verify that production `reserved` and `deleted` events are both broadcast to connected websocket clients, run:

```bash
HOTAISLE_WEBSITE_SECRET=your-production-secret \
bun run machine-status:production
```

Single-event examples:

```bash
HOTAISLE_WEBSITE_SECRET=your-production-secret \
bun run machine-status:production bm reserved
```

```bash
HOTAISLE_WEBSITE_SECRET=your-production-secret \
bun run machine-status:production vm deleted 8
```

VM two-event example:

```bash
HOTAISLE_WEBSITE_SECRET=your-production-secret \
bun run machine-status:production vm all 8
```

Optional timeout override:

```bash
HOTAISLE_WEBSITE_SECRET=your-production-secret \
HOTAISLE_MACHINE_STATUS_TIMEOUT_MS=15000 \
bun run machine-status:production
```

## 📂 Project Structure

```
hotaisle-website/
├── public/              # Static assets served directly by Vite/Worker
│   └── assets/blog/     # Generated mirror of src/content/blog/assets for local dev
├── scripts/             # Build, content, and maintenance scripts
├── src/
│   ├── components/      # Reusable UI components
│   │   ├── home/        # Homepage specific (PyramidHero, SecuritySection)
│   │   └── layout/      # Sidebar, Header, Footer
│   ├── content/         # Markdown content and source blog assets
│   ├── lib/             # Utility functions
│   ├── pages/           # Astro static routes
│   ├── scripts/         # Browser-side initialization scripts
│   ├── styles/          # Global and route-specific styles
│   └── worker/          # Cloudflare Worker entrypoint and Durable Object
├── cloudflare.config.ts # Cloudflare Worker config
├── vite.config.ts       # Worker build and local HTTPS config
└── dist-static/         # Generated deploy output
```

## 🎨 Branding

The **Hot Aisle** brand is defined by:

-   **Hot Aisle**: Name is "Hot Aisle"
-   **Primary Color**: Hot Orange
-   **Light Theme Orange**: `#ce4c11` (WCAG AA on white)
-   **Dark Theme Orange**: `#e46711` (WCAG AA on dark surfaces)
-   **Secondary**: Neutral Grays / Dark Mode Black
-   **Aesthetic**: "Glassy", Technical, Premium, Minimalist.

## Contributions

All commits must be verified. If you don't set that up first, I have to uncheck the box and then recheck it.

<img width="1192" height="145" alt="image" src="https://github.com/user-attachments/assets/ab086c4a-d0b8-44f9-bafd-8d3554be5855">

---

<div align="center">
	<sub>Built with ❤️ by the Hot Aisle Team</sub>
</div>
