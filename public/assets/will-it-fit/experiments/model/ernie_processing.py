# Copyright (c) 2025 Baidu, Inc. All Rights Reserved.
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#     http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.

"""Offline inference adaptation of Baidu's ERNIE-4.5-VL processor for vLLM 0.36.

Changes: use Transformers 5's SentencePiece backend and only accept bounded,
already-decoded media from the engine. No URL/file readers, font installation,
timestamp rendering, decord, training or model implementation. vLLM normalizes
our raw RGB patches and expands the real prompt using the returned grids.
"""

import math
import re
from typing import TypedDict

import numpy as np
import torch
from PIL import Image
from tokenizers import AddedToken
from transformers import BatchFeature, ImageProcessingMixin, SentencePieceBackend
from transformers.processing_utils import ProcessorMixin


class Ernie4_5_VLTokenizer(SentencePieceBackend):
    vocab_files_names = {'vocab_file': 'tokenizer.model'}
    model_input_names = ['input_ids', 'position_ids', 'attention_mask', 'labels']
    padding_side = 'right'

    def __init__(self, vocab_file, **kwargs):
        # Transformers 5 renames additional_special_tokens before merging the
        # legacy special_tokens_map.json. Preserve its list and exact added IDs.
        extra = kwargs.pop('additional_special_tokens', None)
        if extra:
            kwargs['extra_special_tokens'] = extra
            special = set(map(str, extra))
            decoder = kwargs.get('added_tokens_decoder', {})
            for idx, token in decoder.items():
                if str(token) in special and not token.special:
                    decoder[idx] = AddedToken(str(token), normalized=False, special=True)
        kwargs.setdefault('clean_up_tokenization_spaces', False)
        super().__init__(vocab_file=vocab_file, **kwargs)
        marks = ['<|IMAGE_PLACEHOLDER|>', '<|IMAGE_START|>', '<|IMAGE_END|>',
                 '<|VIDEO_START|>', '<|VIDEO_END|>']
        if self.vocab_size != 100295 or self.convert_tokens_to_ids(marks) != [100295, 101304, 101305, 101306, 101307]:
            raise ValueError('Unexpected ERNIE-4.5-VL token mapping')

    def convert_tokens_to_string(self, tokens):
        special = set(self.all_special_tokens)
        parts, pieces = [], []
        for token in tokens:
            if token in special:
                if pieces:
                    parts.append(self.sp_model.decode(pieces))
                    pieces.clear()
                parts.append(token)
            else:
                pieces.append(token)
        if pieces:
            parts.append(self.sp_model.decode(pieces))
        return ''.join(parts)


_CELL = 28  # 2 x 2 merged patches of 14 x 14 pixels
_IMAGE_MAX = 6177 * _CELL**2
_VIDEO_MAX = 1196 * _CELL**2
_IMAGE = '<|IMAGE_START|><|image@placeholder|><|IMAGE_END|>'
_VIDEO = '<|VIDEO_START|><|video@placeholder|><|VIDEO_END|>'
_MARKERS = re.compile(f'({re.escape(_IMAGE)}|{re.escape(_VIDEO)})')


def _grid(h, w, low, high):
    if max(h, w) > 200 * min(h, w):
        short = _CELL * max(1, round(min(h, w) / _CELL))
        h, w = (200 * short, short) if h > w else (short, 200 * short)
    height = _CELL * max(1, round(h / _CELL))
    width = _CELL * max(1, round(w / _CELL))
    if height * width > high:
        beta = math.sqrt(h * w / high)
        height = _CELL * math.floor(h / beta / _CELL)
        width = _CELL * math.floor(w / beta / _CELL)
    elif height * width < low:
        beta = math.sqrt(low / (h * w))
        height = _CELL * math.ceil(h * beta / _CELL)
        width = _CELL * math.ceil(w * beta / _CELL)
    if not low <= height * width <= high:
        raise ValueError('No valid ERNIE grid for these dimensions')
    return height // 14, width // 14


def _frame(frame):
    if isinstance(frame, Image.Image):
        return frame, frame.height, frame.width
    if isinstance(frame, torch.Tensor):
        if frame.device.type != 'cpu' or frame.dtype != torch.uint8:
            raise TypeError('Expected decoded CPU uint8 frame')
        frame = frame.numpy()
    if not isinstance(frame, np.ndarray) or frame.dtype != np.uint8 or frame.ndim != 3:
        raise TypeError('Expected decoded PIL image or uint8 frame')
    if frame.shape[2] not in (1, 3, 4) and frame.shape[0] in (1, 3, 4):
        frame = frame.transpose(1, 2, 0)
    if frame.shape[2] not in (1, 3, 4):
        raise ValueError('Expected grayscale, RGB or RGBA channels')
    return frame, frame.shape[0], frame.shape[1]


class _PixelOptions(TypedDict, total=False):
    min_pixels: int
    max_pixels: int


class Ernie4_5_VLImageProcessor(ImageProcessingMixin):
    valid_kwargs = _PixelOptions
    model_input_names = ['pixel_values', 'image_grid_thw', 'pixel_values_videos', 'video_grid_thw']

    def layout(self, item, video, options):
        if not video:
            item = (item,)
        if not isinstance(item, (tuple, list, np.ndarray, torch.Tensor)) or not 1 <= len(item) <= 256:
            raise ValueError('Expected 1 to 256 decoded frames')
        frames = []
        for frame in item:
            frame, h, w = _frame(frame)
            if min(h, w) < 1 or max(h, w) > 32768 or h * w > 64_000_000:
                raise ValueError('Frame dimensions out of bounds')
            if frames and (h, w) != size:
                raise ValueError('Video frames must have a common size')
            size = h, w
            frames.append(frame)
        # The publisher repeats the last frame for an incomplete temporal pair.
        if video and len(frames) % 2:
            frames.append(frames[-1])
        low = options.get('min_pixels', self.min_pixels)
        high = options.get('max_pixels', self.max_pixels)
        if type(low) is not int or type(high) is not int or not _CELL**2 <= low <= high <= (_VIDEO_MAX if video else _IMAGE_MAX):
            raise ValueError('Unbounded ERNIE resize options')
        gh, gw = _grid(h, w, low, high)
        return frames, (len(frames), gh, gw), len(frames) * h * w

    def preprocess(self, frames, grid, output):
        # Write directly to the final [T * H * W, 588] uint8 patch buffer.
        t, h, w = grid
        target = (w * 14, h * 14)
        blocks = output.reshape(t, h // 2, w // 2, 2, 2, 3, 14, 14)
        for i, frame in enumerate(frames):
            if isinstance(frame, Image.Image):
                image = frame if frame.mode == 'RGB' else frame.convert('RGB')
            elif frame.shape == (target[1], target[0], 3):
                image = None
            else:
                image = Image.fromarray(frame[:, :, 0] if frame.shape[2] == 1 else frame)
                if image.mode != 'RGB':
                    image = image.convert('RGB')
            if image is not None:
                if image.size != target:
                    image = image.resize(target, resample=self.resample)
                frame = np.asarray(image)
            blocks[i] = frame.reshape(h // 2, 2, 14, w // 2, 2, 14, 3).transpose(0, 3, 1, 4, 6, 2, 5)


class Ernie4_5_VLProcessor(ProcessorMixin):
    def __init__(self, image_processor, tokenizer, chat_template=None,
                 spatial_conv_size=2, temporal_conv_size=2,
                 image_min_pixels=4 * _CELL**2, image_max_pixels=_IMAGE_MAX,
                 video_min_pixels=299 * _CELL**2, video_max_pixels=_VIDEO_MAX, **kwargs):
        super().__init__(image_processor, tokenizer, chat_template=chat_template)
        if (spatial_conv_size, temporal_conv_size) != (2, 2):
            raise ValueError('Unexpected ERNIE-4.5-VL convolution sizes')
        self.spatial_conv_size = self.temporal_conv_size = 2
        for low, high, ceiling in ((image_min_pixels, image_max_pixels, _IMAGE_MAX),
                                   (video_min_pixels, video_max_pixels, _VIDEO_MAX)):
            if type(low) is not int or type(high) is not int or not _CELL**2 <= low <= high <= ceiling:
                raise ValueError('Unexpected ERNIE pixel limits')
        self.image_min_pixels = image_processor.min_pixels = image_min_pixels
        self.image_max_pixels = image_processor.max_pixels = image_max_pixels
        self.video_min_pixels = video_min_pixels
        self.video_max_pixels = video_max_pixels
        self.video_processor = Ernie4_5_VLImageProcessor(min_pixels=video_min_pixels,
                                                         max_pixels=video_max_pixels,
                                                         resample=image_processor.resample)
        self.image_patch_id = tokenizer.convert_tokens_to_ids('<|IMAGE_PLACEHOLDER|>')

    def __call__(self, text, images=None, videos=None, images_kwargs=None, videos_kwargs=None, **kwargs):
        # vLLM supplies a single synthetic prompt, images first, then videos.
        if isinstance(text, list) and len(text) == 1:
            text = text[0]
        if not isinstance(text, str) or len(text) > 131072:
            raise ValueError('Expected a single bounded ERNIE prompt')
        images = [] if images is None else images
        videos = [] if videos is None else videos
        if len(images) > 4 or len(videos) > 2 or text.count(_IMAGE) != len(images) or text.count(_VIDEO) != len(videos):
            raise ValueError('Expected matching placeholders for up to 4 images and 2 videos')

        # Validate the whole batch before converting any pixels or allocating patches.
        plans, segments, frame_types = [], [], []
        source_pixels = patches = length = ni = nv = 0
        for part in _MARKERS.split(text):
            if not part:
                continue
            if part not in (_IMAGE, _VIDEO):
                ids = self.tokenizer.convert_tokens_to_ids(self.tokenizer.tokenize(part))
                segments.append((ids, None, 0))
                length += len(ids)
                continue
            video = part == _VIDEO
            if video:
                proc, item, opts = self.video_processor, videos[nv], videos_kwargs
                nv += 1
                marks = ['<|VIDEO_START|>', '<|VIDEO_END|>']
            else:
                proc, item, opts = self.image_processor, images[ni], images_kwargs
                ni += 1
                marks = ['<|IMAGE_START|>', '<|IMAGE_END|>']
            frames, grid, pixels = proc.layout(item, video, opts or {})
            source_pixels += pixels
            patches += math.prod(grid)
            if source_pixels > 300_000_000 or patches * 196 > 230_000_000:
                raise ValueError('Aggregate ERNIE media pixel limit exceeded')
            plans.append((proc, frames, grid))
            frame_types.extend([int(video)] * grid[0])
            merged = (max(1, grid[0] // 2), grid[1] // 2, grid[2] // 2)
            segments.append((self.tokenizer.convert_tokens_to_ids(marks), merged, 2 if video else 1))
            length += math.prod(merged) + 2

        tokens = np.empty(length, dtype=np.int64)
        types = np.empty_like(tokens)
        positions = np.empty((length, 3), dtype=np.int64)
        offset = pos = 0
        for ids, merged, kind in segments:
            if merged is None:
                end = offset + len(ids)
                tokens[offset:end] = ids
                types[offset:end] = 0
                positions[offset:end] = np.arange(pos, pos + len(ids))[:, None]
                pos += len(ids)
                offset = end
                continue
            first = offset + 1
            end = first + math.prod(merged)
            tokens[offset], tokens[end] = ids
            tokens[first:end] = self.image_patch_id
            types[offset] = types[end] = 1
            types[first:end] = kind
            positions[offset] = pos
            pos += 1
            coords = positions[first:end].reshape(*merged, 3)
            for axis, extent in enumerate(merged):
                shape = [1, 1, 1]
                shape[axis] = extent
                coords[..., axis] = np.arange(pos, pos + extent).reshape(shape)
            pos += max(merged)
            positions[end] = pos
            pos += 1
            offset = end + 1

        data = {'input_ids': torch.from_numpy(tokens[None]),
                'token_type_ids': torch.from_numpy(types[None]),
                'position_ids': torch.from_numpy(positions[None]),
                'images': None, 'grid_thw': None, 'image_type_ids': None}
        if plans:
            values = np.empty((patches, 588), dtype=np.uint8)
            offset = 0
            for proc, frames, grid in plans:
                end = offset + math.prod(grid)
                proc.preprocess(frames, grid, values[offset:end])
                offset = end
            data.update(images=torch.from_numpy(values),
                        grid_thw=torch.tensor([p[2] for p in plans], dtype=torch.long, device='cpu'),
                        image_type_ids=torch.tensor([frame_types], dtype=torch.long, device='cpu'))
        return BatchFeature(data=data)
