"""Verify the effective mounts and runtime inside the pinned image before serving."""

import csv
import hashlib
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path


HERE = Path(__file__).parent


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def digest(value):
    data = json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False)
    return hashlib.sha256(data.encode()).hexdigest()


def readonly(path):
    require(os.statvfs(path).f_flag & os.ST_RDONLY, f'Expected a read-only mount: {path}')


def verify(path, expected):
    require(path.is_file() and not path.is_symlink(), f'Unexpected file: {path}')
    # The pinned SGLang 0.5.20 image uses Python 3.10 (no hashlib.file_digest).
    checksum = hashlib.sha256()
    buf = memoryview(bytearray(min(path.stat().st_size, 1024 * 1024)))
    with path.open('rb', buffering=0) as stream:
        while size := stream.readinto(buf):
            checksum.update(buf[:size])
    require(checksum.hexdigest() == expected, f'SHA-256 mismatch: {path}')


def checkpoint(repo, revision):
    # Only the named, reviewed Python files are allowed, including when the
    # server enables trust_remote_code. Never execute the publisher's installer.
    snapshot = repo / 'snapshots' / revision
    readonly(snapshot)
    require((repo / 'refs/main').read_text() == revision, 'Unexpected main revision')
    files = json.loads((HERE / f'{revision}.json').read_text())
    require({p.name for p in snapshot.iterdir()} == files.keys(), 'Unexpected snapshot contents')

    def check(name):
        path = (snapshot / name).resolve(strict=True)
        require(path.parent in (snapshot, repo / 'blobs'), f'Unexpected checkpoint link: {name}')
        verify(path, files[name])

    print('Verifying pinned metadata, code and all weight shards before loading...', flush=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        for _ in pool.map(check, files):
            pass


def vllm_tables(aiter, table):
    # Inspect every matching 304-CU row *before* AITER merges and deduplicates
    # its tables. Even a lower-priority conflicting entry is unsafe.
    pins = json.loads((HERE / 'vllm.json').read_text())
    for name, sha in pins['files'].items():
        verify(aiter.parent / name, sha)
    configs = aiter / 'configs'
    paths = [configs / 'tuned_fmoe.csv']
    paths.extend(p for p in (configs / 'model_configs').glob('*tuned_fmoe*.csv') if 'untuned' not in p.name)
    require(sorted(str(p.relative_to(configs)) for p in paths) == pins['tables'], 'Unexpected AITER table set')
    columns = ('cu_num', 'token', 'model_dim', 'inter_dim', 'expert', 'topk')
    tokens = set()
    for path in paths:
        require(not path.is_symlink(), f'Unexpected AITER table link: {path}')
        with path.open(newline='') as stream:
            rows = csv.DictReader(stream)
            require(set(columns).issubset(rows.fieldnames or ()), f'Unknown table layout: {path}')
            for row in rows:
                cu, m, dim, inter, experts, topk = (int(row[k]) for k in columns)
                if (cu, dim, inter, experts, topk) != (304, 6144, 256, 257, 9):
                    continue
                require(path == table and row['gfx'] == 'gfx942' and m not in tokens, f'Dispatch conflict: {path}')
                require('emsort' not in str(row).lower(), 'Unsafe GLM dispatch')
                if m in (8, 16):
                    require(row['kernelName1'].endswith('_1tg_16x128_flat_pf3E') and
                            all(row[k] == '1' for k in ('flat', 'run_1stage', 'xbf16')), 'Wrong flat kernel')
                tokens.add(m)
    require(tokens == {1 << i for i in range(15)}, 'Incomplete GLM dispatch table')


def overlay(policy):
    if policy['kind'] == 'glm':
        table = Path(policy['table'])
        aiter = table.parents[2]
        readonly(table)
        verify(table, policy['digest'])
        verify(aiter / 'jit/module_moe_fmoe_asm.so', policy['module'])
        for key in os.environ:
            require(not key.startswith(('AITER_CONFIG_', 'AITER_SELECT', 'AITER_MOE', 'HSA_OVERRIDE_GFX_VERSION')),
                    f'Unsafe dispatch override: {key}')
        if policy['vllm']:
            for key in os.environ.keys() - set(policy['env']):
                require(not key.startswith(('AITER_FLYDSL', 'AITER_ROOT', 'VLLM_ROCM_USE_AITER_',
                                            'VLLM_ATTENTION_BACKEND', 'VLLM_ENABLE_V1_MULTIPROCESSING',
                                            'VLLM_USE_PRECOMPILED', 'TORCH_FORCE_', 'HF_HUB_CACHE', 'TRANSFORMERS_CACHE')),
                        f'Unexpected vLLM override: {key}')
            require(not os.environ.get('LD_PRELOAD'), 'Unexpected preload')
            vllm_tables(aiter, table)
    elif policy['kind'] == 'ling':
        for name, sha in policy['files'].items():
            path = Path(name)
            readonly(path)
            verify(path, sha)
    elif policy['kind'] == 'minimax':
        site = Path(policy['site'])
        files = json.loads((HERE / 'decord2.json').read_text())
        require(digest(files) == policy['installedSha256'], 'Unreviewed decoder file list')
        found = set()
        for directory in (site / 'decord', site / 'decord2.libs'):
            readonly(directory)
            for path in directory.rglob('*'):
                require(not path.is_symlink(), 'Unexpected decoder symlink')
                if not path.is_dir():
                    found.add(str(path.relative_to(site)))
        require(found == files.keys(), 'Unexpected decoder contents')
        for name, sha in files.items():
            verify(site / name, sha)
    else:
        raise SystemExit('Unknown overlay')


def devices(count):
    import torch

    require(torch.cuda.device_count() == count, f'Expected {count} visible MI300X GPUs')
    for index in range(count):
        gpu = torch.cuda.get_device_properties(index)
        require(gpu.gcnArchName.split(':')[0] == 'gfx942' and gpu.multi_processor_count == 304,
                f'Expected a gfx942 MI300X with 304 CUs at index {index}')


def main(policy, argv):
    env = {k: os.environ[k] for k in policy['env']}
    require(digest([argv, env]) == policy['command'], 'Unreviewed command or environment')
    readonly(HERE)
    overlay(policy)
    devices(policy['count'])
    repo = Path('/models/hub') / ('models--' + policy['checkpoint'].replace('/', '--'))
    checkpoint(repo, policy['revision'])
    if policy.get('monitor'):
        os.execv(sys.executable, [sys.executable, '-I', '-B', str(HERE / 'monitor.py'), *argv])
    os.execvp(argv[0], argv)


if __name__ == '__main__':
    main(json.loads(sys.argv[1]), sys.argv[2:])
