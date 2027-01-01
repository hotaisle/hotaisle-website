"""Populate an empty Omni cache inside the pinned image. No Hub imports, pip or unpickling."""

import hashlib
import json
import os
import shutil
import stat
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote
from urllib.request import HTTPRedirectHandler, ProxyHandler, build_opener
from zipfile import ZipFile, is_zipfile

HERE = Path(__file__).parent
CACHE = Path('/models')
EXTRA = CACHE / 'omni'


class HTTPSRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not newurl.startswith('https://'):
            raise ValueError('Refusing non-HTTPS redirect')
        return super().redirect_request(req, fp, code, msg, headers, newurl)


HTTP = build_opener(ProxyHandler({}), HTTPSRedirect())


def relative(name):
    if '\\' in name or {'', '.', '..', '__pycache__'}.intersection(name.split('/')):
        raise ValueError(f'Unsafe relative path: {name}')
    return Path(name)


def fetch(path, url, size, expected):
    # The lock records SHA-256 for all weights, executable code and wheels.
    # Small Git-managed Hub metadata may instead have its published Git blob ID.
    if len(expected) == 64:
        digest = hashlib.sha256()
    elif len(expected) == 40 and path.suffix in {'.json', '.txt', '.yaml', '.jinja', '.model', '.tiktoken'}:
        digest = hashlib.sha1(f'blob {size}\0'.encode(), usedforsecurity=False)
    else:
        raise ValueError(f'Missing SHA-256 for {path.name}')
    path.parent.mkdir(parents=True, exist_ok=True)
    with HTTP.open(url, timeout=120) as response, path.open('xb') as out:
        while block := response.read(4 << 20):
            if out.tell() + len(block) > size:
                raise ValueError(f'Oversized download: {path.name}')
            digest.update(block)
            out.write(block)
        if out.tell() != size or digest.hexdigest() != expected:
            raise ValueError(f'Size or digest mismatch: {path.name}')
        os.fchmod(out.fileno(), 0o444)
    # Even weights-only torch.load can dispatch a TorchScript archive.
    if path.suffix in {'.pt', '.pth', '.bin'} and is_zipfile(path):
        with ZipFile(path) as archive:
            for member in archive.namelist():
                parts = member.split('/')
                if 'code' in parts or parts[-1] in {'constants.pkl', 'bytecode.pkl'}:
                    raise ValueError(f'Refusing TorchScript: {path.name}')


def link(source, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    os.link(source, target)


def hub_files(dest, source, rev, files):
    # H3 repeats its text encoder in three trees. Transfer identical, immutable
    # SHA-256 blobs only once and keep all the paths the loaders expect.
    unique, copies = {}, []
    for name, (size, digest) in files.items():
        path = dest / relative(name)
        if len(digest) == 64 and digest in unique:
            copies.append((unique[digest][0], path))
        else:
            url = f'https://huggingface.co/{source}/resolve/{rev}/{quote(name)}'
            unique[digest if len(digest) == 64 else name] = (path, url, size, digest)
    size = sum(entry[2] for entry in unique.values())
    if shutil.disk_usage(CACHE).free < size:
        raise ValueError(f'Insufficient cache space for {source}: need {size} more bytes')
    print(f'Verifying {source}@{rev}: {len(files)} files ({size:,} download bytes)', flush=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        for future in [pool.submit(fetch, *entry) for entry in unique.values()]:
            future.result()
    for original, target in copies:
        link(original, target)
    for name in files:
        if name.endswith('.safetensors.index.json'):
            index = relative(name)
            shards = set(json.loads((dest / index).read_bytes())['weight_map'].values())
            if not shards or any(not s.endswith('.safetensors') or str(index.parent / relative(s)) not in files
                                 for s in shards):
                raise ValueError(f'Invalid shard map: {name}')


def snapshot(checkpoint, record):
    repo = CACHE / 'hub' / ('models--' + checkpoint.replace('/', '--'))
    rev = record['revision']
    dest = repo / 'snapshots' / rev
    hub_files(dest, record.get('source', checkpoint), rev, record['files'])
    (repo / 'refs').mkdir()
    (repo / 'refs/main').write_text(rev)
    return dest


def unpack_tts(wheels):
    # Only extract the three authenticated distributions. Never run package
    # installation hooks or add them to the download process's import path.
    total = 0
    for url, size, digest in wheels:
        wheel = EXTRA / relative(url.rsplit('/', 1)[1])
        fetch(wheel, url, size, digest)
        with ZipFile(wheel) as archive:
            for info in archive.infolist():
                name = relative(info.filename.removesuffix('/'))
                kind = stat.S_IFMT(info.external_attr >> 16)
                total += info.file_size
                if (kind not in (0, stat.S_IFDIR if info.is_dir() else stat.S_IFREG)
                        or name.suffix.lower() in {'.pth', '.pyc'} or info.flag_bits & 1
                        or info.orig_filename != info.filename or total > 2 << 30):
                    raise ValueError(f'Unsafe wheel member: {name}')
                if not info.is_dir():
                    dest = EXTRA / 'tts' / name
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    with archive.open(info) as src, dest.open('xb') as out:
                        shutil.copyfileobj(src, out, length=1 << 20)
                        os.fchmod(out.fileno(), 0o444)
        wheel.unlink()


def speech_view(checkpoint, record, base, wheels):
    dest = EXTRA / 'view'
    view = record['view']
    for name in record['files']:
        link(base / name, dest / name)
    supplement = view.get('supplement', {})
    if supplement:
        hub_files(dest, checkpoint, record['revision'], supplement)
    if 'config' in view:
        (dest / 'config.json').write_text(json.dumps(view['config']) + '\n')
        for folder in view['mounts']:
            (dest / relative(folder)).mkdir()
        unpack_tts(wheels)
    if checkpoint == 'mistralai/Voxtral-4B-TTS-2603':
        params = json.loads((dest / 'params.json').read_bytes())
        voices = params['multimodal']['audio_tokenizer_args']['voice']
        if 'casual_female' not in voices or {f'voice_embedding/{v}.pt' for v in voices} != supplement.keys():
            raise ValueError('Voxtral voice table does not match the pinned embeddings')


def moss_config(base, expected):
    # Use the registered native implementation rather than publisher dispatch.
    config = json.loads((base / 'config.json').read_bytes())
    del config['auto_map']
    config.pop('processor_class', None)
    config['codec_model_name_or_path'] = '/opt/moss_codec'
    data = (json.dumps(config, sort_keys=True, indent=2) + '\n').encode()
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError('MOSS configuration overlay mismatch')
    (EXTRA / 'moss-config.json').write_bytes(data)


def h3_video(checkpoint, record, base):
    # The two FL2VA decoders load Python from their own directories. Keep the
    # HF snapshot code-free and mount just those two reviewed views over it.
    dest = EXTRA / 'vae'
    vae = record['vae']
    prefixes = tuple(name + '/' for name in vae['components'])
    for name in record['files']:
        if name.startswith(prefixes):
            link(base / name, dest / name)
    hub_files(dest, checkpoint, record['revision'], vae['sources'])


def main(checkpoint, source, revision, image):
    lock = json.loads((HERE / 'snapshots.json').read_bytes())
    record = lock['models'][checkpoint]
    if (source, revision, image) != (record.get('source', checkpoint), record['revision'], record['image']):
        raise ValueError('Unreviewed Omni repository, revision or image')
    EXTRA.mkdir()
    if checkpoint == 'IFM/PAN2':
        for name, pin in lock['guardrails'].items():
            fetch(EXTRA / 'panguard' / relative(name), *pin)
    for aux in record.get('auxiliary', []):
        snapshot(aux, lock['auxiliary'][aux])
    base = snapshot(checkpoint, record)
    if 'view' in record:
        speech_view(checkpoint, record, base, lock['wheels'])
    if 'mossConfig' in record:
        moss_config(base, record['mossConfig'])
    if 'vae' in record:
        h3_video(checkpoint, record, base)


if __name__ == '__main__':
    main(*sys.argv[1:])
