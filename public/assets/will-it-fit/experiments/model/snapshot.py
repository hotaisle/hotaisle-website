"""Verify and adapt a fresh, allow-listed Hub snapshot without importing model code."""

import base64
import hashlib
import json
import os
import sys
from pathlib import Path

INDEX = 'model.safetensors.index.json'
ASSETS = Path(__file__).parent


def verify(data, expected, name):
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f'Unexpected SHA-256 for {name}')
    return data


def checked(path, expected):
    return verify(path.read_bytes(), expected, path.name)


def put(path, data, expected):
    verify(data, expected, path.name)
    # Hub snapshots normally point at shared blobs. Replace the link, not its target.
    path.unlink(missing_ok=True)
    path.write_bytes(data)


def header(path):
    with path.open('rb') as stream:
        prefix = stream.read(8)
        size = int.from_bytes(prefix, 'little')
        if not 0 < size <= 300000:
            raise ValueError(f'Unexpected safetensors header size: {path.name}')
        return prefix + stream.read(size)


def ernie(root, pins, shards):
    # Both sizes share the same SentencePiece tokenizer, template and processor inputs.
    inputs = {
        'tokenizer.model': '2ed2203974453df691287a0432c06737f1b17f20f5ab325fb33e31844d90ddb0',
        'tokenizer_config.json': 'f47d88241265adfb53508e7143ba3049cead2f41c8cd6bb81479a747e0c64220',
        'preprocessor_config.json': 'daed0971ca41bfe6bbb15be465fbee10b8b4900a54d8d0f9edbf68b6e689218c',
        'chat_template.json': 'fde9aa8e9811392aa81cd7ee9c7b66fdf2345e4fe94977227427a1ecc532f73e',
        'generation_config.json': '82b75367512a69c9882a37b68a92b722e95386af59a432d929226ccd7840ed4f',
        'added_tokens.json': 'feea71fd871e27758410175c945fe72306fc0abedcfc4ddc5b47b988bd04497b',
        'special_tokens_map.json': 'b1b92788fd1e393051d620f5e4daa28463e99f40409459869f6d08ce4330f1d7',
        'config.json': {
            'e3815e65c607ea211bfe21b46ab0cd264b76731c': '16bc6e8c32957a78360dda7dde9b4b63b6641455a0d68090a5e19c9a5ef79a30',
            'a3d5a8439d67c9a69003a1f7aac0961c6f1bc20d': '7c0e1d13fc67022e0b5cdefd3485321f05375c38d7b4c032998e30c9de84e836',
        }[root.name],
        INDEX: pins['indexSha256'],
        'configuration_ernie4_5_vl.py': pins['mountedPython']['configuration_ernie4_5_vl.py'],
    }
    for name, digest in inputs.items():
        checked(root / name, digest)
    sizes = {p.name: p.stat().st_size for p in shards}
    verify(json.dumps(sizes, sort_keys=True).encode(), pins['shardSizesSha256'], 'ERNIE shard sizes')
    processor = 'processing_ernie4_5_vl.py'
    put(root / processor, (ASSETS / 'ernie_processing.py').read_bytes(), pins['mountedPython'][processor])


def intern(root, pins):
    for name, digest in pins['reviewedPython'].items():
        checked(root / name, digest)
    path = root / 'preprocessor_config.json'
    config = json.loads(checked(path, pins['originalSha256']))
    # Keep the declared Qwen3VLProcessor rather than the repository's URI reader.
    del config['auto_map']
    put(path, (json.dumps(config, indent=2) + '\n').encode(), pins['overlaySha256'])


def ling(root, pins):
    for name, digest in pins['originalSha256'].items():
        checked(root / name, digest)
    layout = ''.join(f'{p.name}:{p.stat().st_size}\n' for p in sorted(root.iterdir()))
    verify(layout.encode(), pins['layoutSha256'], 'Ling snapshot layout')
    processor = root / 'processing_bailingmm2.py'
    put(processor, (ASSETS / 'ling_processor.py').read_bytes(), pins['processorSha256'])
    os.link(processor, root / 'image_processing_bailingmm2.py')


def inkling(root):
    # Each digest covers sorted name:size:sha256 lines from the pinned inventory.
    # Hash complete metadata files, but just the length-prefixed safetensors headers
    # for weights: these bind the tensor names, dtypes, shapes and byte ranges.
    inventory = {
        '58344c21b72be8222e5d586672c670857901b607': 'd7caa6ccbec52ff55916b143b8357c41a198ad2b71987f53bde80d9826c3caea',
        'cb2bf130a5263e01d7398723ae9b88e0060f4998': 'c29e94e2106f214cfe1089bb72e380609e493fc28c7bf7132d8a93fb193471eb',
        'e30c9a3e7e17e39722aa1bba29dcab3b79fa9194': 'ab10e5ba272a2a670d4264afb14f88a19d3d34d4e3eb2dec8486f6627e128f7c',
    }
    digest = hashlib.sha256()
    for path in sorted(root.iterdir()):
        data = header(path) if path.suffix == '.safetensors' else path.read_bytes()
        checksum = hashlib.sha256(data).hexdigest()
        digest.update(f'{path.name}:{path.stat().st_size}:{checksum}\n'.encode())
    if digest.hexdigest() != inventory[root.name]:
        raise ValueError('Unexpected Inkling metadata or tensor layout')


def _json(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(',', ':')).encode()


def _fp8_tokenizer(ranks):
    # ByteLevel alphabet; the original HYTokenizer ranks tokens in file order.
    visible = {*range(33, 127), *range(161, 173), *range(174, 256)}
    alphabet = [chr(b) for b in range(256)]
    for i, b in enumerate(b for b in range(256) if b not in visible):
        alphabet[b] = chr(256 + i)
    vocab = {}
    for rank, line in enumerate(ranks.splitlines()):
        raw = base64.b64decode(line.split()[0], validate=True)
        vocab[''.join(alphabet[b] for b in raw)] = rank

    # All valid byte splits, ordered by resultant rank and then the two part ranks.
    # This matches all 264306 published BF16 merges for the same 127957 tokens.
    merges = []
    for word in vocab:
        pairs = []
        for offset in range(1, len(word)):
            left, right = word[:offset], word[offset:]
            if left in vocab and right in vocab:
                pairs.append((left, right))
        pairs.sort(key=lambda pair: (vocab[pair[0]], vocab[pair[1]]))
        merges.extend(pairs)

    special = ['endoftext', 'startoftext', 'bos', 'eos', 'pad']
    special.extend(f'extra_{i}' for i in range(205))
    pattern = (r"(?i:'s|'t|'re|'ve|'m|'ll|'d)|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}|"
               r" ?[^\s\p{L}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+")
    result = _json({
        'version': '1.0', 'truncation': None, 'padding': None,
        'added_tokens': [
            {'id': i, 'content': f'<|{token}|>', 'single_word': False, 'lstrip': False,
             'rstrip': False, 'normalized': False, 'special': True}
            for i, token in enumerate(special, len(vocab))
        ],
        'normalizer': {'type': 'NFC'},
        'pre_tokenizer': {'type': 'Sequence', 'pretokenizers': [
            {'type': 'Split', 'pattern': {'Regex': pattern}, 'behavior': 'Isolated', 'invert': False},
            {'type': 'ByteLevel', 'add_prefix_space': False, 'trim_offsets': True, 'use_regex': False},
        ]},
        'post_processor': {'type': 'ByteLevel', 'add_prefix_space': True, 'trim_offsets': False, 'use_regex': True},
        'decoder': {'type': 'ByteLevel', 'add_prefix_space': True, 'trim_offsets': True, 'use_regex': True},
        'model': {
            'type': 'BPE', 'dropout': None, 'unk_token': None, 'continuing_subword_prefix': None,
            'end_of_word_suffix': None, 'fuse_unk': False, 'byte_fallback': False,
            'ignore_merges': True, 'vocab': vocab, 'merges': merges,
        },
    })
    return result


def hunyuan(root, pins, shards):
    for name, digest in pins['sourceSha256'].items():
        checked(root / name, digest)
    digest = hashlib.sha256()
    for path in shards:
        entry = [path.name, path.stat().st_size, json.loads(header(path)[8:])]
        digest.update(json.dumps(entry, sort_keys=True, separators=(',', ':')).encode())
    if digest.hexdigest() != pins['headerSha256']:
        raise ValueError('Unexpected Hunyuan tensor layout')

    overlay = pins['overlaySha256']
    config = json.loads((root / 'config.json').read_bytes())
    del config['auto_map']
    config['model_type'] = 'hunyuan_v1_moe'
    config['head_dim'] = config['attention_head_dim']
    if 'hy.tiktoken' in pins['sourceSha256']:
        # These router weights are BF16 and have no FP8 scales.
        config['quantization_config']['ignored_layers'].extend(
            f'model.layers.{i}.mlp.gate.wg' for i in range(config['num_hidden_layers'])
        )
        tokenizer = root / 'tokenizer_config.json'
        tok_cfg = json.loads(tokenizer.read_bytes())
        del tok_cfg['auto_map'], tok_cfg['model_type'], tok_cfg['architectures']
        tok_cfg['tokenizer_class'] = 'PreTrainedTokenizerFast'
        put(tokenizer, _json(tok_cfg), overlay[tokenizer.name])
        ranks = root / 'hy.tiktoken'
        put(root / 'tokenizer.json', _fp8_tokenizer(ranks.read_bytes()), overlay['tokenizer.json'])
        ranks.unlink()
    put(root / 'config.json', _json(config), overlay['config.json'])


def prepare(root, kind, pins):
    shards = sorted(root.glob('*.safetensors'))
    index = json.loads((root / INDEX).read_bytes())['weight_map']
    if set(index.values()) != {p.name for p in shards}:
        raise ValueError('Safetensors files do not match the checkpoint index')
    if 'shards' in pins and len(shards) != pins['shards']:
        raise ValueError('Unexpected number of safetensors shards')
    if kind == 'ernie':
        ernie(root, pins, shards)
    elif kind == 'intern':
        intern(root, pins)
    elif kind == 'ling':
        ling(root, pins)
    elif kind == 'inkling':
        inkling(root)
    elif kind == 'hunyuan':
        hunyuan(root, pins, shards)
    else:
        raise ValueError(f'Unsupported setup: {kind}')


if __name__ == '__main__':
    prepare(Path(sys.argv[1]), sys.argv[2], json.loads(sys.argv[3]))
