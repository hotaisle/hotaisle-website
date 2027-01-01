# SPDX-License-Identifier: Apache-2.0
# Hot Aisle Penance launcher. For the pinned vLLM ROCm image only.
# Wrapper registration adapted from vllm-project/vllm#78009 (451e03df6149),
# Copyright contributors to the vLLM project. https://www.apache.org/licenses/LICENSE-2.0
# Weights are fetched from the authors, not redistributed by this launcher.
import hashlib
import os
import sys
from importlib import metadata
from pathlib import Path

VERSION = "0.36.0+rocm101"
IMAGE = "vllm/vllm-openai-rocm@sha256:84d624a56f77ef63dbe36063550838b510e7e7f088a00643669f1b4b56a044f1"
WORK = Path("/tmp/penance")
INPUTS = [
    ("soumyarupsarkar/DeepSeek-V4.1-Flash-1214-DERISKED-Penance", "0b5b32567a62bcf755906af3f7cfb772323ecfef", {
        "adapter_config.json": (2970, "982f5f125399ab8ca8d3482b39ff662dfa9bf9db50a86e03eaae86994b20d17e"),
        "adapter_model.safetensors": (95051736, "d68574456654f94f66222ba3ff0c7afc1687113de89c0f766529c33250534161"),
    }),
    ("Blackfrost-Research/DeepSeek-V4.1-Flash-1214-DERISKED-FP8", "492de51351f7e1c579df7a09a947a4c27e98e1e3", {
        "chat_template.jinja": (17077, "fdcec095c496ddd4f7bf5272d906814a2f59c781a9a5075feefa6eae337b9910"),
        "config.json": (3311, "8be45ce0476004a3f529fd896115a4a2e800a129ad2d3ec05b16050f52e21879"),
        "model-00001-of-00048.safetensors": (148030088, "17a6baca72a616b1de7f0764b0a28795d8478f4e87542b98a3255916963afab5"),
        "model-00002-of-00048.safetensors": (1323858272, "c388fc7b24d9ebb91ce7867ddb3209aa3f198313b0db24f9f393ede6f1b9ada6"),
        "model-00003-of-00048.safetensors": (7415462408, "d21bd1bb0ff01b653ff96d485b87cde9ad04d1d79dd9b601deb4a8c6ab3e9eab"),
        "model-00004-of-00048.safetensors": (7415462408, "df9647aaa1024f208a66fd2cbdab56988667a95570400642f5d89a79d5adc941"),
        "model-00005-of-00048.safetensors": (7431657144, "a9e7c1cb22dbd26e8445bbd0eca09fcfc3aa7b18da6ec61a12f7ff27fa7dd1d9"),
        "model-00006-of-00048.safetensors": (7415462408, "49d6fa14c06071d4cddd2968172b786c748f803ea0077e60123c257552153111"),
        "model-00007-of-00048.safetensors": (7415462408, "35b724ce3b1b892b623b4f12905d82a0334d823db60c631ff8473d574fe32d7b"),
        "model-00008-of-00048.safetensors": (7415462408, "d48a9f1e7bcbf5e3ea84cdfa5aea50f294dce0b940d4c886045db6edebee2854"),
        "model-00009-of-00048.safetensors": (7415462408, "3abbfa827334ceff204f34b96068d67f0495a08e0b9f3262229d90d9b9dc2ab7"),
        "model-00010-of-00048.safetensors": (7415462408, "dc7810691df8e6e93b3a64da50ca5d97ad4319b3bb846871a6dae1d487e3e7fa"),
        "model-00011-of-00048.safetensors": (7431657144, "38b50133df308b1d4d2a77f85d3ee26daf5fff2f1249eaa3dbe3ba364d2cfb5f"),
        "model-00012-of-00048.safetensors": (7415462408, "1b27622a7f1740771435df52274a57f3d7226b47c0b85966254457001064057c"),
        "model-00013-of-00048.safetensors": (7415464752, "035360a9e75f801a36cdc8d058a8fc50c4ac6fee870d00abb15c5d6b71bbf95b"),
        "model-00014-of-00048.safetensors": (7415464752, "902a296d88fcfd3ff2045ccaf4f6b4079383288ccd5f73d472771cde330fe79d"),
        "model-00015-of-00048.safetensors": (7415464752, "cb6b96588fc0d1d69c70522dd264fe7b82bf9815446c241a7cfd58355f5918c8"),
        "model-00016-of-00048.safetensors": (7415464752, "a3a0be365f5b8e2789fff0915aebbb3d091c26a25cfce172b9065650dd0ac7d4"),
        "model-00017-of-00048.safetensors": (7431659512, "fbbd7c642e7c9eab0fcf1121f319386b490aeef8a44fc570e37037f6e517c171"),
        "model-00018-of-00048.safetensors": (7415464768, "d8f2e0a55b2380d40300fbf281ed478640f1afb184f1ec5cd9265b855d405ca0"),
        "model-00019-of-00048.safetensors": (7415464768, "3d7d21bf9fd3608378d13c53cf0a463bbfe3c3c7206d8be5f1c30990191157e0"),
        "model-00020-of-00048.safetensors": (7415464768, "8b461be7b590ff9cb23d4805933dedaea59d47eeb8efa5208880dc568ede720f"),
        "model-00021-of-00048.safetensors": (7415464768, "7a82f98eeca3f1907f4b08c9e44380c42e5675000975ac886bfee26c45247e9e"),
        "model-00022-of-00048.safetensors": (7415464768, "0be5b076b36ea85d82f60993edc8871f4537ccab20ce24fa6f081072ac58dc6f"),
        "model-00023-of-00048.safetensors": (7426416480, "8ecbcc05ccc7db591359e29f0598dbe28377a19e218597f9390475fcbd67484e"),
        "model-00024-of-00048.safetensors": (7415464768, "8d56cf3604deef008d27a8b67cb0494b46b0e8a3eee17c8b31b1aaa31d1d277a"),
        "model-00025-of-00048.safetensors": (7415464768, "365780c4e3efb316b5d6e4b0cb7fba2b12096c636b557ea2e31c249bccd5c959"),
        "model-00026-of-00048.safetensors": (7415464768, "aab8119d085e0947a7418e96e341fd486d57b7ae7057bd034b70f568aab23746"),
        "model-00027-of-00048.safetensors": (7421040792, "240450c6d9aaf327dc123993298ad8a0e100b5c13d9fcf8dcc5d5cc152a8518d"),
        "model-00028-of-00048.safetensors": (7415464768, "87539d5010b4d133819bc21fb5323ce62e0255e269e92e1640a9acbc7cb234fb"),
        "model-00029-of-00048.safetensors": (7415464768, "23b72179aacb0456b8629aa5e425aa5b0acbf9988d69101d0742a6ee42c26893"),
        "model-00030-of-00048.safetensors": (7415464768, "0a11a6bb31aa15e62d91214d6a8bb2a3ba514f7025187372207c006729ec8aa8"),
        "model-00031-of-00048.safetensors": (7421040792, "87d3a80037de132e707d80c0ade44af1a63a40838d94ae6ef16f639539c67f9a"),
        "model-00032-of-00048.safetensors": (7415464768, "c82f4a23c602ac1763e3cd2f83cb19ba4dbc859be61bfb364e73e6f5685a71b4"),
        "model-00033-of-00048.safetensors": (7415464768, "9fa0eeb6c23b51bb77d5aac4b4f725bf853907a7ceecdbd7811232d07d542b19"),
        "model-00034-of-00048.safetensors": (7415464768, "5c24d0b3bfbd56781339d44d17de3673ad7799d57c378ebb8cd1110ead8d3ee8"),
        "model-00035-of-00048.safetensors": (7395337408, "e0ffc7a451710d9270d5ecb1df101e56c951b1ad70db79c958d94456e344a05e"),
        "model-00036-of-00048.safetensors": (7389761384, "9ab1e7aa307b8bf6b60f2d95e6f6fb2693f1d2e25220158fca1582be065cde37"),
        "model-00037-of-00048.safetensors": (7389761384, "f8f8d57d3863d814bd6765942b3d930ed7aa7a52f7a22fbe1d011f96c1778dcd"),
        "model-00038-of-00048.safetensors": (7389761384, "dfb7db5b400fc211a5be7a899a67c5448a039e5f642b5f12456e837a2baa7d25"),
        "model-00039-of-00048.safetensors": (7395337408, "705acb852bd9caafc4fe8fa3a189ebf51a79b53f1ebf6271ce1567e70e8cbf30"),
        "model-00040-of-00048.safetensors": (7389761384, "2b9fe3e2f604ed8e58f6413d0a5ecafab7a44bde896917aa4d375be7ad248abc"),
        "model-00041-of-00048.safetensors": (7389761368, "71d18457aaf48c60dd75b32baf6f550530edc30f0d7505e2311d44cc8480708a"),
        "model-00042-of-00048.safetensors": (7389761368, "85330b69167dabf8e01c94210f2eec692a97c78709f5435610bc99b552c8e880"),
        "model-00043-of-00048.safetensors": (1323837624, "e9de22078362651dfacdf0ecebff2699c33653983446eef678b522227479dedc"),
        "model-00044-of-00048.safetensors": (2652728736, "bcd15715bae3ddf00fd24d85e3291785a61de8bedaf987edc0ee44c7ca70baf1"),
        "model-00045-of-00048.safetensors": (2573998176, "03776448a589f3c54040c13992d6861c9a97863c06f9e3e1e6594bc789b51d6e"),
        "model-00046-of-00048.safetensors": (2706402896, "2e165d944b2cbec1792e8187f938c2e14fdb4e8e38c6361b989050702e1914d1"),
        "model-00047-of-00048.safetensors": (101535150936, "d2f2b00b1913d0c508acee1c04051c648ce9dcf4e0328702fc5f0ed4d14dc7bf"),
        "model-00048-of-00048.safetensors": (101537926640, "56f2a0e34e77d02ced3a9a25569283b1836dd0480faeb5c26811d9fdb70e9ead"),
        "model.safetensors.index.json": (7470294, "defec104573adef334cdd62afa003f4b939dbfdd5b027c1b429b040a6972e05e"),
        "tokenizer.json": (6367257, "c90dfa01249db1be4245780a052ede752e1361c612ac6d08e2bdada7d599476b"),
        "tokenizer_config.json": (801, "6ac8c8dc065ed118161d02dd532749ae3f52c243deac27872134fae2f50d8547"),
    }),
]
PATCHES = [
    ("models/deepseek_v41/amd/vl_model.py",
     "93f798f9f528ba9ad05545e7504cf4e052361803d27f111db0460148d242f00c",
     "baaa1ecc87004cf29d85cbc8591e800b8b093d9c103b1204cb753f07217399d8", [
        ("""# SPDX-License-Identifier: Apache-2.0
""",
         """# SPDX-License-Identifier: Apache-2.0
# Modified by Hot Aisle for the Penance LoRA on ROCm; local container only.
"""),
        ("""    SupportsEncoderCudaGraph,
    SupportsMultiModal,""",
         """    SupportsEncoderCudaGraph,
    SupportsLoRA,
    SupportsMultiModal,"""),
        ("from vllm.model_executor.models.utils import (",
         """from vllm.model_executor.models.module_mapping import MultiModelKeys
from vllm.model_executor.models.utils import ("""),
        ("""    SupportsEagle3,
):""",
         """    SupportsEagle3,
    SupportsLoRA,
):"""),
        ("""    packed_modules_mapping = DeepseekV41LLMForCausalLM.packed_modules_mapping
""",
         """    packed_modules_mapping = DeepseekV41LLMForCausalLM.packed_modules_mapping
    lora_skip_prefixes = ["mtp.", "vision.", "aligner."]

    def get_mm_mapping(self) -> MultiModelKeys:
        return MultiModelKeys.from_string_field(
            language_model="language_model", connector="aligner", tower_model="vision."
        )

    def configure_penance(self, manager, config):
        from vllm.distributed import get_tensor_model_parallel_rank

        decoder = self.language_model.model
        opts = manager.lora_config
        rank = get_tensor_model_parallel_rank()
        if (get_tensor_model_parallel_world_size() != 4 or not 0 <= rank < 4
                or len(decoder.layers) != 40 or decoder.decoder_replay_layers is not None
                or config.cache_config.swa_bounded_replay or not config.model_config.enforce_eager
                or config.speculative_config is not None or opts.fully_sharded_loras
                or opts.max_lora_rank != 32 or opts.max_loras != 1 or opts.lora_dtype != torch.bfloat16):
            raise ValueError("Penance requires eager TP4, BF16 LoRA rank 32, one slot, no replay or speculation")
        # Sizes are local to this rank. The first two projections are replicated.
        layout = {"fused_wqa_wkv": (1, 5120, (1280, 512)),
                  "wq_b": (4, 1280, (8192,)), "wo_b": (4, 2048, (5120,))}
        targets = {f"language_model.model.layers.{i}.attn.{key}"
                   for i in range(15, 40) for key in layout}
        if (manager.modules.keys() != targets or len(opts.target_modules or ()) != len(targets)
                or set(opts.target_modules) != targets):
            raise ValueError("Penance requires exactly 75 attention modules")
        for name, mod in manager.modules.items():
            key = name.rsplit(".", 1)[1]
            layer = decoder.layers[int(name.split(".")[3])]
            attn = layer.attn
            tp, width, slices = layout[key]
            if (mod is not getattr(attn, key) or mod._enable_aux_cuda_stream
                    or mod.tp_size != tp or mod.tp_rank != rank % tp
                    or mod.input_size != width or mod.output_slices != slices
                    or len(mod.lora_a_stacked) != len(slices) or len(mod.lora_b_stacked) != len(slices)):
                raise ValueError(f"Unexpected Penance layout: {name}")
            if key != "fused_wqa_wkv":
                continue
            root = name.rsplit(".", 1)[0]
            if manager.packed_modules.get(name) != [root + ".wq_a", root + ".wkv"]:
                raise ValueError(f"Unexpected Penance packed projections: {name}")
            if (layer.use_sequence_parallel or layer.mono is not None or layer.akr_mhc is not None
                    or attn.akr is not None or attn._wqa_wkv_scale is not None
                    or attn._wo_b_scale is not None or not attn.wo_b.base_layer.reduce_results):
                raise ValueError(f"Penance cannot use direct or preshuffled projections: {name}")
            # Quantizing the activation before dispatch would bypass LoRA's BF16 input.
            layer.attn_seam_mxfp8 = False
            attn._wq_b_uses_aiter_block_scaled = False

    def check_penance_weights(self, manager, adapter):
        if adapter.rank == 8 and getattr(adapter, "_penance_warmup", False):
            return
        if adapter.rank != 32 or adapter.loras.keys() != manager.modules.keys():
            raise ValueError("Penance adapter does not match all attention modules")
        for name, weights in adapter.loras.items():
            mod = manager.modules[name]
            packed = name in manager.packed_modules
            if (weights.rank != 32 or weights.is_packed != packed
                    or (weights.lora_alphas if packed else [weights.lora_alpha]) != [64] * len(mod.output_slices)
                    or (weights.scaling if packed else [weights.scaling]) != [1] * len(mod.output_slices)):
                raise ValueError(f"Unexpected Penance rank or scaling: {name}")
            a = weights.lora_a if packed else [weights.lora_a]
            b = weights.lora_b if packed else [weights.lora_b]
            width = mod.input_size * (mod.tp_size if name.endswith(".wo_b") else 1)
            columns = mod.tp_size if name.endswith(".wq_b") else 1
            for left, right, size in zip(a, b, mod.output_slices, strict=True):
                if (left is None or right is None or left.dtype != torch.bfloat16
                        or right.dtype != torch.bfloat16 or tuple(left.shape) != (32, width)
                        or tuple(right.shape) != (size * columns, 32)):
                    raise ValueError(f"Missing or mis-sized Penance projection: {name}")
"""),
    ]),
    ("lora/model_manager.py",
     "f93f2f8e3aefde17c466e21d4144b8c5be1b0c38310c436ad3ae4d42565b448e",
     "7c46417fcb90673e1a01db83ab831c46a5ae81f019296be00adb3707c9d8d541", [
        ("""# SPDX-License-Identifier: Apache-2.0
""",
         """# SPDX-License-Identifier: Apache-2.0
# Modified by Hot Aisle for the Penance LoRA on ROCm; local container only.
"""),
        ("        self._create_lora_modules()",
         """        self._create_lora_modules()
        self.model.configure_penance(self, vllm_config)"""),
        ("        lora_model = self._registered_adapters[lora_id]",
         """        lora_model = self._registered_adapters[lora_id]
        self.model.check_penance_weights(self, lora_model)"""),
        ("        model = LoRAModel(lora_id, rank, {})",
         """        model = LoRAModel(lora_id, rank, {})
        model._penance_warmup = True"""),
    ]),
]
TARGETS = [f"language_model.model.layers.{i}.attn.{projection}"
           for i in range(15, 40) for projection in ("fused_wqa_wkv", "wq_b", "wo_b")]
ARGS = [
    "vllm", "serve", "Blackfrost-Research/DeepSeek-V4.1-Flash-1214-DERISKED-FP8",
    "--revision", "492de51351f7e1c579df7a09a947a4c27e98e1e3",
    "--tokenizer-mode", "deepseek_v41",
    "--tensor-parallel-size", "4",
    "--moe-backend", "aiter",
    "--engram-config", "{\"cpu_offload\":true}",
    "--tool-call-parser", "deepseek_v41",
    "--enable-auto-tool-choice",
    "--reasoning-parser", "deepseek_v41",
    "--mm-encoder-tp-mode", "data",
    "--max-model-len", "8192",
    "--max-num-seqs", "64",
    "--enforce-eager",
    "--enable-lora",
    "--max-lora-rank", "32",
    "--max-loras", "1",
    "--lora-split-k-reduction", "kernel",
    "--no-swa-bounded-replay",
    "--lora-modules", "DeepSeek-V4.1-Flash-1214-DERISKED-Penance=/tmp/penance/adapter",
    "--port", "8000",
    "--host", "0.0.0.0",
]


def patch_files(package, version):
    if version != VERSION:
        raise ValueError(f"Expected vLLM {VERSION} in {IMAGE}, not {version}")
    files = {}
    for name, original, patched, edits in PATCHES:
        path = package / name
        source = path.read_bytes()
        if hashlib.sha256(source).hexdigest() != original:
            raise ValueError(f"Unexpected source: {name}")
        text = source.decode()
        for before, after in edits:
            if text.count(before) != 1:
                raise ValueError(f"Ambiguous change: {name}")
            text = text.replace(before, after)
        if hashlib.sha256(text.encode()).hexdigest() != patched:
            raise ValueError(f"Unexpected patched source: {name}")
        compile(text, str(path), "exec")
        files[path] = text
    return files


def verify(path, size, expected):
    if not path.is_file() or path.stat().st_size != size:
        raise ValueError(f"Missing or truncated: {path.name}")
    with path.open("rb") as src:
        if hashlib.file_digest(src, "sha256").hexdigest() != expected:
            raise ValueError(f"Checksum mismatch: {path.name}")


def snapshots(work, cache, offline):
    # Expose only verified data, not other files present in a shared cache.
    for index, (repo, revision, files) in enumerate(INPUTS):
        local = Path("models--" + repo.replace("/", "--")) / "snapshots" / revision
        if offline:
            source = cache / local
        else:
            from huggingface_hub import snapshot_download
            source = Path(snapshot_download(repo, revision=revision, cache_dir=cache,
                                           allow_patterns=list(files), token=False, max_workers=4))
        target = work / "hub" / local if index else work / "adapter"
        target.mkdir(mode=0o700, parents=True)
        for name, (size, sha) in files.items():
            path = (source / name).resolve(strict=True)
            if not path.is_relative_to(cache.resolve(strict=True)):
                raise ValueError(f"File outside cache: {name}")
            verify(path, size, sha)
            (target / name).symlink_to(path)
            print("Verified", repo, revision, name, sha, flush=True)
        if index:
            refs = target.parent.parent / "refs"
            refs.mkdir()
            (refs / "main").write_text(revision)


def main(args):
    if (args != ARGS or os.environ.get("VLLM_LORA_ENABLE_DUAL_STREAM") != "0"
            or os.environ.get("VLLM_TUNED_CONFIG_FOLDER")
            or os.environ.get("VLLM_ALLOW_RUNTIME_LORA_UPDATING", "0") != "0"):
        raise ValueError("Use the reviewed Penance launch arguments and synchronous LoRA")
    dist = metadata.distribution("vllm")
    changes = patch_files(Path(dist.locate_file("vllm")), dist.version)
    WORK.mkdir(mode=0o700)
    snapshots(WORK, Path(os.environ["HF_HOME"]) / "hub", os.environ.get("HF_HUB_OFFLINE") == "1")
    for path, text in changes.items():
        path.write_text(text)
        print("Patched", path.name, hashlib.sha256(text.encode()).hexdigest(), flush=True)
    os.environ.update(HF_HOME=str(WORK), HF_HUB_CACHE=str(WORK / "hub"),
                      HF_MODULES_CACHE=str(WORK / "modules"), HF_HUB_OFFLINE="1",
                      TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_IMPLICIT_TOKEN="1",
                      PYTHONPYCACHEPREFIX=str(WORK / "bytecode"), PYTHONDONTWRITEBYTECODE="1")
    argv = [*args, "--lora-target-modules", *TARGETS]
    os.execvp(argv[0], argv)


if __name__ == "__main__":
    main(sys.argv[1:])
