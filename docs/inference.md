# Model sizing and private inference

The homepage and [Will it fit?](https://hotaisle.xyz/will-it-fit) share a memory and cost estimator. The calculator's serving recipes download weights over the network. The [private inference demos](#private-inference-demos) run the model in an isolated container.

## Memory estimates

Presets work locally. For other public models, `POST /api/model-fit` reads Hugging Face safetensors metadata and `config.json` or Mistral's `params.json` at the same revision. Estimates assume full contexts, a BF16 KV cache and room for the inference engine. Rates come from [pricing.ts](../src/lib/pricing.ts). The calculator does not check live availability or validate the hardware.

Choose vLLM or SGLang to copy launch commands for supported models. Only reviewed calculator presets can be emailed. vLLM reserves 10% plus 8 GB per GPU. SGLang uses 85% for weights and KV cache. Both bind to localhost.

The [GLM-5.2 FP8](https://huggingface.co/zai-org/GLM-5.2-FP8) and [FP8 PTPC](https://huggingface.co/ginsongsong/GLM-5.2-FP8-PTPC) recipes use SGLang only, on eight GPUs in SPX mode. Check the partition with `rocm-smi --showcomputepartition` before starting.

### Checkpoint handling

For pre-quantized, GLM MoE DSA or native Mistral checkpoints, the calculator uses published weight file sizes instead of converting parameter counts. Include `"supportsCheckpoints": true` in the lookup request to accept these results. GLM MoE DSA also requires `"supportsMla": true`. Otherwise the API asks older calculators to refresh rather than returning incompatible data. Apart from the two GLM recipes above, these checkpoints are estimate-only.

- GLM-5.2 estimates assume tensor parallelism with a compressed BF16 cache on each GPU. Only layers with their own index store FP8 index keys and scales.
- NemoChonk estimates cover text only, with FP8 sparse attention and index storage per token and recurrent state per request. Runtime unpacking, images and speculative decoding can require additional memory.

## Serving recipes

Pick a reviewed MI300X configuration from the [recipe menu](https://hotaisle.xyz/will-it-fit#serving-recipes) or paste a model page URL. Choose MI300X on the source page when available. Check the checkpoint, GPU count and rental minimum before launching.

- [vLLM Recipes](https://recipes.vllm.ai/browse?q=mi300x): paste a link to load current commands from the [vLLM Recipes API](https://recipes.vllm.ai/api). Example: [Inkling 2 Small MXFP8](https://recipes.vllm.ai/thinkingmachines/Inkling-2-Small-MXFP8?hardware=mi300x).
- [SGLang Cookbook](https://docs.sglang.io/cookbook/browse/by-modality): search for `mi300x` and open a model before copying the URL. For [GLM-5.3-Flash](https://docs.sglang.io/cookbook/autoregressive/GLM/GLM-5.3-Flash#mi300x-and-mi325x-deployment-measured-with-semianalysis-inferencex), use the four-GPU setup below the hardware selector, not the B300 settings.

Live vLLM recipe imports recognize underscore option names and use the final values for repeated GPU and port options. Abbreviated control options and external configuration files are rejected because their complete configuration cannot be checked here. Use the original guide for those configurations.

### Cloud-init for VMs

Cloud-init is a tool that sets up a virtual machine (VM) the first time it starts. It reads instructions from a text file written in YAML. For these recipes, the file creates a script to start your model server so you don’t have to enter the launch commands by hand.

Choose a model or recipe from the menu and open **Set up with cloud-init**. Review the file, then paste its URL into **Custom cloud-init** when creating a VM in the Hot Aisle web console. For two machines, select each node to get its own file. Never put credentials in the URL or YAML.

The YAML pins model revisions and Docker image digests. Recipes that run publisher code (`--trust-remote-code`) require manual startup over SSH. Review the code at the pinned revision first. Gated models and source builds also require manual steps listed in the YAML. The calculator only shows cloud-init controls for 1, 2 and 4-GPU VMs. Bare-metal results and setup emails provide SSH launch commands.

The startup scripts choose a working Docker or Podman runtime. The systemd unit requests Docker when available and also supports machines that only have Podman. Native SGLang commands use `python3` and preserve an activated environment.

These servers download weights online and publish their API on localhost. Use a dedicated VM: other containers on the same Docker bridge can still reach the server.

## Setup emails

`POST /api/model-fit/email` accepts only models and revisions approved in [models.json](../src/data/recipes/models.json). It builds the commands from the preset and validated sizing options, never from a live lookup or submitted commands. The separate `MODEL_FIT_EMAIL` binding sends one HTML and plain-text message from `support@hotaisle.app` to the visitor, with `hello@hotaisle.ai` as both Cc and Reply-To. Live delivery requires Cloudflare Email Service support for external recipients.

Across all regions, a [Durable Object](../src/worker/model-fit-limiter.ts) limits each IP to 20 lookups and three email attempts in any 60 seconds. The same three-attempt limit applies to each recipient, even across different IPs. The limiter uses hashed addresses and stores only attempt times. If it's unavailable, the Worker rejects the request.

The `model_fit_email_sent` event records placement only after the provider accepts the message. Run `bun run test src/scripts/model-fit.test.ts` to test with a local inbox.

## Private inference demos

[The demo page](https://hotaisle.xyz/recipes) and its model pages share [inference-recipes.ts](../src/lib/inference-recipes.ts). Astro generates the public `/recipes/*.yaml` cloud-init files using [demo-cloud-init.ts](../src/lib/demo-cloud-init.ts). Keep prompts synthetic and credentials out of these files. The provisioning service must be able to fetch the deployed URLs.

Run `bun run test src/scripts/fit-cloud-init.test.ts src/lib/demo-cloud-init.test.ts src/components/pages/InferenceRecipe.test.ts` to execute the generated Bash with simulated container runtimes. The matrix covers each calculator preset with both engines, precisions and runtimes, each menu recipe, both cluster nodes, token cleanup, download failures and readiness failures. The demo handles cloud-init’s completed-with-warnings status and prints recent container logs if initialization stops.

These tests validate command execution and argument wiring without GPUs or downloads. Runtime kernels, driver compatibility, peak memory use and startup time require a live rehearsal on an approved disposable VM. **Time estimates include setup but do not end rentals.** Release the VM and confirm the rental ended.
