from __future__ import annotations

import importlib
import importlib.util
import logging
import os
from pathlib import Path
from typing import Self

import numpy as np

from app.cleaners.aot import _context_bounds, _round_up
from app.cleaners.stroke_hints import extend_mask_with_stroke_hints
from app.detector import RgbImage
from app.mask_refiner import BinaryMask, MaskRegion
from app.model_store import ModelStore
from app.ort_utils import (
    get_inference_lock,
    is_gpu_device_error,
    is_gpu_suspended,
    mark_gpu_device_suspended,
)

LOGGER = logging.getLogger(__name__)


class CleanerUnavailable(RuntimeError):
    """Raised when an optional cleaner cannot run."""


def _resolve_torch_device(torch_module: object) -> str:
    """Return 'cuda' when PyTorch CUDA is available and not forced to CPU."""
    if os.environ.get("SUPERK_FORCE_CPU") == "1" or is_gpu_suspended():
        return "cpu"
    cuda = getattr(torch_module, "cuda", None)
    is_available = getattr(cuda, "is_available", None)
    if callable(is_available):
        try:
            if is_available():
                return "cuda"
        except Exception as exc:
            LOGGER.debug("torch.cuda.is_available() check failed: %s", exc)
    return "cpu"


def _clear_cuda_cache(torch_module: object) -> None:
    cuda = getattr(torch_module, "cuda", None)
    empty_cache = getattr(cuda, "empty_cache", None)
    if callable(empty_cache):
        try:
            empty_cache()
        except Exception:
            pass


def _jit_load(torch_module: object, model_path: str, *, map_location: str) -> object:
    """Load a TorchScript archive across PyTorch <2.16 (`torch.jit.load`) and >=2.16 (`_serialization.load`)."""
    jit = getattr(torch_module, "jit", None)
    loader = getattr(jit, "load", None)
    if not callable(loader):
        try:
            serialization = importlib.import_module("torch.jit._serialization")
            loader = getattr(serialization, "load", None)
        except Exception:
            loader = None
    if not callable(loader):
        raise CleanerUnavailable(
            "PyTorch TorchScript loader is unavailable in this torch build.",
        )
    return loader(model_path, map_location=map_location)


class AnimeLamaCleaner:
    def __init__(
        self,
        model: object,
        torch_module: object,
        *,
        device: str = "cpu",
        model_path: Path | None = None,
    ) -> None:
        self.model = model
        self.torch = torch_module
        self.device = device
        self._model_path = model_path

    @classmethod
    def from_model_store(cls, model_store: ModelStore) -> Self:
        return cls.from_model_path(model_store.ensure("anime-lama"))

    @classmethod
    def from_model_path(
        cls,
        model_path: str | Path,
        *,
        device: str | None = None,
    ) -> Self:
        if importlib.util.find_spec("torch") is None:
            raise CleanerUnavailable(
                "anime-lama requires requirements-lama.lock",
            )
        path = Path(model_path)
        torch = importlib.import_module("torch")
        target_device = device or _resolve_torch_device(torch)
        try:
            model = _jit_load(torch, str(path), map_location=target_device)
        except Exception as exc:
            if target_device == "cpu" or isinstance(exc, CleanerUnavailable):
                raise
            LOGGER.warning(
                "Failed to load AnimeLaMa on %s (%s). Falling back to CPU.",
                target_device,
                exc,
            )
            if is_gpu_device_error(exc):
                mark_gpu_device_suspended(exc)
            target_device = "cpu"
            model = _jit_load(torch, str(path), map_location="cpu")
        model.eval()
        return cls(model, torch, device=target_device, model_path=path)

    def unload(self) -> None:
        """Release TorchScript model references and free CUDA cache when active."""
        was_cuda = self.device == "cuda"
        self.model = None
        if was_cuda:
            _clear_cuda_cache(self.torch)

    def _fallback_to_cpu(self, err: Exception) -> None:
        if is_gpu_device_error(err):
            mark_gpu_device_suspended(err)
        LOGGER.warning(
            "AnimeLaMa execution failed on %s (%s). Retrying once on CPU.",
            self.device,
            err,
        )
        moved = False
        to_fn = getattr(self.model, "to", None)
        if callable(to_fn):
            try:
                self.model = to_fn("cpu")
                moved = True
            except Exception:
                moved = False
        if not moved and self._model_path is not None and self._model_path.is_file():
            self.model = _jit_load(self.torch, str(self._model_path), map_location="cpu")
            self.model.eval()
        self.device = "cpu"
        _clear_cuda_cache(self.torch)

    def _infer(
        self,
        image_padded: np.ndarray,
        mask_padded: np.ndarray,
    ) -> np.ndarray:
        if self.model is None:
            raise CleanerUnavailable("AnimeLaMa model has been unloaded.")

        def _run_on_device(dev: str) -> object:
            image_tensor = self.torch.from_numpy(
                image_padded.transpose(2, 0, 1)[None, ...],
            )
            mask_tensor = self.torch.from_numpy(mask_padded[None, None, ...])
            if dev != "cpu":
                if hasattr(image_tensor, "to"):
                    image_tensor = image_tensor.to(dev)
                if hasattr(mask_tensor, "to"):
                    mask_tensor = mask_tensor.to(dev)
            with get_inference_lock():
                with self.torch.inference_mode():
                    return self.model(image_tensor, mask_tensor)

        if self.device != "cpu" and is_gpu_suspended():
            self._fallback_to_cpu(RuntimeError("GPU device already suspended"))

        try:
            output = _run_on_device(self.device)
        except Exception as err:
            if self.device == "cpu":
                raise
            self._fallback_to_cpu(err)
            output = _run_on_device("cpu")

        return (
            output.detach()
            .cpu()
            .numpy()
            .squeeze(0)
            .transpose(1, 2, 0)
        )

    def clean(
        self,
        image_rgb: RgbImage,
        mask: BinaryMask,
        region: MaskRegion,
    ) -> RgbImage:
        context = min(128, max(48, round(max(region.rect.width, region.rect.height) * 0.5)))
        x0, y0, x1, y1 = _context_bounds(
            region,
            image_rgb.shape[1],
            image_rgb.shape[0],
            context=context,
        )
        crop = image_rgb[y0:y1, x0:x1]
        crop_mask = mask[y0:y1, x0:x1]
        if not np.any(crop_mask):
            return image_rgb.copy()

        hint_mask = extend_mask_with_stroke_hints(
            crop,
            crop_mask,
            dilation_px=max(2, int(getattr(region, "stroke_radius", 3) or 3)),
        )

        height, width = crop_mask.shape
        padded_height = _round_up(height, 8)
        padded_width = _round_up(width, 8)
        image_padded = np.zeros((padded_height, padded_width, 3), np.float32)
        image_padded[:height, :width] = crop.astype(np.float32) / 255.0
        mask_padded = np.zeros((padded_height, padded_width), np.float32)
        mask_padded[:height, :width] = hint_mask > 0

        repaired = self._infer(image_padded, mask_padded)
        repaired = (repaired.clip(0, 1) * 255).astype(np.uint8)[:height, :width]

        result = image_rgb.copy()
        support = crop_mask > 0
        destination = result[y0:y1, x0:x1]
        destination[support] = repaired[support]
        return result

    def clean_full_image(
        self,
        image_rgb: RgbImage,
        mask: BinaryMask,
        max_dim: int = 1536,
    ) -> RgbImage:
        import cv2

        if not np.any(mask):
            return image_rgb.copy()

        h, w = mask.shape
        scale = 1.0
        if max(h, w) > max_dim:
            scale = max_dim / max(h, w)
            tw = int(round(w * scale / 8) * 8)
            th = int(round(h * scale / 8) * 8)
            img_in = cv2.resize(image_rgb, (tw, th), interpolation=cv2.INTER_AREA)
            mask_in = cv2.resize(mask, (tw, th), interpolation=cv2.INTER_NEAREST)
        else:
            tw = _round_up(w, 8)
            th = _round_up(h, 8)
            img_in = np.zeros((th, tw, 3), np.uint8)
            img_in[:h, :w] = image_rgb
            mask_in = np.zeros((th, tw), np.uint8)
            mask_in[:h, :w] = mask

        image_padded = img_in.astype(np.float32) / 255.0
        mask_padded = (mask_in > 0).astype(np.float32)

        repaired = self._infer(image_padded, mask_padded)

        if scale != 1.0:
            repaired_full = cv2.resize(repaired, (w, h), interpolation=cv2.INTER_CUBIC)
        else:
            repaired_full = repaired[:h, :w]

        repaired_u8 = (repaired_full.clip(0, 1) * 255).astype(np.uint8)
        result = image_rgb.copy()
        result[mask > 0] = repaired_u8[mask > 0]
        return result
