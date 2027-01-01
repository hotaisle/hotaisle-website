"""One sequence, BF16 projections. Keep routed experts and Engram file-backed."""

import argparse
import json
import sys
from collections import defaultdict
from pathlib import Path

import torch
from safetensors import safe_open
from tokenizers import Tokenizer
from torch import nn
from torch.nn import functional as F

ROOT = Path('/weights')
GPUS = 8


def layer_device(layer, count):
    return torch.device('cuda', layer * GPUS // count)


def destination(name, count):
    if '.expert_mlp.' in name or name.endswith('.engram.table'):
        return torch.device('cpu')
    if name.startswith('layers.'):
        return layer_device(int(name.split('.')[1]), count)
    return torch.device('cuda', GPUS - 1 if name.startswith('final.') or name == 'output_proj' else 0)


def place_inputs(layer, inputs):
    device = layer.mlp.router.device
    return tuple(t.to(device) for t in inputs)


class RoutedExperts(nn.Module):
    """Gather only the 16 experts selected for this token, in router order."""

    def __init__(self, weights):
        super().__init__()
        self.weights = weights

    def forward(self, latent, ids, **kwargs):
        indices = ids[0].cpu()

        def project(x, matrix):
            selected = matrix.index_select(0, indices).to(latent.device)
            return torch.bmm(x, selected)

        rows = latent.expand(len(indices), 1, -1)
        gate = project(rows, self.weights.w_gate)
        up = project(rows, self.weights.w_up)
        out = project(F.silu(gate) * up, self.weights.w_down)
        return out.transpose(0, 1)


def load():
    # Import the pinned publisher package only inside the offline container.
    sys.path.insert(0, str(ROOT.parent))
    from weights.configuration_river1 import River1Config
    from weights.modeling_river1 import River1ForCausalLM

    config = River1Config.from_json_file(ROOT / 'config.json')
    with torch.device('meta'):
        model = River1ForCausalLM(config)
    model.set_eval_numerics(False)
    model.attach_engram_asset(ROOT / config.engram_file)
    index = json.loads((ROOT / 'model.safetensors.index.json').read_text())['weight_map']
    parameters = dict(model.named_parameters())
    if parameters.keys() != index.keys():
        raise ValueError('Checkpoint parameters do not match the pinned model')
    shards = defaultdict(list)
    for name, filename in index.items():
        shards[filename].append(name)
    for filename, names in sorted(shards.items()):
        with safe_open(ROOT / filename, framework='pt', device='cpu', backend='mmap') as shard:
            for name in names:
                tensor = shard.get_tensor(name)
                if tensor.shape != parameters[name].shape or tensor.dtype != parameters[name].dtype:
                    raise ValueError(f'Unexpected shape or dtype: {name}')
                parent, _, attr = name.rpartition('.')
                device = destination(name, len(model.layers))
                param = nn.Parameter(tensor.to(device), requires_grad=False)
                setattr(model.get_submodule(parent), attr, param)
    for layer in model.layers:
        layer.register_forward_pre_hook(place_inputs)
        layer.mlp.expert_mlp = RoutedExperts(layer.mlp.expert_mlp)
    return model.eval()


@torch.inference_mode()
def complete(prompt, tokens):
    if not torch.version.hip or torch.cuda.device_count() != GPUS:
        raise SystemExit('Expose exactly eight ROCm GPUs')
    tokenizer = Tokenizer.from_file(str(ROOT / 'tokenizer.json'))
    ids = tokenizer.encode(prompt, add_special_tokens=False).ids
    if len(ids) > 128 or not 1 <= tokens <= 128:
        raise SystemExit('Use at most 128 prompt tokens and 1–128 new tokens')
    model = load()
    cache = None
    output = []
    # One input token per step bounds paging even during prefill. River1Cache
    # preserves the attention, convolution and Engram state across calls.
    pending = iter(ids)
    token = model.config.bos_token_id
    while len(output) < tokens:
        step = model(torch.tensor([[token]]), past_key_values=cache, use_cache=True, return_dict=True)
        cache = step.past_key_values
        token = next(pending, None)
        if token is not None:
            continue
        logits = step.logits[0, -1]
        if not torch.isfinite(logits).all():
            raise RuntimeError('Non-finite output logits')
        token = logits.argmax().item()
        if token == model.config.eos_token_id:
            break
        output.append(token)
    print(tokenizer.decode(output))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--prompt', required=True)
    parser.add_argument('--tokens', type=int, default=8)
    args = parser.parse_args()
    complete(args.prompt, args.tokens)
