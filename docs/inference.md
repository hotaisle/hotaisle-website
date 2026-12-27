# Model sizing and private inference

The homepage and [Will it fit?](https://hotaisle.xyz/will-it-fit) share a memory and cost estimator. The calculator's serving recipes download weights over the network. The [private inference demos](#private-inference-demos) run the model in an isolated container.

## Memory estimates

Presets work locally. For other public models, `POST /api/model-fit` reads Hugging Face safetensors metadata and `config.json` or Mistral's `params.json` at the same revision. Estimates assume full contexts, a BF16 KV cache and room for the inference engine. Rates come from [pricing.ts](../src/lib/pricing.ts). The calculator does not check live availability or validate the hardware.

A [Durable Object](../src/worker/model-fit-limiter.ts) limits each IP to 20 lookups in any 60 seconds across all regions. It uses a hash of the IP address and stores only attempt times. If the limiter is unavailable, the Worker rejects the request.

Choose vLLM or SGLang to copy launch commands for supported models. vLLM reserves 10% plus 8 GB per GPU. SGLang uses 85% for weights and KV cache. Both bind to localhost.

The [GLM-5.2 FP8](https://huggingface.co/zai-org/GLM-5.2-FP8) and [FP8 PTPC](https://huggingface.co/ginsongsong/GLM-5.2-FP8-PTPC) recipes use SGLang only, on eight GPUs in SPX mode. Check the partition with `rocm-smi --showcomputepartition` before starting.

### Checkpoint handling

When the calculator can’t model the architecture or attention cache, it can still show the published weight size. Include `"supportsWeightsOnly": true` to accept a result with `id`, `revision` and `weightBytes` only. Weight size is not a GPU memory requirement: the engine may offload weights to system RAM and needs additional memory to process requests. These results don’t include a GPU count, price or launch commands, and don’t establish MI300X compatibility.

For pre-quantized, GLM MoE DSA or native Mistral checkpoints, the calculator uses published weight file sizes instead of converting parameter counts. Include `"supportsCheckpoints": true` in the lookup request to accept these results. GLM MoE DSA also requires `"supportsMla": true`. Otherwise the API asks older calculators to refresh rather than returning incompatible data. Apart from the two GLM recipes above, these checkpoints are estimate-only.

- GLM-5.2 estimates assume tensor parallelism with a compressed BF16 cache on each GPU. Only layers with their own index store FP8 index keys and scales.
- NemoChonk estimates cover text only, with FP8 sparse attention and index storage per token and recurrent state per request. Runtime unpacking, images and speculative decoding can require additional memory.

## Serving recipes

Search the [MI300X model guides](https://hotaisle.xyz/will-it-fit#models) by name, publisher or engine. Recent models appear first, based on when their Hugging Face repositories were created. Browse by family below them. Each guide opens Will it fit? with that model selected.

Use **Search models** to pick a memory estimate or a recipe, or [paste a model page URL](https://hotaisle.xyz/will-it-fit?model=custom). Choose MI300X on the source page when available. Check the checkpoint, GPU count and rental minimum before launching.

Search for **tested** to find configurations that ran the full checkpoint on Hot Aisle hardware. The label applies to the selected engine, weights and launch settings, not every recipe for the same model. It does not certify VM provisioning, accuracy or peak throughput.

[WorldFlow BF16](https://hotaisle.xyz/will-it-fit/worldflow) renders video rather than serving chat requests. One MI300X running ROCm 10.2.0 and PyTorch 2.15.0 rendered a five-second clip (768 × 448, 24 fps) in 3 minutes 23 seconds including model loading, excluding image build and downloads. Review the [license and setup requirements](https://github.com/hotaisle/cloud-init-templates/tree/master/worldflow-bf16) and allow 160 GB of free disk space. Cloud-init renders the first sample automatically. Use the guide’s SSH and `scp` commands to render and retrieve your own video.

We ran [Qwen3 30B A3B BF16](https://hotaisle.xyz/will-it-fit/qwen3-30b-a3b) with vLLM and AITER on one MI300X, then [DeepSeek R1 0528 FP8](https://hotaisle.xyz/will-it-fit?model=sglang-deepseek-r1-0528-aiter) with patched SGLang and AITER on all eight GPUs of the same bare-metal server. Both answered `19 + 23` correctly and explained why ice floats. The [Qwen3 results](https://github.com/hotaisle/cloud-init-templates/tree/master/qwen3-30b-a3b-bf16) and [DeepSeek results](https://github.com/hotaisle/cloud-init-templates/tree/master/deepseek-r1-fp8-sglang) report median aggregate output tokens per second at concurrency 1, 16 and 64 with 512 input and 128 output tokens per request.

We verified that [Qwen4 35B A3B](https://hotaisle.xyz/will-it-fit/qwen4-35b-a3b) answered a chat request on one MI300X with BF16 weights and an 8,192-token context window. The `--monokernel` decoder in [vLLM’s recipe](https://recipes.vllm.ai/Qwen/Qwen4-35B-A3B?hardware=mi300x&variant=bf16) requires `gfx950`, but MI300X uses `gfx942`. Our command pins a newer ROCm image and uses the Python frontend without MXFP4 conversion or speculative decoding.

We verified text generation, image understanding and retrieval from a 7,964-token prompt with the full [Hy4.1-flash BF16 checkpoint](https://hotaisle.xyz/will-it-fit/hy4-1-flash) on two MI300X GPUs. vLLM keeps four Engram tables in host RAM, so the 440.5 GB of weights don’t all have to fit in GPU memory. The [Hot Aisle template](https://github.com/hotaisle/cloud-init-templates/tree/master/hy4-flash-bf16) applies the MI300X and loader patches, limits each request to 8,192 tokens and one image, and serves up to four requests at once without speculative decoding. The API is reachable only on the VM’s loopback address. This is a tested configuration, not an estimate for other context lengths or precisions.

Review the commands before running them. Recipes imported directly from vLLM don’t include cloud-init files. Run `bun run generate:vllm` to refresh the available models and release dates.

For DeepSeek R1 0528, the default SGLang Cookbook recipe uses port 30000. Choose **SGLang AITER** for the tested configuration on port 8000. It runs publisher code: review the pinned revision before starting it. Allow about 689 GB for weights in Docker storage or set `HF_CACHE` to a dedicated directory on a larger mounted disk. Run the Docker command over SSH on bare metal, then use the check command in a second SSH session. Most SGLang recipes use an [AMD ROCm image](https://docs.sglang.io/docs/hardware-platforms/amd_gpu); LFM3 requires a source build instead.

- [vLLM Recipes](https://recipes.vllm.ai/browse?q=mi300x): paste a link to load current commands from the [vLLM Recipes API](https://recipes.vllm.ai/api). Example: [Inkling 2 Small MXFP8](https://recipes.vllm.ai/thinkingmachines/Inkling-2-Small-MXFP8?hardware=mi300x).
- [SGLang Cookbook](https://docs.sglang.io/cookbook/browse/by-modality): search for `mi300x` and open a model before copying the URL. For [GLM-5.3-Flash](https://docs.sglang.io/cookbook/autoregressive/GLM/GLM-5.3-Flash#mi300x-and-mi325x-deployment-measured-with-semianalysis-inferencex), use the four-GPU setup below the hardware selector, not the B300 settings.

For one MI300X, try [GPT-OSS 120B](https://recipes.vllm.ai/openai/gpt-oss-120b?hardware=mi300x) or [DeepSeek OCR](https://recipes.vllm.ai/deepseek-ai/DeepSeek-OCR?hardware=mi300x). Qwen3 Coder Next uses two GPUs in the menu’s BF16 configuration. Paste the [FP8 cookbook link](https://docs.sglang.io/cookbook/autoregressive/Qwen/Qwen3-Coder-Next#hw=mi300x&quantization=fp8) to run it on one. [DeepSeek V4.1 Flash](https://recipes.vllm.ai/deepseek-ai/DeepSeek-V4.1-Flash?hardware=mi300x) uses four GPUs and keeps its Engram tables in host memory. For eight GPUs, [GLM-5.1 FP8](https://docs.sglang.io/cookbook/autoregressive/GLM/GLM-5.1#fp8-recommended) uses the ROCm command below the hardware selector.

vLLM recipe imports recognize underscore option names and use the final values for repeated GPU and port options. Abbreviated control options and external configuration files are rejected because their complete configuration cannot be checked here. Use the original guide for those configurations.

### Cloud-init for VMs

Cloud-init sets up a virtual machine (VM) the first time it starts. It reads instructions from a text file written in YAML. For server recipes, the file creates a script to start your model server so you don’t have to enter the launch commands by hand.

Choose a model or recipe from the menu and open **Set up with cloud-init**. Review the file, then paste its URL into **Custom cloud-init** when creating a VM in the Hot Aisle web console. For two machines, select each node to get its own file. Never put credentials in the URL or YAML.

The YAML pins model revisions and Docker image digests. Recipes that run publisher code (`--trust-remote-code`) require manual startup over SSH. Review the code at the pinned revision first. Gated models and source builds also require manual steps listed in the YAML. The calculator only shows cloud-init controls for 1, 2 and 4-GPU VMs. For bare metal, use the SSH launch commands instead.

The startup scripts choose a working Docker or Podman runtime. The systemd unit requests Docker when available and also supports machines that only have Podman. Native SGLang commands use `python3` and preserve an activated environment.

These servers download weights online and publish their API on localhost. Use a dedicated VM: other containers on the same Docker bridge can still reach the server.

## Plan with an AI assistant

Add `https://hotaisle.xyz/api/mcp` as a Streamable HTTP server without authentication. Browsers with WebMCP can use the same planning tools directly on the site. See [llms.txt](https://hotaisle.xyz/llms.txt) for example inputs.

Ask “How much GPU memory does Qwen3 8B need?” or “Find a private inference demo for Qwen3 8B.”

The planning tools don’t fetch user-supplied URLs or access accounts. Before renting, confirm team offers with `hotaisle --json offers` locally, review the selected YAML and get approval for the price, time limit and cleanup. To send questions or feedback, see [contact through an AI assistant](inquiries.md#contact-through-an-ai-assistant).

## Private inference demos

[Run a model privately](https://hotaisle.xyz/private-inference) and its model pages share [inference-recipes.ts](../src/lib/inference-recipes.ts). Astro generates the public `/private-inference/*.yaml` cloud-init files using [demo-cloud-init.ts](../src/lib/demo-cloud-init.ts). Keep prompts synthetic and credentials out of these files. The provisioning service must be able to fetch the deployed URLs.

The copied prompts tell the assistant to ask before installing the [Hot Aisle CLI](https://github.com/hotaisle/hotaisle-cli#installation), then use `hotaisle skill` offline and check team funding and SSH access before renting. The assistant runs only the sample prompt. Enter your own prompts directly over SSH. Agents can discover the [API skill](https://hotaisle.xyz/.well-known/agent-skills/hotaisle-api/SKILL.md) and each demo’s YAML through [llms.txt](https://hotaisle.xyz/llms.txt).

Run `bun run test src/scripts/fit-cloud-init.test.ts src/lib/demo-cloud-init.test.ts src/components/pages/InferenceRecipe.test.ts` to execute the generated Bash with simulated container runtimes. The matrix covers each calculator preset with both engines, precisions and runtimes, each menu recipe, both cluster nodes, token cleanup, download failures and readiness failures. The demo handles cloud-init’s completed-with-warnings status and prints recent container logs if initialization stops.

These tests validate command execution and argument wiring without GPUs or downloads. Runtime kernels, driver compatibility, peak memory use and startup time require a live rehearsal on an approved disposable VM. **Time estimates include setup but do not end rentals.** Release the VM and confirm the rental ended.
