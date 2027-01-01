import parameterIndex from '@/data/recipes/parameter-index.json';
import parameterSources from '@/data/recipes/parameter-sources.json';
import type { ServingRecipe } from '@/lib/serving-recipes.ts';
import { TEMPLATE_REVISION, WORLDFLOW_TEMPLATE } from '@/lib/serving-recipes.ts';
import { LLAMA_COMMIT } from '@/lib/step-gguf.ts';

export type Tool =
	| ServingRecipe['engine']
	| 'SGLang Router'
	| 'vLLM Router'
	| 'Docker'
	| 'Docker build'
	| 'Python'
	| 'Shell'
	| 'River'
	| 'base64'
	| 'tr'
	| 'curl';
type Dictionary = Readonly<Record<string, string>>;

const DOCKER_BUILD = 'https://docs.docker.com/reference/cli/docker/buildx/build/';
const BUILD_OPTIONS: Dictionary = {
	'--network': `${DOCKER_BUILD}#network`,
	'--quiet': `${DOCKER_BUILD}#options`,
	'--from': 'https://docs.docker.com/reference/dockerfile/#copy---from',
	'-i': 'https://www.gnu.org/software/sed/manual/sed.html#Command_002dLine-Options',
	PYTHONPATH: 'https://docs.python.org/3/using/cmdline.html#envvar-PYTHONPATH',
};
const DOCKER_RUN = 'https://docs.docker.com/reference/cli/docker/container/run/';
const DOCKER_GUIDE = 'https://docs.docker.com/engine/containers/run/';
const COREUTILS = 'https://www.gnu.org/software/coreutils/manual/html_node';
const CHECKSUMS = `${COREUTILS}/cksum-common-options.html`;
const BASH = 'https://www.gnu.org/software/bash/manual/html_node';
const SHELL: Dictionary = {
	'-eu': `${BASH}/The-Set-Builtin.html`,
	'-euo': `${BASH}/The-Set-Builtin.html`,
	'-f': `${COREUTILS}/rm-invocation.html`,
	'-rf': `${COREUTILS}/rm-invocation.html`,
	'-d': `${COREUTILS}/mktemp-invocation.html`,
	'-s': `${BASH}/Bash-Conditional-Expressions.html`,
	'-er': 'https://jqlang.org/manual/#invoking-jq',
	'-p': `${COREUTILS}/mkdir-invocation.html`,
	'-c': `${COREUTILS}/stat-invocation.html`,
	'-u': `${COREUTILS}/id-invocation.html`,
	'-g': `${COREUTILS}/id-invocation.html`,
	'--check': CHECKSUMS,
	'--status': CHECKSUMS,
};
const CURL_FLAGS: Dictionary = {
	'-o': '--output',
	'-fsS': '--fail',
	'-q': '--disable',
	'-H': '--header',
};
const PYTHON_FLAGS: Dictionary = { '-IB': '-I', '-IBu': '-I' };
const DOCKER: Dictionary = {
	'--rm': `${DOCKER_RUN}#rm`,
	'--user': `${DOCKER_GUIDE}#user`,
	'--cap-drop': `${DOCKER_GUIDE}#runtime-privilege-and-linux-capabilities`,
	'--read-only': `${DOCKER_RUN}#read-only`,
	'--tmpfs': `${DOCKER_RUN}#tmpfs`,
	'-i': `${DOCKER_RUN}#interactive`,
	'--device': `${DOCKER_RUN}#device`,
	'--cap-add': `${DOCKER_GUIDE}#runtime-privilege-and-linux-capabilities:~:text=IPC_LOCK`,
	'--network': `${DOCKER_RUN}#network`,
	'--ipc': `${DOCKER_RUN}#ipc`,
	'--ulimit': `${DOCKER_RUN}#ulimit`,
	'-p': `${DOCKER_RUN}#publish`,
	'-v': `${DOCKER_RUN}#volume`,
	'-e': `${DOCKER_RUN}#env`,
	'--entrypoint': `${DOCKER_GUIDE}#default-entrypoint`,
	'--group-add': `${DOCKER_GUIDE}#additional-groups`,
	'--security-opt': `${DOCKER_RUN}#security-opt`,
	'--shm-size': `${DOCKER_GUIDE}#runtime-constraints-on-resources:~:text=--shm-size`,
};

// Pin line links to the revision containing the documented definition.
const ROUTER_CLI =
	'https://github.com/vllm-project/router/blob/45bfdfb88a7cff983f083f1ff7949bb6eace1a77/docs/cli_reference.md?plain=1';
const ROUTER: Dictionary = {
	'--host': `${ROUTER_CLI}#L51`,
	'--port': `${ROUTER_CLI}#L52`,
	'--worker-urls': `${ROUTER_CLI}#L77`,
	'--worker-startup-timeout-secs': `${ROUTER_CLI}#L78`,
	'--intra-node-data-parallel-size': `${ROUTER_CLI}#L80`,
	'--policy': `${ROUTER_CLI}#L106`,
};

const SGLANG_ROUTER_CLI =
	'https://github.com/sgl-project/sglang/blob/router-v0.1.0/sgl-router/src/config/cli.rs';
const SGLANG_ROUTER: Dictionary = {
	'--model-id': `${SGLANG_ROUTER_CLI}#L66-L68`,
	'--no-tokenizer': `${SGLANG_ROUTER_CLI}#L79-L82`,
	'--worker-urls': `${SGLANG_ROUTER_CLI}#L205-L207`,
	'--host': `${SGLANG_ROUTER_CLI}#L126-L128`,
	'--port': `${SGLANG_ROUTER_CLI}#L130-L132`,
	'--disable-circuit-breaker': `${SGLANG_ROUTER_CLI}#L323-L326`,
};

const SGLANG_SOURCE = 'https://github.com/sgl-project/sglang/blob/v0.5.22/python/sglang/srt';
const SGLANG_ANCHORS: Dictionary = parameterIndex.SGLang.anchors;
const SGLANG_EXTRA: Dictionary = {
	'--cuda-graph-max-bs':
		'https://github.com/sgl-project/sglang/blob/v0.5.13.post1/python/sglang/srt/server_args.py#L6507',
	'--enable-dp-attention':
		'https://github.com/sgl-project/sglang/blob/v0.5.20/python/sglang/srt/arg_groups/fields/parallel.py#L170-L176',
	'--linear-attn-verify-backend': `${SGLANG_SOURCE}/arg_groups/fields/exec_.py#L501`,
	'--min-free-slots-delay': `${SGLANG_SOURCE}/arg_groups/fields/schedule.py#L267`,
};

const VLLM_OMNI = 'https://docs.vllm.ai/projects/vllm-omni/en/latest/cli/serve/';
const OMNI_OPTION =
	/^--(?:cfg-parallel|deploy-config|diffusion-|dlo-|hsdp-|init-timeout|num-gpus|omni|replica-id|ring-degree|stage-|task-type|text-encoder-|ulysses-|use-hsdp|vae-)/u;
const VLLM_ANCHORS: Dictionary = parameterIndex.vLLM.anchors;
// Shared headings in vLLM-Omni and older releases aren't in the stable CLI index.
const OTHER_VLLM_ANCHORS: Dictionary = {
	'--calculate-kv-scales': '-calculate-kv-scales-no-calculate-kv-scales',
	'--disable-cascade-attn': '-disable-cascade-attn-no-disable-cascade-attn',
	'--diffusion-attention-config': '-diffusion-attention-config-dac',
	'--omni-master-address': '-omni-master-address-oma',
	'--omni-master-port': '-omni-master-port-omp',
	'--omni-replica-address': '-omni-replica-address-ora',
	'--ring-degree': '-ring-ring-degree',
	'--ulysses-degree': '-usp-ulysses-degree',
};
const LEGACY_VLLM = new Set(['--calculate-kv-scales', '--disable-cascade-attn', '--swap-space']);

function vllmReference(flag: string) {
	if (flag === '--enable-reasoning') {
		return 'https://docs.vllm.ai/en/v0.8.5/serving/engine_args.html#named-arguments:~:text=Whether%20to%20enable%20reasoning_content%20for%20the%20model';
	}
	if (flag === '--max-seq-len-to-capture') {
		return 'https://docs.vllm.ai/en/v0.10.2/cli/serve.html#-max-seq-len-to-capture';
	}
	let page = parameterSources.vLLM;
	if (flag !== '--diffusion-config' && OMNI_OPTION.test(flag)) {
		page = VLLM_OMNI;
	} else if (LEGACY_VLLM.has(flag)) {
		page = 'https://docs.vllm.ai/en/v0.12.0/cli/serve/';
	}
	const anchor = VLLM_ANCHORS[flag] ?? OTHER_VLLM_ANCHORS[flag] ?? flag.slice(1);
	return `${page}#${anchor}`;
}

const AITER = 'https://github.com/ROCm/aiter/blob/d6c9f04bed231c9df7c9abe04413d5975d995858/aiter';
const HF = 'https://huggingface.co/docs/huggingface_hub/package_reference/environment_variables';
const HIP = 'https://rocm.docs.amd.com/projects/HIP/en/latest/reference/env_variables.html';
const MORI_RDMA =
	'https://github.com/ROCm/mori/blob/e91941aad6845318790652ffb6dc99acebe45d55/src/io/rdma';
const NCCL = 'https://docs.nvidia.com/deeplearning/nccl/user-guide/docs/env.html';
const ROCR =
	'https://rocm.docs.amd.com/projects/ROCR-Runtime/en/latest/api-reference/environment_variables.html#rocr-env';
const NETWORK_INTERFACE =
	'https://docs.pytorch.org/docs/2.16/distributed.html#choosing-the-network-interface-to-use';
const SGLANG_ENV = 'https://docs.sglang.io/docs/references/environment_variables';
const VLLM_ENV = 'https://docs.vllm.ai/en/v0.36.0/configuration/env_vars/#__codelineno-0-';
const VLLM_SOURCE = 'https://github.com/vllm-project/vllm/blob/v0.36.0/vllm';
const ENVIRONMENT: Dictionary = {
	FLYDSL_RUNTIME_CACHE_DIR: 'https://github.com/ROCm/FlyDSL',
	PYTHONNOUSERSITE: 'https://docs.python.org/3/using/cmdline.html#envvar-PYTHONNOUSERSITE',
	PYTHONUNBUFFERED: 'https://docs.python.org/3/using/cmdline.html#envvar-PYTHONUNBUFFERED',
	SGLANG_GLM_NEXTN_MOE_PTPC:
		'https://github.com/sgl-project/sglang/blob/v1.0.0/python/sglang/srt/environ.py#:~:text=SGLANG_GLM_NEXTN_MOE_PTPC',
	SGLANG_NVFP4_CKPT_FP8_NEXTN_MOE:
		'https://github.com/sgl-project/sglang/blob/v1.0.0/python/sglang/srt/environ.py#:~:text=SGLANG_NVFP4_CKPT_FP8_NEXTN_MOE',
	AITER_BYPASS_TUNE_CONFIG: `${AITER}/fused_moe.py#L5091`,
	AITER_CUSTOM_AR_MAX_SIZE: `${AITER}/dist/device_communicators/custom_all_reduce.py#L432`,
	AITER_MOE_SORT_BACKEND: `${AITER}/moev2/segments/sort.py#L59`,
	AITER_MXFP4_INTERMEDIATE: `${AITER}/moev2/envs.py#L111`,
	AITER_ONLINE_TUNE: `${AITER}/fused_moe.py#L4714`,
	AITER_TRITON_LOG_LEVEL: `${AITER}/ops/triton/utils/logger.py#L26`,
	AITER_USE_FLYDSL_MOE_SORTING: `${AITER}/moev2/segments/sort.py#L57`,
	AMDGCN_USE_BUFFER_OPS:
		'https://github.com/triton-lang/triton/blob/v3.6.0/python/triton/knobs.py#L505',
	CUDA_VISIBLE_DEVICES:
		'https://docs.nvidia.com/cuda/cuda-programming-guide/05-appendices/environment-variables.html#cuda-visible-devices',
	GLOO_SOCKET_IFNAME: `${NETWORK_INTERFACE}:~:text=GLOO_SOCKET_IFNAME`,
	GPU_MAX_HW_QUEUES: `${HIP}#debug-variables:~:text=GPU_MAX_HW_QUEUES`,
	HEAD_IP:
		'https://docs.vllm.ai/en/stable/serving/parallelism_scaling/#multi-node-deployment:~:text=HEAD_NODE_IP',
	HOME: `${DOCKER_GUIDE}#environment-variables`,
	HF_CACHE: 'https://www.gnu.org/software/bash/manual/html_node/Environment.html',
	HF_HOME: `${HF}#hfhome`,
	HF_HUB_OFFLINE: `${HF}#hfhuboffline`,
	HF_TOKEN: `${HF}#hftoken`,
	HIP_FORCE_DEV_KERNARG: `${HIP}#debug-variables:~:text=HIP_FORCE_DEV_KERNARG`,
	HIP_VISIBLE_DEVICES: `${HIP}#gpu-isolation-variables:~:text=HIP_VISIBLE_DEVICES`,
	HSA_NO_SCRATCH_RECLAIM: `${ROCR}:~:text=HSA_NO_SCRATCH_RECLAIM`,
	IFACE_NAME: NETWORK_INTERFACE,
	INKLING_GFX950_GLUON: `${VLLM_SOURCE}/models/inkling/amd/ops/fa4_rel_attention.py#L36-L54`,
	MORI_IO_QP_MAX_SEND_WR: `${MORI_RDMA}/backend_impl.cpp#L586`,
	MORI_IO_SQ_BACKOFF_TIMEOUT_US: `${MORI_RDMA}/common.cpp#L64-L74`,
	NCCL_DEBUG: `${NCCL}#nccl-debug`,
	NCCL_IB_HCA: `${NCCL}#nccl-ib-hca`,
	NCCL_MIN_NCHANNELS: `${NCCL}#nccl-min-nchannels`,
	NCCL_SOCKET_IFNAME: `${NCCL}#nccl-socket-ifname`,
	OMP_NUM_THREADS: 'https://www.openmp.org/spec-html/5.1/openmpse59.html#ompnumthreads',
	ROCM_QUICK_REDUCE_QUANTIZATION: `${SGLANG_SOURCE}/distributed/device_communicators/quick_all_reduce.py#L175`,
	ROCR_VISIBLE_DEVICES: `${ROCR}:~:text=ROCR_VISIBLE_DEVICES`,
	SAFETENSORS_FAST_GPU:
		'https://huggingface.co/docs/safetensors/speed#gpu-benchmark:~:text=SAFETENSORS_FAST_GPU',
	SGLANG_AITER_GFX942_BLOCKSCALE_USE_CK: `${SGLANG_ENV}#amd-&-rocm:~:text=SGLANG_AITER_GFX942_BLOCKSCALE_USE_CK`,
	SGLANG_AITER_MLA_PERSIST: `https://github.com/hotaisle/cloud-init-templates/blob/${TEMPLATE_REVISION}/deepseek-r1-fp8-sglang/deepseek-r1-sglang.yaml#L52`,
	SGLANG_DP_USE_GATHERV: `${SGLANG_SOURCE}/layers/dp_attention.py#L716`,
	SGLANG_HICACHE_MOONCAKE_CONFIG_PATH:
		'https://github.com/sgl-project/sglang/blob/v0.5.20/python/sglang/srt/mem_cache/storage/mooncake_store/mooncake_store.py#L110-L116',
	SGLANG_DSA_FUSE_TOPK: `${SGLANG_ENV}#dsa-backend-configuration-for-deepseek-v3-2:~:text=SGLANG_DSA_FUSE_TOPK`,
	SGLANG_HACK_FLASHMLA_BACKEND: `${SGLANG_ENV}#amd-&-rocm:~:text=SGLANG_HACK_FLASHMLA_BACKEND`,
	SGLANG_OPT_FUSED_KDA_VERIFY: `${SGLANG_SOURCE}/environ.py#L1419`,
	SGLANG_OPT_FUSE_MHC_POST_PRE: `${SGLANG_SOURCE}/environ.py#L1619`,
	SGLANG_OPT_USE_TOPK_V2: `${SGLANG_SOURCE}/environ.py#L1342`,
	SGLANG_TIMEOUT_KEEP_ALIVE: `${SGLANG_ENV}#http-&-grpc-server:~:text=SGLANG_TIMEOUT_KEEP_ALIVE`,
	SGLANG_USE_AITER: `${SGLANG_ENV}#model-specific-options:~:text=SGLANG_USE_AITER`,
	SGLANG_USE_AITER_FP8_PER_TOKEN: `${SGLANG_ENV}#amd-&-rocm:~:text=SGLANG_USE_AITER_FP8_PER_TOKEN`,
	SGLANG_USE_AITER_UNIFIED_ATTN: `${SGLANG_ENV}#amd-&-rocm:~:text=SGLANG_USE_AITER_UNIFIED_ATTN`,
	SGLANG_USE_ROCM700A: `${SGLANG_SOURCE}/layers/dp_attention.py#L131`,
	TORCH_BLAS_PREFER_HIPBLASLT:
		'https://github.com/pytorch/pytorch/blob/v2.10.0/aten/src/ATen/Context.h#L494',
	VLLM_ALLOW_LONG_MAX_MODEL_LEN: `${VLLM_ENV}591`,
	VLLM_DEEP_GEMM_WARMUP: `${VLLM_SOURCE}/envs.py#L1793-L1797`,
	VLLM_DISABLE_COMPILE_CACHE: `${VLLM_ENV}1030`,
	VLLM_ENGINE_READY_TIMEOUT_S: `${VLLM_ENV}256`,
	VLLM_EXECUTE_MODEL_TIMEOUT_SECONDS: `${VLLM_ENV}1498`,
	VLLM_FP8_MOE_REQUANT: `${VLLM_ENV}814`,
	VLLM_HOST_IP: `${VLLM_ENV}166`,
	VLLM_KV_CACHE_LAYOUT: `${VLLM_ENV}1514`,
	VLLM_LOG_STATS_INTERVAL: `${VLLM_ENV}333`,
	VLLM_LORA_ENABLE_DUAL_STREAM: `${VLLM_ENV}1922`,
	VLLM_MEMORY_PROFILER_ESTIMATE_CUDAGRAPHS: `${VLLM_ENV}1880`,
	VLLM_MXFP8_EMULATION_DEQUANT_AT_LOAD:
		'https://github.com/vllm-project/vllm/blob/145e89dc1f975bc133fafb413bda1ffcea8caf44/vllm/envs.py#L1368-L1376',
	VLLM_NIXL_SIDE_CHANNEL_PORT: `${VLLM_ENV}1351`,
	VLLM_NO_USAGE_STATS: `${VLLM_ENV}300`,
	VLLM_OMNI_VIDEO_SYNC_TIMEOUT:
		'https://github.com/vllm-project/vllm-omni/blob/7696ef5851212d0923b0c5d4ec7d9ebacabb50f6/vllm_omni/entrypoints/openai/video/generation/helpers.py#L138',
	VLLM_PP_LAYER_PARTITION: `${VLLM_ENV}351`,
	VLLM_ROCM_QUICK_REDUCE_CAST_BF16_TO_FP16: `${VLLM_ENV}970`,
	VLLM_ROCM_QUICK_REDUCE_MAX_SIZE_BYTES_MB: `${VLLM_ENV}980`,
	VLLM_ROCM_QUICK_REDUCE_QUANTIZATION: `${VLLM_ENV}961`,
	VLLM_ROCM_QUICK_REDUCE_QUANTIZATION_MIN_SIZE_KB: `${VLLM_ENV}994`,
	VLLM_ROCM_SHUFFLE_KV_CACHE_LAYOUT: `${VLLM_ENV}942`,
	VLLM_ROCM_USE_AITER: `${VLLM_ENV}772`,
	VLLM_ROCM_USE_AITER_FP4BMM: `${VLLM_ENV}914`,
	VLLM_ROCM_USE_AITER_FP8BMM: `${VLLM_ENV}909`,
	VLLM_ROCM_USE_AITER_FUSION_SHARED_EXPERTS: `${VLLM_ENV}924`,
	VLLM_ROCM_USE_AITER_LINEAR: `${VLLM_ENV}802`,
	VLLM_ROCM_USE_AITER_MHA: `${VLLM_ENV}877`,
	VLLM_ROCM_USE_AITER_MLA: `${VLLM_ENV}858`,
	VLLM_ROCM_USE_AITER_MOE: `${VLLM_ENV}823`,
	VLLM_ROCM_USE_AITER_RMSNORM: `${VLLM_ENV}853`,
	VLLM_ROCM_USE_AITER_TRITON_SPARSE_MLA: `${VLLM_ENV}884`,
	VLLM_ROCM_USE_SKINNY_GEMM: `${VLLM_ENV}934`,
	VLLM_SSM_CONV_STATE_LAYOUT: `${VLLM_ENV}1523`,
	VLLM_USE_BREAKABLE_CUDAGRAPH: `${VLLM_ENV}214`,
	VLLM_USE_DEEP_GEMM: `${VLLM_SOURCE}/envs.py#L1767`,
	VLLM_USE_FASTOKENS: `${VLLM_ENV}186`,
	VLLM_USE_MODELSCOPE: `${VLLM_ENV}178`,
	VLLM_USE_RUST_FRONTEND: `${VLLM_ENV}1038`,
	VLLM_USE_V1: 'https://docs.vllm.ai/en/v0.9.2/configuration/env_vars.html#__codelineno-0-441',
	VLLM_USE_V2_MODEL_RUNNER:
		'https://docs.vllm.ai/en/v0.33.0/configuration/env_vars/#__codelineno-0-1569',
	VLLM_VIDEO_LOADER_BACKEND: `${VLLM_ENV}531`,
	VLLM_WORKER_MULTIPROC_METHOD: `${VLLM_ENV}397`,
};

const OPTIONS: Record<Tool, (flag: string) => string> = {
	'llama.cpp': (flag) =>
		`https://github.com/ggml-org/llama.cpp/blob/${LLAMA_COMMIT}/tools/server/README.md#:~:text=${flag}`,
	PyTorch: () => `${WORLDFLOW_TEMPLATE}#generate-another-video`,
	vLLM: vllmReference,
	SGLang: (flag) => SGLANG_EXTRA[flag] ?? `${parameterSources.SGLang}#${SGLANG_ANCHORS[flag]}`,
	Docker: (flag) => DOCKER[flag],
	'Docker build': (flag) => BUILD_OPTIONS[flag],
	'SGLang Router': (flag) => SGLANG_ROUTER[flag],
	'vLLM Router': (flag) => ROUTER[flag],
	Shell: (flag) => SHELL[flag],
	base64: () => `${COREUTILS}/base64-invocation.html`,
	tr: () => `${COREUTILS}/tr-invocation.html`,
	River: () => '/assets/will-it-fit/experiments/model/river.py',
	Python: (flag) =>
		`https://docs.python.org/3/using/cmdline.html#cmdoption${PYTHON_FLAGS[flag] ?? flag}`,
	curl: (flag) => `https://curl.se/docs/manpage.html#${CURL_FLAGS[flag] ?? flag}`,
};

export function reference(tool: Tool, key: string) {
	if (!key.startsWith('-') && tool !== 'Docker build') {
		return ENVIRONMENT[key];
	}
	// Nested JSON arguments are documented on the parent option.
	const [flag] = key.split('.', 1);
	return OPTIONS[tool](flag);
}
