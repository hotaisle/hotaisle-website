# SPDX-License-Identifier: Apache-2.0
# Adapted from the vLLM-Omni MOSS serving adapter and the pinned prompt formats
# (Copyright 2026 OpenMOSS and the HuggingFace Inc. team).
"""Read-only replacement for tts_adapters/moss_tts.py in the isolated sweep."""

import asyncio
import base64
import hashlib
import io
import os
import wave

import numpy as np
import torch
from transformers import Qwen2Tokenizer
from vllm.config import LoadConfig
from vllm.inputs import tokens_input
from vllm.logger import init_logger
from vllm_omni.entrypoints.openai.tts_adapters import register_tts_adapter
from vllm_omni.entrypoints.openai.tts_adapters.base import ARTTSAdapter, PreparedRequest, apply_max_new_tokens
from vllm_omni.model_executor.models.moss_tts.realtime_prompt import build_realtime_prompt

logger = init_logger(__name__)
MODEL = os.environ['HA_MOSS_MODEL']
TTS = 'OpenMOSS-Team/MOSS-TTS'
REALTIME = 'OpenMOSS-Team/MOSS-TTS-Realtime'
DIALOGUE = 'OpenMOSS-Team/MOSS-TTSD-v1.0'
VOICE = 'OpenMOSS-Team/MOSS-VoiceGenerator'
EFFECT = 'OpenMOSS-Team/MOSS-SoundEffect'
N_VQ = {TTS: 32, REALTIME: 16, DIALOGUE: 16, VOICE: 16, EFFECT: 16}[MODEL]
NEEDS_REF = MODEL in (TTS, REALTIME, DIALOGUE)
TEXT_DIR = '/opt/moss_text'
REF_PREFIX = 'data:audio/wav;base64,'
REF_SHA = 'ec8d3c0c6edfd25b9a4fab90771a606d85ef38772b5e04433bacfc5a135a6467'


@torch.inference_mode()
def _encode_reference(uri):
    # Only the sweep's synthetic special.wav. Never enter the generic URI,
    # file, uploaded-voice or arbitrary-format media resolvers.
    if not isinstance(uri, str) or not uri.startswith(REF_PREFIX):
        raise ValueError('Expected the inline sweep reference')
    data = base64.b64decode(uri[len(REF_PREFIX):], validate=True)
    if hashlib.sha256(data).hexdigest() != REF_SHA:
        raise ValueError('Unapproved MOSS reference')
    with wave.open(io.BytesIO(data), 'rb') as wav:
        if (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) != (1, 2, 16000):
            raise ValueError('Expected mono PCM16 at 16 kHz')
        pcm = np.frombuffer(wav.readframes(wav.getnframes()), dtype='<i2')

    from torchaudio.functional import resample
    from vllm_omni.model_executor.models.moss_tts.audio_tokenizer import MossAudioTokenizerModel
    from vllm_omni.model_executor.models.moss_tts.modeling_moss_tts_codec import load_codec

    audio = resample(torch.from_numpy(pcm.astype(np.float32)).div_(32768), 16000, 24000)
    if MODEL != REALTIME:
        # The Delay processor applies bounded RMS gain after resampling. The
        # Realtime reference encoder feeds the unnormalized waveform directly.
        dbfs = 10 * torch.log10(audio.square().mean() + 1e-9)
        gain = max(-3.0, min(3.0, float(-20 - dbfs)))
        audio.mul_(10 ** (gain / 20))

    # The API process only encodes the reference. Do not reserve a third GPU
    # allocation outside the deploy YAML's talker + waveform decoder stages.
    cfg, codec = load_codec('/opt/moss_codec', device=torch.device('cpu'),
                            load_config=LoadConfig(load_format='safetensors'), num_quantizers=N_VQ)
    if not isinstance(codec, MossAudioTokenizerModel) or cfg.sampling_rate != 24000 or codec.number_channels != 1:
        raise ValueError('Expected the pinned mono MOSS-Audio-Tokenizer')
    codec.decoder = None
    encoded = codec.batch_encode([audio], num_quantizers=N_VQ)
    frames = int(encoded.audio_codes_lengths[0])
    codes = encoded.audio_codes[:, 0, :frames].T.contiguous()
    if frames < 1 or codes.shape != (frames, N_VQ) or codes.min() < 0 or codes.max() >= 1024:
        raise ValueError('Invalid MOSS reference code grid')
    logger.info('MOSS reference sha256=%s device=cpu frames=%d codebooks=%d', REF_SHA, frames, N_VQ)
    return codes


def _delay_prompt(tokenizer, request, ref):
    # Generation-only subset of processing_moss_tts.py. The four pinned
    # chat_template.jinja files render a single user turn with this ChatML
    # envelope. No AutoProcessor, publisher model or arbitrary template runs.
    reference = None
    if ref is not None:
        slots = '<|audio_user_slot|>' * (len(ref) + N_VQ - 1)
        reference = f'[S1]:\n<|audio_start|>{slots}<|audio_end|>'
    duration = max(1, int(request.duration_seconds * 12.5)) if MODEL == EFFECT else None
    scene = '- Scene:\nNone\n' if MODEL == DIALOGUE else ''
    content = (
        '<|im_start|>user\n<user_inst>\n'
        f'- Reference(s):\n{reference}\n'
        f'- Instruction:\n{request.instructions}\n'
        f'- Tokens:\n{duration}\n'
        '- Quality:\nNone\n- Sound Event:\nNone\n'
        f'- Ambient Sound:\n{request.ambient_sound}\n'
        f'- Language:\n{request.language}\n'
        f'{scene}- Text:\n{request.input}\n'
        '</user_inst><|im_end|>\n<|im_start|>assistant\n'
    )
    ids = tokenizer.encode(content)
    grid = torch.full((len(ids), N_VQ), 1024, dtype=torch.long)
    if ids.count(151652) != int(ref is not None) or ids.count(151653) != int(ref is not None):
        raise ValueError('Unexpected MOSS audio boundaries')
    if ref is not None:
        start, end = ids.index(151652) + 1, ids.index(151653)
        if end - start != len(ref) + N_VQ - 1 or any(ids[i] != 151654 for i in range(start, end)):
            raise ValueError('MOSS audio slot count does not match the encoded reference')
        # Codebook q is delayed by q frames. All padding, including the
        # boundaries, remains 1024; S2 in the dialogue has no supplied clip.
        for q in range(N_VQ):
            grid[start + q:start + q + len(ref), q] = ref[:, q]
    return {'prompt_token_ids': ids, 'codes': {'ref': grid}}


def _prepare(request):
    tokenizer = Qwen2Tokenizer.from_pretrained(TEXT_DIR, local_files_only=True)
    ref = _encode_reference(request.ref_audio) if NEEDS_REF else None
    if MODEL == REALTIME:
        # This reviewed, hash-pinned processor only constructs the system grid.
        # The image's own builder adds the text prefill and remaining text IDs.
        from transformers.dynamic_module_utils import get_class_from_dynamic_module
        processor_cls = get_class_from_dynamic_module(
            'processing_mossttsrealtime.MossTTSRealtimeProcessor', TEXT_DIR, local_files_only=True)
        params = build_realtime_prompt(tokenizer, processor_cls(tokenizer=tokenizer), request.input, ref)
    else:
        params = _delay_prompt(tokenizer, request, ref)
    if ref is not None:
        params['ref_audio_cache_key'] = REF_SHA
    if request.max_new_tokens is not None:
        params['max_new_frames'] = [request.max_new_tokens]
    return params


@register_tts_adapter
class MossTTSAdapter(ARTTSAdapter):
    name = 'moss_tts'
    stage_keys = frozenset({'moss_tts', 'moss_tts_codec'})
    supports_temperature = False

    def _load_codec_frame_rate(self):
        return 12.5  # 24,000 samples/s / 1,920 samples per frame

    def validate(self, request):
        if request.voice is not None or request.ref_audio_2 is not None or request.ref_text is not None:
            return 'Only the sweep reference is supported'
        if NEEDS_REF != (request.ref_audio is not None):
            return 'Reference presence does not match this MOSS task'
        if MODEL == EFFECT:
            if request.input or not request.ambient_sound or not request.duration_seconds or request.language:
                return 'SoundEffect requires an ambient description and positive duration without speech'
        elif not request.input.strip() or request.ambient_sound is not None or request.duration_seconds is not None:
            return 'Expected spoken input without ambient sound or effect duration'
        if (MODEL == VOICE) != bool(request.instructions):
            return 'Only VoiceGenerator takes a required voice description'
        if MODEL == DIALOGUE and not ('[S1]' in request.input and '[S2]' in request.input):
            return 'The TTSD sweep requires both speaker turns'
        return self._validate_max_new_tokens(request)

    async def build(self, request, sampling_params_list, has_inline_ref_audio):
        if has_inline_ref_audio != NEEDS_REF:
            raise ValueError('MOSS sweep does not accept registered voices')
        params = await asyncio.to_thread(_prepare, request)
        seed = request.seed
        if seed is None and sampling_params_list:
            seed = getattr(sampling_params_list[0], 'seed', None)
        if seed is not None:
            params['seed'] = [int(seed)]
        prompt = tokens_input(prompt_token_ids=params.pop('prompt_token_ids'))
        prompt['additional_information'] = params
        grid = params['codes']['ref'].contiguous().numpy()
        prompt['cache_salt'] = hashlib.sha256(grid).hexdigest()[:32]
        logger.info('Native MOSS prompt model=%s grid=%s reference=%s', MODEL, grid.shape, NEEDS_REF)
        return PreparedRequest(prompt=prompt, tts_params=params, model_type=self.name)

    def apply_sampling_overrides(self, sampling_params_list, request, prompt=None, request_id=None):
        return apply_max_new_tokens(sampling_params_list, request)
