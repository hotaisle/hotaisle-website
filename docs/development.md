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

Successful local `bun run check`, `bun run generate:vllm` and `bun run generate:inferencex` runs automatically save changes to pinned Will It Fit launches, workloads and new test results. Recording a benchmark with `bun run scripts/recipe_history.ts record <batch.json>` captures pending changes in the same snapshot. Include any new files under `src/data/recipes/history/` with the recipe or result changes. `bun run ci` and GitHub Actions check for missing snapshots without writing them.

`bun run scripts/recipe_history.ts plan` prints the InferenceX matrix for one eight-MI300X host. It does not connect to a machine, schedule jobs or start tests. Run only after approval, one point at a time on an idle machine. Start a fresh server for each point, check readiness, then run the separate client. Four-GPU profiles use devices 0–3. AgentX throughput profiles disable output parsers and simulate draft acceptance; **never use these experimental servers for normal inference**. Record the plan's exact `revisionId` and `workloadId`, UTC time, actual system and client versions, samples and failures. Keep the linked `publishedReference` separate from measured results.

`bun run scripts/recipe_history.ts comparisons` prints a **read-only draft**, not a queue. It groups current configurations by pinned weights and GPU budget, lists unmatched launches and live recipes needing pins, and proposes a `record` for new groups. The reviewed live vLLM profiles use our pinned stable or nightly build instead of the upstream tag. Review the exact builds before approval. To compare other builds or engines, supply their immutable revision IDs in a comparison definition. Only after approval, save the desired definitions and any new experiment revisions with `record`. Reuse the definition for later rounds; changing a build, workload or candidate list requires a new definition.

`bun run scripts/recipe_history.ts compare [comparisonId]` reports each round and concurrency separately. For each revision, record one attempt with `comparison: { id, round, inputSha256 }` (same round name and SHA-256 of the exact replayed request batches). Use a fresh server, identical warmups and identical inputs. Put the host ID and GPU partition in `system.hardware.hostId` and `partition`, driver and client versions in `system.software.driver` and `client`, and include `nodes`, `bareMetal` and `accelerator`. Keep engine-specific libraries in the revision. Missing, duplicate, failed, supplemental or mismatched attempts cannot win. The default compares aggregate output tokens/s including prefill at 1, 16 and 64 concurrent requests. Record `statistic: "median"` with all three raw samples after one warmup. A lead below 2% over the runner-up is a tie, not a universal speed claim.

`/sitemap.xml` lists public pages directly unless multiple sitemap files are needed. Both the static build and Worker packaging reject an empty sitemap or one missing a public page.

## Recipe sweep measurements

For an **approved** sweep, use [the benchmark client](../scripts/recipe_benchmark.py) after the runner has checked the model on a fresh, dedicated server. It needs Python 3.10+ and no packages. It doesn't start a server or publish history. Use a new output directory **outside the repository** for each attempt:

```sh
python3 -B scripts/recipe_benchmark.py --engine vllm --port 8000 --model "$SERVED_MODEL" --out "$RUN_DIR/benchmark" --bare-metal
```

The CLI uses loopback. A Python runner on an isolated bridge can call `benchmark("host:port", model, folder, engine=engine, bare_metal=True, scheduler_slots=slots)` with a new `Path` and the verified runtime slot limit or `None`. Only specify `--bare-metal` on bare metal. Enable `/metrics` on the approved launch (vLLM statistics, `sglang` with `--enable-metrics`, `llama.cpp` with `--metrics`).

- `rates.jsonl` and `measure.json` retain the nonstreaming 512-in/128-out test (seed 47). Use `measure.json`'s `points` and `inputSha256` for throughput comparisons. The digest covers each prompt batch as compact JSON followed by a newline, including warmups.
- `latency.jsonl` and `latency.json` contain a separate streaming pass (seed 48), with the same loads and warmups. Request clocks start at send. TTFT ends at first token delivery, TPOT is first-to-last delivery time divided by 127, and end-to-end latency ends at `[DONE]` or the native llama.cpp stop event. Inter-token latency pools intervals from individually delivered tokens only. Grouped deliveries retain chunk gaps; text-only responses report first text instead of token timing. Nearest-rank p50/p95/p99 exclude warmups. Check counts: at concurrency 1 there are just three measured requests.
- Scheduler gauges are sampled during streaming, not during throughput measurement. For non-idle samples, `activeSharePct` is running / (running + queued). Supply `--scheduler-slots` only with a verified effective request limit (including runtime caps) to also get `batchSlotUtilizationPct`. These are scheduler observations, not per-kernel batch sizes or GPU utilization. Missing or ambiguous gauges don't imply zero load.

Run `bun run test scripts/recipe_benchmark.test.ts` for offline fixtures only.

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
