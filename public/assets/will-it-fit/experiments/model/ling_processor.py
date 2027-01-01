"""Decoded-media-only Ling processor for vLLM's native BailingMoeV3VL model.

The host verifies the pinned preprocessor_config, tokenizer and chat template.
No publisher Python, URI/file decoding, generic Transformers media fetch or
remote auto-dispatch is used by this module.
"""

import math
import os
import re
from typing import TypedDict

import numpy as np
import torch
from PIL import Image
from torchvision.transforms import InterpolationMode, functional as vision
from transformers import PreTrainedTokenizerFast
from transformers.feature_extraction_utils import BatchFeature
from transformers.image_processing_utils import BaseImageProcessor
from transformers.models.qwen2_vl.image_processing_qwen2_vl import smart_resize
from transformers.processing_utils import ProcessorMixin


class VisionKwargs(TypedDict, total=False):
    size: dict[str, int]
    min_pixels: int
    max_pixels: int
    do_resize: bool


class BailingMM2ImageProcessor(BaseImageProcessor):
    valid_kwargs = VisionKwargs
    model_input_names = ['pixel_values', 'image_grid_thw', 'pixel_values_videos', 'video_grid_thw']
    do_resize = do_rescale = do_normalize = do_convert_rgb = True
    use_interleaved_frame_timestamp = True
    patch_size, temporal_patch_size, merge_size = 16, 2, 2
    min_pixels, max_pixels = 4096, 4194304
    size = {'shortest_edge': min_pixels, 'longest_edge': max_pixels}
    image_mean = (0.48145466, 0.4578275, 0.40821073)
    image_std = (0.26862954, 0.26130258, 0.27577711)
    rescale_factor = 1 / 255

    @staticmethod
    def fetch_images(images):
        # Don't inherit ImageProcessingMixin's URL/path behavior.
        if isinstance(images, Image.Image):
            images = [images]
        if not isinstance(images, (tuple, list)) or not 1 <= len(images) <= 4:
            raise ValueError('Expected one to four decoded images')
        for image in images:
            if not isinstance(image, Image.Image) or getattr(image, 'fp', None) is not None:
                raise TypeError('Expected decoded, in-memory PIL images')
        return images

    @classmethod
    def _dimensions(cls, h, w, limits, resize):
        if min(h, w) < 1 or h * w > 16777216:
            raise ValueError('Image or video frame exceeds the input pixel budget')
        if resize:
            # Same rounding, aspect-ratio guard and 32-pixel lattice as vLLM's
            # token budget and the four pinned image_processing_bailingmm2 files.
            h, w = smart_resize(h, w, factor=cls.patch_size * cls.merge_size, **limits)
        if min(h, w) < 32 or h % 32 or w % 32 or h * w > cls.max_pixels:
            raise ValueError('Invalid Ling patch geometry or output pixel count')
        return h, w

    @classmethod
    def _patches(cls, frames):
        # [T,C,H,W] -> temporal pairs, merged spatial cells, patches, channels,
        # temporal position, intra-patch pixels. Each patch has 1536 features.
        p, dt, m = cls.patch_size, cls.temporal_patch_size, cls.merge_size
        t, c, h, w = frames.shape
        grid = t // dt, h // p, w // p
        cells = frames.reshape(grid[0], dt, c, grid[1] // m, m, p, grid[2] // m, m, p)
        return cells.permute(0, 3, 6, 4, 7, 2, 1, 5, 8).reshape(math.prod(grid), c * dt * p * p), grid

    def _image(self, image, limits, resize):
        h, w = self._dimensions(image.height, image.width, limits, resize)
        if image.mode != 'RGB':
            image = image.convert('RGB')
        if image.size != (w, h):
            image = image.resize((w, h), Image.Resampling.BICUBIC)
        array = self.rescale(np.asarray(image), scale=self.rescale_factor, input_data_format='channels_last')
        array = self.normalize(array, mean=self.image_mean, std=self.image_std, input_data_format='channels_last')
        rgb = torch.from_numpy(array).permute(2, 0, 1)
        return self._patches(rgb.expand(self.temporal_patch_size, -1, -1, -1))

    def _video(self, frames, times, limits, resize):
        if (not isinstance(frames, torch.Tensor) or frames.device.type != 'cpu'
                or frames.dtype != torch.uint8 or frames.ndim != 4 or not 1 <= len(frames) <= 14):
            raise ValueError('Expected at most 14 decoded uint8 CPU video frames')
        if frames.shape[-1] == 3:
            frames = frames.permute(0, 3, 1, 2)
        if frames.shape[1] != 3:
            raise ValueError('Expected RGB video')
        if times is None:
            times = [i / 2 for i in range(len(frames))]
        if len(times) != len(frames) or not all(math.isfinite(t) for t in times):
            raise ValueError('Expected one finite timestamp per frame')
        h, w = self._dimensions(*frames.shape[-2:], limits, resize)
        if frames.numel() > 3 * 14 * self.max_pixels:
            raise ValueError('Video exceeds the decoded pixel budget')
        if len(frames) % self.temporal_patch_size:
            frames = torch.cat((frames, frames[-1:]))
            times = [*times, times[-1]]
        aligned = [(times[i] + times[i + 1]) / 2 for i in range(0, len(times), 2)]
        if frames.shape[-2:] != (h, w):
            frames = vision.resize(frames, [h, w], interpolation=InterpolationMode.BICUBIC)
        scaled = (frames * self.rescale_factor).to(torch.float32)
        normalized = vision.normalize(scaled, mean=self.image_mean, std=self.image_std, inplace=True)
        pixels, grid = self._patches(normalized)
        return pixels, grid, aligned

    def preprocess(self, images=None, videos=None, videos_timestamps_seconds=None, *,
                   return_tensors='pt', size=None, min_pixels=None, max_pixels=None, do_resize=True):
        if return_tensors != 'pt':
            raise ValueError('Ling vLLM processing requires PyTorch tensors')
        size = self.size if size is None else size
        low = min_pixels if min_pixels is not None else size.get('shortest_edge', self.min_pixels)
        high = max_pixels if max_pixels is not None else size.get('longest_edge', self.max_pixels)
        if not (type(low) is int and type(high) is int and self.min_pixels <= low <= high <= self.max_pixels):
            raise ValueError('Pixel limits must stay within the pinned preprocessor bounds')
        limits = {'min_pixels': low, 'max_pixels': high}
        result = BatchFeature()
        if images is not None:
            items = [self._image(image, limits, do_resize) for image in self.fetch_images(images)]
            values, grids = zip(*items)
            result['pixel_values'] = values[0] if len(values) == 1 else torch.cat(values)
            result['image_grid_thw'] = torch.tensor(grids, dtype=torch.long)
        if videos is not None:
            if not isinstance(videos, (list, tuple)) or len(videos) != 1:
                raise ValueError('Expected one decoded video')
            times = None
            if videos_timestamps_seconds is not None:
                times, = videos_timestamps_seconds
            values, grid, aligned = self._video(videos[0], times, limits, do_resize)
            result['pixel_values_videos'] = values
            result['video_grid_thw'] = torch.tensor([grid], dtype=torch.long)
            result['video_timestamps_seconds'] = [aligned]
        return result


class BailingMM2Processor(ProcessorMixin):
    image_token, video_token = '<|image_pad|>', '<|video_pad|>'
    vision_start_token, vision_end_token = '<|vision_start|>', '<|vision_end|>'
    video_start_token, video_end_token = '<|video_start|>', '<|video_end|>'

    def __init__(self, image_processor, tokenizer):
        super().__init__(image_processor, tokenizer, chat_template=tokenizer.chat_template)
        self.image_token_id = tokenizer.convert_tokens_to_ids(self.image_token)
        self.video_token_id = tokenizer.convert_tokens_to_ids(self.video_token)

    @classmethod
    def from_pretrained(cls, pretrained_model_name_or_path, *, tokenizer=None, **kwargs):
        # vLLM first probes the processor class without a tokenizer, then passes
        # its cached tokenizer. Neither path consults the publisher's AutoConfig.
        root = os.environ['HA_LING_SNAPSHOT']
        if str(pretrained_model_name_or_path) not in (root, os.environ['HA_LING_MODEL']):
            raise ValueError('Unexpected Ling processor path')
        if tokenizer is None:
            tokenizer = PreTrainedTokenizerFast.from_pretrained(root, local_files_only=True)
        return cls(BailingMM2ImageProcessor(), tokenizer)

    def apply_chat_template(self, conversation, **kwargs):
        # Render only. vLLM handles decoded media separately, never via a
        # ProcessorMixin chat-template fetch of paths embedded in messages.
        kwargs.setdefault('tokenize', False)
        if not kwargs.get('continue_final_message'):
            kwargs.setdefault('add_generation_prompt', True)
        return self.tokenizer.apply_chat_template(conversation, **kwargs)

    def _expand_video_tokens(self, text, video_inputs):
        # The native model saves the original grid before calling this method
        # on a shallow dict copy. Direct callers get a grid per timestamp.
        grids = video_inputs['video_grid_thw']
        (t, h, w), = grids.tolist()
        times, = video_inputs.pop('video_timestamps_seconds')
        if len(times) != t or sum(s.count(self.video_token) for s in text) != 1:
            raise ValueError('Video grid, timestamps and placeholder do not match')
        pads = self.video_token * (h * w // self.image_processor.merge_size ** 2)
        frame = self.vision_start_token + pads + self.vision_end_token
        body = ''.join(f'<{ts:.1f} seconds>{frame}' for ts in times)
        video_inputs['video_grid_thw'] = grids.new_tensor([[1, h, w]]).expand(t, -1)
        # Preserve outer video wrappers but replace a vision-wrapped bare pad.
        wrapped = self.vision_start_token + self.video_token + self.vision_end_token
        return [s.replace(wrapped if wrapped in s else self.video_token, body, 1) for s in text]

    def _expand_image_tokens(self, text, grids):
        if sum(s.count(self.image_token) for s in text) != len(grids):
            raise ValueError('Images and placeholders do not match')
        lengths = iter(math.prod(grid) // self.image_processor.merge_size ** 2 for grid in grids.tolist())
        wrapped = self.vision_start_token + self.image_token + self.vision_end_token
        pattern = re.compile(re.escape(wrapped) + '|' + re.escape(self.image_token))

        def expand(match):
            return self.vision_start_token + self.image_token * next(lengths) + self.vision_end_token + '\n'

        return [pattern.sub(expand, sample) for sample in text]

    def __call__(self, text=None, images=None, videos=None, videos_timestamps_seconds=None,
                 return_tensors='pt', images_kwargs=None, videos_kwargs=None, **kwargs):
        prompts = [text] if isinstance(text, str) else text
        if not isinstance(prompts, (list, tuple)) or not all(isinstance(s, str) for s in prompts):
            raise TypeError('Expected a string or batch of strings')
        data = BatchFeature()
        if images is not None:
            data.update(self.image_processor(images=images, return_tensors=return_tensors, **(images_kwargs or {})))
            prompts = self._expand_image_tokens(prompts, data['image_grid_thw'])
        if videos is not None:
            data.update(self.image_processor(images=None, videos=videos, return_tensors=return_tensors,
                                             videos_timestamps_seconds=videos_timestamps_seconds,
                                             **(videos_kwargs or {})))
            prompts = self._expand_video_tokens(prompts, data)
        data.update(self.tokenizer(prompts, return_tensors=return_tensors, **kwargs))
        return data
