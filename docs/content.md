# Site content and design

Hot Aisle offers AMD Instinct MI300X GPUs on virtual machines and bare metal for AI training and inference. The homepage introduces provisioning, metering, growth and support before explaining hotOS, the platform operating system. hotOS does not use Kubernetes. Customers can run Kubernetes on top or run workloads directly.

## Design and navigation

- Write the name **Hot Aisle**. Use the [Hot Aisle logo](../public/hotaisle-logo.svg) and Hot Orange with neutral grays and dark surfaces. The light theme uses `#ce4c11` on white and the dark theme uses `#e46711` on dark surfaces.
- Tailwind CSS provides the light and dark themes. The homepage uses a CSS-driven 3D data center animation. Keep the layout minimal and use translucent surfaces sparingly.
- Check layouts at 320px, 390px, 768px and desktop widths. Keep grid tracks shrinkable and allow long URLs to wrap.
- The Command+K search palette covers site pages, documentation and blog posts. Security sections cover SOC 2 Type 2 compliance and the Dell and AMD partnerships.
- In Quick Start, click the SSH command in the terminal illustration or focus it and press Enter or Space to copy the full command.

## Blog and policies

Astro content collections load and validate Markdown during development and static builds. Blog dates and tags come from the article metadata. Use one page-level H1 and H2/H3 headings in article bodies.

The `/policies` index shares its resource list with Quick Start. Use horizontal dividers between adjacent links only, not around the introduction or the list.

Policy pages use Astro's Markdown heading IDs for the sticky desktop table of contents and collapsible mobile list. Scrolling highlights the current heading in the article and navigation, and replaces the URL fragment without adding a history entry. Activating a heading or its `#` copies the permalink without scrolling. The confirmation appears above live capacity alerts.

Keep `lastModified` in the policy frontmatter as `YYYY-MM-DD`. Display it above the text-column divider, not in the policy body.

## Images and diagrams

Edit blog images in `src/content/blog/assets/`, not `public/assets/blog/`. Development and builds mirror the source files to keep `/assets/blog/...` URLs stable.

If a header loses detail at card size, add a 16:10 `thumbnail.png` or `thumbnail.jpg` beside it. Add `thumbnail-dark.png` or `thumbnail-dark.jpg` for a dark variant. These images appear only on the blog index, not in the article or its social preview.

- `bun run generate:images` can update tracked AVIF and WebP files even when the JPEG source hasn't changed. Review and include matching variants in media releases. CI skips image encoding.
- `bun run generate:mermaid` refreshes committed diagrams after changes to their source.
- `bun run generate:social` requires Chrome. Run it after changing card copy, the logo, fonts or colors. Commit the PNG and matching WebP and AVIF files together.

Social previews use the light palette, bundled fonts and page-specific 1200×630 PNG cards defined in [social-images.ts](../src/lib/social-images.ts). Bump `SOCIAL_IMAGE_VERSION` when replacing published artwork so crawlers receive a new URL. Article-specific blog covers remain unchanged.

## Homepage video

[The Night Shift](../public/assets/home/the-night-shift-v3.mp4) plays on demand. The poster loads eagerly and shows the opening shot of hands at a keyboard. The build fingerprints the video URL so returning visitors get the latest cut.

The score uses a steady backbeat, electric piano, bass and guitar. It resolves as the closing card invites viewers to launch their first GPU at [console.hotaisle.app](https://console.hotaisle.app). The music uses [GarageBand Apple Loops](https://support.apple.com/en-us/102034). Distribute only the finished video.

Quick Start and the Console blog post use a separate narrated walkthrough.
