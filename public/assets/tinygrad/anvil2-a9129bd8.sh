#!/usr/bin/env bash
# Run as a non-root Docker user on an idle MI300X Linux host.
set -euo pipefail

source_commit=a9129bd8fdd3341b834e90ae783b0fd56ffd52dc
image=python:3.12-slim-trixie@sha256:c0f2c86bffc717a7b42cb53ff6022ff5f51f25f355ef496fca4b06b316e78fcd
dataset=https://huggingface.co/datasets/kjj0/fineweb10B-gpt2/resolve/889765ea1f903759787add96995d81171b632d0c

fetch() {
  curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 -o "$2" "$1"
  printf '%s  %s\n' "$3" "$2" | sha256sum -c -
}

prepare() {
  mkdir data cache
  fetch "https://git.tinygrad.win/geohot/tinygrad/archive/$source_commit.tar.gz" tinygrad.tar.gz \
    eaa3896f64b69601689b24d4e3defff2f684b06829fa9404d49185fa77b8d2d8
  tar -xzf tinygrad.tar.gz --no-same-owner
  while read -r hash shard; do
    fetch "$dataset/$shard" "data/$shard" "$hash"
  done <<'SHARDS'
771fa4a99b9fe0946ffb6e848b4ba5c6a9b0fe87860ebf03bc2c1c7e45f8178e  fineweb_train_000001.bin
d4ba8d2d740905a836a4222d2aff01750560e7d49a51a745a1b3235520aec2cd  fineweb_train_000002.bin
f70fa272369730fd9e39f1848bfe4daa3289b6e490c1e7762777f00ea8b66246  fineweb_train_000003.bin
d8d88850f89fe2030e866380e90d544167467d407080403b830b903543925835  fineweb_train_000004.bin
36cef3fc41863eb6731b41e986edde38e368853ee6deb87b928990bf445a119c  fineweb_train_000005.bin
d80e5b209983e636655fc738fdf281f0132f0298bf4c0848f7e7a6bea6ca06f0  fineweb_train_000006.bin
fa9f94dce61686b5467bc6cd3078424203db23ac254d804a6d8d5d440afc1e11  fineweb_train_000007.bin
308e6937af5d78b7489a8aac3a3951dced5b46103e613f8bc4eb543f5092526c  fineweb_train_000008.bin
1635300891634346ecff3a78d6e489a69c647885f0dcd249fe3eb76fac683458  fineweb_train_000009.bin
5b95c8e0966f0861685b307b23dc5ae42b228ef74b28cb499784ae021f201640  fineweb_val_000000.bin
SHARDS
}

render_nodes() {
  awk '
    FNR == 1 { arch = minor_id = -1 }
    $1 == "gfx_target_version" { arch = $2 }
    $1 == "drm_render_minor" { minor_id = $2 }
    arch == 90402 && minor_id >= 0 { print "/dev/dri/renderD" minor_id; arch = -1 }
  ' "$@" | sort -u
}

gpu_count() {
  if (( $# > 1 )) || [[ ! ${1-8} =~ ^(1|2|4|8)$ ]]; then
    echo 'Usage: bash train.sh [1|2|4|8]' >&2
    return 1
  fi
  echo "${1-8}"
}

select_nodes() {
  local count=$1
  shift
  if (( $# < count )); then
    echo "Expected at least $count gfx942 render nodes in the KFD topology." >&2
    return 1
  fi
  printf '%s\n' "${@:1:count}"
}

# Upstream fixes the last stage to one microbatch and caps n-gram buffers
# for eight ranks. Keep the global batches and n-gram update periods intact.
adapt_width() {
  local trainer=tinygrad/examples/modded_nanogpt/train.py
  echo "1ed475d0a6b0d475a5848ab251f99d71692e609b410fb2693d7b7ff81ffb801e  $trainer" | sha256sum -c -
  sed -i \
    -e 's/^  s3f_ga = .*/  s3f_ga = s3_taper_ga/' \
    -e 's/^      max_chunk = .*/      max_chunk = args.ngram_max_cache/' \
    -e 's/^      max_owner = .*/      max_owner = int(args.ngram_max_cache * 1.25)/' "$trainer"
  sha256sum "$trainer"
}

# tinygrad canonicalizes ("AMD:0",) to "AMD". Keep the example's leading
# rank dimension, but use the real local buffer and never unshard a scalar
# device. The trainer here already includes the width adaptation above.
adapt_one_rank() (
  cd tinygrad/examples/modded_nanogpt
  sha256sum -c - <<'ORIGINAL'
2ce7e873dab5f3e26237523195e5a5e91cc515d9ad823749d95256f5a9a550ee  train.py
3f58c62e9178f75ac4680042b1ea2d85cb6af44c8a1bddf6a005f12b2051c6e3  model.py
e8371af9be476c3461256c28d9bce18c222930239d91d99f686b34071d434e28  ngram.py
a03b64a84c5a53ff62c2cb82623985ed3bbe2a642a36903da451c55a049ee51b  optim.py
c66e82985acd1cdaeb4ce85f03aaa0433fa189d2f0c53013e49a1a454eb8f21f  kernels.py
ORIGINAL

  sed -i \
    -e 's/^    self.world_size = args.gpus$/    assert args.gpus == 1\n&/' \
    -e 's/UOp.from_buffer(mb, dtype)/UOp.from_buffer(mb.bufs[0], dtype)/' \
    -e '/^  if axis is not None: u = u.unshard(axis)$/d' train.py
  sed -i \
    -e 's/UOp.from_buffer(mb, dt)/UOp.from_buffer(mb.bufs[0], dt)/' \
    -e 's/\.reshape(1, \*arr.shape)\.unshard(0)/.reshape(1, *arr.shape)/' \
    -e 's/if isinstance(self.gpus, tuple):/if isinstance(bt.device, tuple):/' model.py
  sed -i -E 's/Tensor\((Tensor\.zeros\(.*\)\.contiguous\(\))\.uop\.unshard\(0\), dtype=[^)]*\)/\1/' \
    model.py ngram.py optim.py
  # Keep the local Adam masters and rank-shaped gradients, even without a collective.
  sed -i \
    -e 's/^    self.local_rep = local_rep and .*/    self.local_rep = local_rep/' \
    -e 's/w_loc = Tensor(\(w.cast.*\.contiguous()\)\.uop\.unshard(0), .*/w_loc = \1/' optim.py
  # One owner, no peer transfers: copy exactly the bounded number of IDs
  # instead of rounding to one of the smaller multi-rank SDMA buckets.
  sed -i \
    -e 's/sharded_t.uop.buffer.bufs\[r\]/sharded_t.uop.buffer/' \
    -e 's/^    buf = self.ids_buf\[gpu_idx\].uop.buffer.ensure_allocated()$/    assert n <= self.max_owner_rows\n&/' \
    -e 's/^    b = _pick_bucket(n, buckets)$/    b = n/' ngram.py
  # Preserve per-rank sampled weights and the accumulation kernels on all
  # eight microbatches, including the full-vocabulary (flattened) LM head.
  sed -i -E \
    -e 's/^  out_shape = \(slots.shape\[0\], T_local, D\) if is_multi else .*/  out_shape = (*slots.shape[:-1], T_local, D)/' \
    -e '/^def _quant_bf16_to_fp8_with_t_into\(/,/^  sharded_0 = /s/^  sharded_0 = .*/  sharded_0 = x.ndim == 3/' \
    -e '/^def (fast_mlp_fp8|fused_lm_head_ce_fp8|fast_linear_bf16)\(/,/^  sharded_0 = /s/^  sharded_0 = is_multi and /  sharded_0 = ndev == 1 or /' \
    -e 's/^  w_sharded = is_multi and w.ndim == 3 and w.uop.axis == 0$/  w_sharded = w.ndim == 3/' kernels.py

  sha256sum -c - <<'ADAPTED'
683b12888fabae7ee5ba3579a60f5fb62b5ca22a292d8b6247b2b8ee433be63f  train.py
c921c2b994c056367cfa9165cfb99008bbec6a4276c5fd8eaec13d819c0905b4  model.py
9febbe54ac1a0ff75a02d91735336a553fa03df9815fb85c98bf6360033d1e44  ngram.py
dd6c6721cac47535572d4455a030c811c5cbaa8873dcc41d6857fdd86359569b  optim.py
4056040ef0b9d5c132ed4eedd9b2fbf4f5800d8865d17431e3087decdf96e929  kernels.py
ADAPTED
)

check_result() {
  awk -F ' [|] ' -v width="${2-8}" '
    BEGIN {
      split("s0_main s1_main s2_p14k s2_p24k s3_taper s3_full", names, " ")
      split("322 360 284 146 68 20", steps, " ")
      split("131072 262144 393216 393216 327680 131072", batches, " ")
    }
    /^=== Modded-NanoGPT tinygrad on / {
      if (++headers != 1 || $0 != "=== Modded-NanoGPT tinygrad on " width "x AMD (gfx942) ===") exit 1
    }
    /^Total steps=1200, total_tokens=330\.6M,/ { trained = headers == 1 }
    /^  s[0-3]_/ && /gbs=/ {
      stage++
      gsub(/ +/, " ", $1)
      gsub(/ /, "", $2)
      if (!trained || $1 != " " names[stage] " : " steps[stage] " steps" ||
          $2 != "gbs=" batches[stage] "(ga=" 8 / width ")") exit 1
    }
    $0 == "=== FINAL EVALUATION (10,485,760 FineWeb val tokens) ===" { evaluated = stage == 6 }
    /^FINAL RESULT / {
      count++
      if (evaluated && NF == 5 && $2 ~ /^raw_val_loss=[0-9]+\.[0-9]+$/ &&
          $3 ~ /^canon_val_loss=[0-9]+\.[0-9]+$/ &&
          $4 ~ /^train_time=[0-9]+\.[0-9]+s \([0-9]+\.[0-9]+m\)$/ &&
          $5 ~ /^total_wall=[0-9]+\.[0-9]+s$/) {
        split($3, parts, "=")
        ok = parts[2] + 0 > 0 && parts[2] + 0 <= 3.28
      }
    }
    END { if (count != 1 || !ok || stage != 6 || headers != 1) exit 1 }
  ' "$1" || { echo 'Expected a full run with canonical validation loss ≤ 3.2800.' >&2; return 1; }
}

main() {
  local width factor selected
  width=$(gpu_count "$@")
  if (( EUID == 0 )); then
    echo 'Use a non-root account with Docker access.' >&2
    exit 1
  fi
  local -a nodes devices groups base args=()
  local node group work tokenizer
  mapfile -t nodes < <(render_nodes /sys/class/kfd/kfd/topology/nodes/*/properties)
  selected=$(select_nodes "$width" "${nodes[@]}")
  mapfile -t nodes <<< "$selected"
  echo "GPU devices: ${nodes[*]}"
  for node in /dev/kfd "${nodes[@]}"; do
    [[ -c "$node" ]] || { echo "Missing GPU device: $node" >&2; exit 1; }
    devices+=(--device "$node")
  done
  mapfile -t groups < <(stat -c %g /dev/kfd "${nodes[@]}" | sort -u)
  for group in "${groups[@]}"; do devices+=(--group-add "$group"); done

  work=$(mktemp -d "$PWD/tinygrad.XXXXXXXX")
  echo "Keeping data, caches and logs in $work"
  cd "$work"
  prepare
  if (( width < 8 )); then
    adapt_width
    factor=$((8 / width))
    args=(--gpus "$width" --t_base "$((16384 * factor))" --ga_schedule "$factor,$factor,$factor"
          --s3_taper_ga "$factor" --ngram_max_cache "$((450000 * factor))")
    if (( width == 1 )); then
      adapt_one_rank
      # The single-device graph unrolls all eight microbatches. Evict it between stages.
      args+=(--no_keep_all_jits)
    fi
  fi
  base=(docker run --rm --user "$(id -u):$(id -g)" --cap-drop ALL --security-opt no-new-privileges
        --shm-size=16g --ulimit memlock=-1 -e HOME=/cache -e TIKTOKEN_CACHE_DIR=/cache/tiktoken
        -v "$work/cache:/cache" --entrypoint /bin/bash)
  # Install only binary wheels and cache the tokenizer before exposing source or GPUs.
  tokenizer='import tiktoken; assert tiktoken.get_encoding("gpt2").n_vocab == 50257'
  "${base[@]}" -i "$image" -ec '
    python3 -m pip --disable-pip-version-check install --no-cache-dir --only-binary=:all: \
      --target=/cache/packages --require-hashes -r /dev/stdin
    PYTHONPATH=/cache/packages python3 -c "$1"
  ' bash "$tokenizer" <<'WHEELS'
https://stable.repo.amd.com/rocm/whl-next/rocm-sdk-core/rocm_sdk_core-10.0.0-py3-none-linux_x86_64.whl --hash=sha256:3bf4a72d11aa2a4ee1e90572c73630f937d38c1b7af4dda45b483b54655138a7
numpy==2.2.6 --hash=sha256:fd83c01228a688733f1ded5201c678f0c53ecc1006ffbc404db9f7a899ac6249
tiktoken==0.12.0 --hash=sha256:edde1ec917dfd21c1f2f8046b86348b0f54a2c0547f68149d8600859598769ad
regex==2026.12.31 --hash=sha256:70cfa94325327d32cc77c21002004895ca8ed224819300c344897cff86b3dd92
requests==2.34.2 --hash=sha256:2a0d60c172f83ac6ab31e4554906c0f3b3588d37b5cb939b1c061f4907e278e0
certifi==2026.11.20 --hash=sha256:7422df25243767b9877031a2248cb14d09ddac9beee846f4cef3d5c9191d488f
charset-normalizer==3.5.3 --hash=sha256:e5e4785d8a0adeadfbdf75f4efc357911842674651cbafd7e97f69b11ec3cbc6
idna==3.22 --hash=sha256:31a31af1332d71003834bba75d6ace36b5c68932a27e803d745d3fb0e78988e4
urllib3==2.8.1 --hash=sha256:12e17a1ecf5a4b92c85b50e43c624b039033bf0ffadb98f77cd8e53fa57b0435
WHEELS
  "${base[@]}" --network none "${devices[@]}" -v "$work/tinygrad:/tinygrad:ro" -v "$work/data:/data" \
    -w /tinygrad -e DEV=AMD -e PYTHONPATH=.:/cache/packages -e PYTHONDONTWRITEBYTECODE=1 "$image" -euc '
      sdk=/cache/packages/_rocm_sdk_core/lib
      # The trainer also compiles CPU kernels, even with DEV=AMD.
      export CC="$sdk/llvm/bin/clang"
      export COMGR_PATH="$sdk/libamd_comgr.so.3" LLVM_PATH="$sdk/llvm/lib/libLLVM.so.23.0git"
      # tinygrad probes the ABI first, then loads its COMGR 3 bindings separately.
      export COMGR_3_PATH="$COMGR_PATH"
      for lib in "$COMGR_PATH" "$LLVM_PATH"; do
        if [[ ! -r $lib ]]; then echo "Missing ROCm library: $lib" >&2; exit 1; fi
      done
      "$CC" --version
      python3 -c "$1"
      python3 -m unittest -v \
        test.null.test_allreduce.TestP2PCollectives \
        test.null.test_gen_float4.TestAMDVectorize \
        test.runtime.test_jit.TestJitCases.test_capture_first \
        test.runtime.test_tensor_cores.TestTC_2_16x16x32_fp8e4m3fnuz_fp8e5m2fnuz_f32 \
        test.runtime.test_tensor_cores.TestTC_3_16x16x32_fp8e5m2fnuz_fp8e4m3fnuz_f32
      shift
      echo "Training: python3 examples/modded_nanogpt/train.py --data_dir /data $*"
      time -p python3 examples/modded_nanogpt/train.py --data_dir /data "$@"
    ' bash "$tokenizer" "${args[@]}" 2>&1 | tee run.log
  echo 'f3907ea6a993a1edfe5806ed0391b0af23865d9bd7e227398a251a355832c8a1  data/.canon_mask_50304.npy' | sha256sum -c -
  check_result run.log "$width"
  echo 'Canonical validation target met.'
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then main "$@"; fi
