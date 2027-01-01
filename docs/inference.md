# Model sizing and private inference

The homepage and [Will it fit?](https://hotaisle.xyz/will-it-fit) share a memory and cost estimator. The calculator's serving recipes download weights over the network. The [private inference demos](#private-inference-demos) run the model in an isolated container.

## Memory estimates

Presets work locally. For other public models, `POST /api/model-fit` reads Hugging Face safetensors metadata and `config.json` or Mistral's `params.json` at the same revision. Estimates assume full contexts, a BF16 KV cache and room for the inference engine. Rates come from [pricing.ts](../src/lib/pricing.ts). The calculator does not check live availability or validate the hardware.

A [Durable Object](../src/worker/model-fit-limiter.ts) limits each IP to 20 lookups in any 60 seconds across all regions. It uses a hash of the IP address and stores only attempt times. If the limiter is unavailable, the Worker rejects the request.

Choose vLLM or SGLang to copy launch commands for supported models. vLLM reserves 10% plus 8 GB per GPU. SGLang uses 85% for weights and KV cache. Both bind to localhost.

The estimator generates SGLang commands for [GLM-5.2 FP8](https://huggingface.co/zai-org/GLM-5.2-FP8) and [FP8 PTPC](https://huggingface.co/ginsongsong/GLM-5.2-FP8-PTPC) on eight GPUs in SPX mode. Check the partition with `rocm-smi --showcomputepartition` before starting. The [GLM-5.2 FP8 guide](https://hotaisle.xyz/will-it-fit/glm-5-2-fp8) also has tested vLLM and SGLang recipes.

### Checkpoint handling

When the calculator can’t model the architecture or attention cache, it can still show the published weight size. Include `"supportsWeightsOnly": true` to accept a result with `id`, `revision` and `weightBytes` only. Weight size is not a GPU memory requirement: the engine may offload weights to system RAM and needs additional memory to process requests. These results don’t include a GPU count, price or launch commands, and don’t establish MI300X compatibility.

For pre-quantized, GLM MoE DSA or native Mistral checkpoints, the calculator uses published weight file sizes instead of converting parameter counts. Include `"supportsCheckpoints": true` in the lookup request to accept these results. GLM MoE DSA also requires `"supportsMla": true`. Otherwise the API asks older calculators to refresh rather than returning incompatible data. Apart from the two GLM recipes above, these checkpoints are estimate-only.

- GLM-5.2 estimates assume tensor parallelism with a compressed BF16 cache on each GPU. Only layers with their own index store FP8 index keys and scales.
- NemoChonk estimates cover text only, with FP8 sparse attention and index storage per token and recurrent state per request. Runtime unpacking, images and speculative decoding can require additional memory.
- For supported Qwen and Nemotron-H models, estimates include BF16 keys and values on attention layers, plus BF16 convolution history and FP32 recurrent state per request. LFM2 uses convolution history without a recurrent matrix. Include `"supportsLinear": true` alongside `"supportsCheckpoints": true` for these lookups.
- Gemma, Laguna and Mellum estimates cap sliding layers at their window size and keep the full context for global layers. Shared layers reuse existing keys and values. Engines can allocate additional pages or reserve larger pools. Include `"supportsWindow": true` for windowed recipes and model lookups, alongside `"supportsCheckpoints": true` for models.
- DeepSeek V3 and compatible decoders keep a compressed BF16 cache on each GPU. Include `"supportsMla": true` alongside `"supportsCheckpoints": true` for these lookups.

## InferenceX benchmarks

Search for **InferenceX** in [Will It Fit](https://hotaisle.xyz/will-it-fit). These are unofficial, single-host adaptations of [SemiAnalysis InferenceX](https://github.com/SemiAnalysisAI/InferenceX/blob/3aaeaa10d71ebf308435013ee8a91caf0d02ff65/inferencex-e2e/configs/amd-master.yaml) under [Apache 2.0](https://github.com/SemiAnalysisAI/InferenceX/blob/3aaeaa10d71ebf308435013ee8a91caf0d02ff65/LICENSE). The server uses Docker instead of Slurm, pins the model and image, and listens on localhost. Neither the launch nor cloud-init runs a benchmark.

After the server is ready, expand **Run the InferenceX benchmark**. DeepSeek R1 uses random prompts with SGLang. GLM-5.3-Flash (SGLang) and DeepSeek V4.1 Flash (vLLM) use [AgentX coding traces](https://github.com/SemiAnalysisAI/InferenceX/blob/3aaeaa10d71ebf308435013ee8a91caf0d02ff65/inferencex-e2e/docs/agentx-standalone.md). Each GLM concurrency has a different server configuration. A session tree can issue several requests. Start a fresh server for each measurement.

SemiAnalysis reports output tokens per second **per GPU**, not total server throughput. Its AgentX results used synthetic draft acceptance with parsers disabled. Normal Will It Fit servers verify draft tokens and retain their parsers. Neither those results nor an available launch counts as a Hot Aisle test.

## Serving recipes

Search the [MI300X model guides](https://hotaisle.xyz/will-it-fit#models) by name, publisher or engine. Recent models appear first, based on when their Hugging Face repositories were created. Browse by family below them, or choose **Tested first** to put hardware-tested configurations at the top without hiding other models. The same option is available above the calculator’s model search.

Use **Search models** to pick a memory estimate or a recipe, or [paste a model page URL](https://hotaisle.xyz/will-it-fit?model=custom). Choose MI300X on the source page when available. Check the checkpoint, GPU count and rental minimum before launching.

The GPU count and price at the top describe the recipe. Open **Estimate memory for your workload** to see the smallest MI300X configuration that can hold the published weights, request cache and engine reserve for your text workload. Changing context or concurrency updates the estimate, not the launch commands, benchmarks or cloud-init. The estimate assumes all weights stay on the GPUs. Offloading can reduce GPU memory use; higher throughput may require more GPUs.

**Published weights** shows file size when we can’t estimate the cache. It isn’t a GPU memory requirement and may exclude other components of an image or video model. Follow **View weight files** to inspect the checkpoint revision. Measured host RAM is separate from GPU memory.

Copy the page URL to share your setup. The link records the model and changes to the engine, precision, context, concurrency, machine, cloud-init and SGLang settings. For example, [GLM-5.2 FP8 with SGLang](https://hotaisle.xyz/will-it-fit?model=sglang-glm-5-2-fp8&strategy=high-throughput) opens with **High-Throughput** selected. Pasted SGLang Cookbook configurations are shareable. Private model IDs and arbitrary pasted URLs aren’t included.

Search for **tested** to find configurations that ran the full checkpoint on Hot Aisle hardware. The label names the engine version or patched build we ran with those weights and settings. Throughput belongs to that build. If the launch command now uses a different version, the calculator calls it out separately. A test does not certify other configurations, VM provisioning, accuracy or peak throughput.

Choose a model guide to update the calculator in place. Switch configurations to see other engines, launch settings or a memory estimate for the same checkpoint. **Current recipe** means the command you can copy from **Overview**, not necessarily the latest passing experiment.

**History** compares runs of the same workload. Choose a metric and the number of requests per batch. Each dot is one reading on a shared scale. Include earlier runs to see more than the latest reading for each configuration. Power and energy only appear for runs that recorded them. Differences are relative to the run marked **Reference**, normally the current recipe. For a single configuration, the time chart compares each batch with its previous measurement. Times use your browser’s locale and time zone.

The original Step 3.5 Flash vLLM recipes expected safetensors and stopped before launch. Both GGUF variants ran with llama.cpp build `b13741` on bare metal. It offloaded all 46 layers and answered both arithmetic and general-knowledge prompts. The 64 slots share 131,072 context tokens; that is not a separate allowance for every request.

| GGUF guide                                                     | MI300X GPUs | Disk for weights | 1 request | 16 concurrent | 64 concurrent |
| -------------------------------------------------------------- | ----------: | ---------------: | --------: | ------------: | ------------: |
| [Q4_K_S](https://hotaisle.xyz/will-it-fit/step-3-5-flash-int4) |           1 |           112 GB |    102.63 |        167.99 |        161.49 |
| [Q8_0](https://hotaisle.xyz/will-it-fit/step-3-5-flash-int8)   |           2 |           210 GB |     89.56 |        175.91 |        178.68 |

Rates are aggregate output tokens per second including prefill, measured independently with 512 input and 128 output tokens per request. Each rate is the median of three batches after a warmup. Run the commands manually over SSH with curl 7.82+ and Docker, not cloud-init or omp. Allow additional disk space for the ROCm image.

[WorldFlow BF16](https://hotaisle.xyz/will-it-fit/worldflow) renders video rather than serving chat requests. One MI300X running ROCm 10.2.0 and PyTorch 2.15.0 rendered a five-second clip (768 × 448, 24 fps) in 3 minutes 23 seconds including model loading, excluding image build and downloads. Review the [license and setup requirements](https://github.com/hotaisle/cloud-init-templates/tree/master/worldflow-bf16) and allow 160 GB of free disk space. Cloud-init renders the first sample automatically. Use the guide’s SSH and `scp` commands to render and retrieve your own video.

Most reviewed Docker commands use [SGLang 1.0.1 for ROCm 10 on MI30X](https://docs.sglang.io/docs/hardware-platforms/amd_gpu) or [vLLM 0.36.0 for ROCm](https://github.com/vllm-project/vllm/releases/tag/v0.36.0). Each image is pinned by digest. Optimized and version-dependent recipes keep their own builds, including the patched DeepSeek and Hy4.1 templates, the Qwen4 MI300X workaround and the two-machine Qwen3.8 recipe.

Search for **tool calling** to find configurations that let an agent use tools. **Tool calling enabled** means the launch command already enables tools. **Tool calling with omp** means you need to select **Install Oh My Pi (omp)** in cloud-init. The badge describes the launch settings, not a hardware test.

We ran [Qwen3 30B A3B BF16](https://hotaisle.xyz/will-it-fit/qwen3-30b-a3b) with vLLM and AITER on one MI300X, then [DeepSeek R1 0528 FP8](https://hotaisle.xyz/will-it-fit/deepseek-r1-0528?model=sglang-deepseek-r1-0528-aiter) with patched SGLang and AITER on all eight GPUs of the same bare-metal server. Both answered `19 + 23` correctly and explained why ice floats.

We also tested ten recipes one at a time on the same production VM with one MI300X. With vLLM we ran Qwen3.8 27B FP8, Qwen3.6 35B A3B FP8 and 27B, GPT-OSS 20B and 120B, and Ministral 3 14B. With SGLang we ran Qwen3 Coder Next FP8, Qwen3 Coder 30B A3B BF16, and Qwen2.5 VL 7B and 3B. These were text-only tests, not checks of image understanding or tool calls. All ten answered `19 + 23` correctly. At 64 concurrent requests, [Qwen2.5 VL 3B](https://hotaisle.xyz/will-it-fit/qwen2-5-vl-3b-instruct?model=sglang-qwen2-5-vl-3b-instruct) had the highest aggregate rate in this group at 6,629.15 output tokens/s.

**Measured throughput** below the Tested label reports total output tokens per second across all concurrent requests, including prompt processing time. Each table lists only the request counts we measured. Our standard test uses 1, 16 and 64 concurrent requests, each with 512 random input tokens and 128 generated tokens. We report the median of three bursts after one warm-up at each concurrency. See the [Qwen3 results](https://github.com/hotaisle/cloud-init-templates/tree/master/qwen3-30b-a3b-bf16) and [DeepSeek results](https://github.com/hotaisle/cloud-init-templates/tree/master/deepseek-r1-fp8-sglang) for the bare-metal setup.

For [GLM-5.4 FP8](https://hotaisle.xyz/will-it-fit/glm-5-4-fp8), switch between **vLLM** and **[SGLang](https://hotaisle.xyz/will-it-fit/glm-5-4-fp8?model=sglang-glm-5-4-fp8)** to see the command and measurements for each engine. Both used the same [checkpoint](https://huggingface.co/zai-org/GLM-5.4-FP8/tree/8821d1de13c36c09d7eb89c3b5c95dc6d24599cd) on eight MI300X GPUs in SPX mode with an 8,192-token context. The stock GLM images didn’t work on MI300X. The commands build patched images locally from pinned ROCm images. To download the 757 GB of weights only once, export `HF_CACHE` with the same absolute directory on a large drive before running either command. Stop one server before starting the other.

| GLM-5.4 FP8 | 1 request | 16 concurrent | 64 concurrent |
| ----------- | --------: | ------------: | ------------: |
| vLLM        |     45.25 |        455.27 |        978.86 |
| SGLang      |     36.64 |        352.32 |        693.75 |

Rates are aggregate output tokens/s using the standard test above. Both engines answered a short arithmetic question, retrieved a phrase from a 3,836-token prompt and returned a structured tool call with the requested argument. These were text-only checks, not a quality evaluation. Both shortened “displaces” to “displ” in one explanation. We excluded a vLLM run with FP8 KV cache that exhausted the response budget on retrieval and tool calling.

We also measured these vLLM releases on the same server. All five passed text chat and structured tool-call checks with the settings below. We used separate GPU groups for some runs, so the rates aren’t isolated comparisons between models.

- [Ling-3.3-flash FP8](https://hotaisle.xyz/will-it-fit/ling-3-3-flash) uses eight GPUs. Keep the combined prompt and output within 2,048 tokens. The command uses dense attention only in the [short-context range](https://huggingface.co/inclusionAI/Ling-3.3-flash/blob/dc830a57e4d00d675978946b7a48f33115a6af6c/modeling_bailing_moe_v3_3.py#L1068) and accepts text only.
- [INTELLECT-4 MXFP8](https://hotaisle.xyz/will-it-fit/intellect-4) uses four GPUs. MI300X emulates MXFP8 with BF16 operations. We verified retrieval from a 3,645-token prompt.
- [DeepSeek-V4.1-Flash-1214 FP8](https://hotaisle.xyz/will-it-fit/deepseek-v4-1-flash-1214) uses four GPUs and about 189 GiB of host RAM for two Engram tables. We verified retrieval from a 3,658-token prompt. These measurements don’t apply to the October checkpoint.
- [Qwen4 35B A3B](https://hotaisle.xyz/will-it-fit/qwen4-35b-a3b) uses one MI300X with BF16 weights and an 8,192-token context window. The `--monokernel` decoder in [vLLM’s recipe](https://recipes.vllm.ai/Qwen/Qwen4-35B-A3B?hardware=mi300x&variant=bf16) requires `gfx950`, but MI300X uses `gfx942`. Our command uses the Python frontend without MXFP4 conversion or speculative decoding.
- [Hy4.1-flash BF16](https://hotaisle.xyz/will-it-fit/hy4-1-flash) uses two GPUs. With 512 input and 128 output tokens we measured 41.54, 132.56 and 133.12 output tokens/s at 1, 16 and 64 concurrent requests. Only four run at once; the rest queue. The omp configuration sets `reasoning_effort` to `no_think` because high reasoning returned a text tag instead of a parsed tool call.

We verified text generation, image understanding and retrieval from a 7,964-token prompt with the full [Hy4.1-flash BF16 checkpoint](https://hotaisle.xyz/will-it-fit/hy4-1-flash) on two MI300X GPUs. vLLM keeps four Engram tables in host RAM, so the 440.5 GB of weights don’t all have to fit in GPU memory. The [Hot Aisle template](https://github.com/hotaisle/cloud-init-templates/tree/master/hy4-flash-bf16) applies the MI300X and loader patches, limits each request to 8,192 tokens and one image, and serves up to four requests at once without speculative decoding. The API is reachable only on the VM’s loopback address. This is a tested configuration, not an estimate for other context lengths or precisions.

For [Hy4.1-flash throughput](https://github.com/hotaisle/cloud-init-templates/tree/master/hy4-flash-bf16#what-we-tested), we used shorter text prompts of 38–40 tokens and generated 128 tokens per request. Across three warm runs on the VM, median throughput was **41.13 output tokens/s** for one request and **130.40 output tokens/s** for four concurrent requests combined.

Review the commands before running them. Live vLLM imports don’t include cloud-init files. For manual-only tasks such as embeddings, reranking and transcription, run the command over SSH and use the task’s API, not chat completions. These recipes don’t offer cloud-init or omp setup.

We withhold stock launch commands for `zai-org/GLM-5-FP8` on vLLM and for `zai-org/GLM-5.1-FP8` and `zai-org/GLM-5.3` on both vLLM and SGLang. The stock GPU kernel caused memory faults on MI300X. Tests with a different kernel configuration don’t validate those commands. GLM-5.3-Flash is a separate checkpoint.

Run `bun run generate:vllm` to refresh the available models, release dates and Hugging Face memory data. After adding support for a cache layout, run `bun run scripts/generate_model_releases.ts --rebuild-layouts` to re-evaluate unchanged revisions, including pinned checkpoints.

Use the ID returned by `/v1/models` in the `model` field of API requests. It can differ from the checkpoint in the launch command.

Allow several minutes for the first response, even after the server lists the model. On [Qwen3 Coder 30B A3B](https://hotaisle.xyz/will-it-fit/qwen3-coder-30b-a3b-instruct?model=sglang-qwen3-coder-30b-a3b-instruct), SGLang took 274 seconds to compile a ROCm kernel. A 180-second client timeout expired. The same recipe completed with a 600-second timeout.

For DeepSeek R1 0528, the default SGLang Cookbook recipe uses port 30000. Choose **SGLang AITER** for the tested configuration on port 8000. It runs publisher code: review the pinned revision before starting it. Allow about 689 GB for weights in Docker storage or set `HF_CACHE` to a dedicated directory on a larger mounted disk. Run the Docker command over SSH on bare metal, then use the check command in a second SSH session.

Both LFM3 variants use a pinned SGLang [AMD ROCm image](https://docs.sglang.io/docs/hardware-platforms/amd_gpu). Review the model repository code before launching the container manually.

- [vLLM Recipes](https://recipes.vllm.ai/browse?q=mi300x): paste a link to load current commands from the [vLLM Recipes API](https://recipes.vllm.ai/api). Example: [Inkling 2 Small MXFP8](https://recipes.vllm.ai/thinkingmachines/Inkling-2-Small-MXFP8?hardware=mi300x).
- [SGLang Cookbook](https://docs.sglang.io/cookbook/browse/by-modality): search for `mi300x` and open a model before copying the URL. For [GLM-5.3-Flash](https://docs.sglang.io/cookbook/autoregressive/GLM/GLM-5.3-Flash#mi300x-and-mi325x-deployment-measured-with-semianalysis-inferencex), use the four-GPU setup below the hardware selector, not the B300 settings.

For GLM-5.2 and DeepSeek V4 Flash FP8, choose **Low-Latency**, **Balanced** or **High-Throughput**. DeepSeek R1 offers two optimized strategies and a **Standard** recipe with optional parallelism, speculative decoding and parsers. The patched AITER template offers only the two optimized strategies. We measured the low-latency configuration.

Open **SGLang Playground** for settings specific to the model and ROCm release. For example, GLM-5.3-Flash adjusts batch limits and HiCache with concurrency, MiniMax M3 offers Triton and AITER, and Qwen3 Coder Next lets you change the Mamba cache. Choosing another strategy above the Playground clears its edits from the command and URL. These are launch configurations, not memory guarantees. Separate prefill and decode workers require two machines on a private RDMA network, priced per worker.

For one MI300X, try [GPT-OSS 120B](https://recipes.vllm.ai/openai/gpt-oss-120b?hardware=mi300x) or [DeepSeek OCR](https://recipes.vllm.ai/deepseek-ai/DeepSeek-OCR?hardware=mi300x). We also ran Qwen3 Coder Next with SGLang on one GPU in both [BF16](https://hotaisle.xyz/will-it-fit/qwen3-coder-next) and [FP8](https://hotaisle.xyz/will-it-fit/qwen3-coder-next-fp8). [DeepSeek V4.1 Flash](https://recipes.vllm.ai/deepseek-ai/DeepSeek-V4.1-Flash?hardware=mi300x) uses four GPUs and keeps its Engram tables in host memory.

vLLM recipe imports recognize underscore option names and use the final values for repeated GPU and port options. Abbreviated control options and external configuration files are rejected because their complete configuration cannot be checked here. Use the original guide for those configurations.

### Cloud-init for VMs

Cloud-init sets up a virtual machine (VM) the first time it starts. It reads instructions from a text file written in YAML. For server recipes, the file creates a script to start your model server so you don’t have to enter the launch commands by hand.

Choose a model or recipe from the menu and open **Set up with cloud-init**. Review the file, then paste its URL into **Custom cloud-init** when creating a VM in the Hot Aisle web console. For two machines, select each node to get its own file. Never put credentials in the URL or YAML.

Select **Install Oh My Pi (omp)** before copying the URL to add the [coding agent](https://omp.sh/). At first boot, the VM looks up the latest stable omp release on GitHub and verifies the download against that release’s SHA-256 checksum before installing it. This also applies to saved YAML files. It does not update omp on running VMs.

Once the server is ready, SSH in as `hotaisle` and run `omp`. It connects to the selected model through the VM’s local vLLM or SGLang API. Cloud-init enables tool calling automatically when the model and server support it. Other launches use chat only. Allow enough context for the agent’s instructions, tool definitions and your conversation.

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
