"""Optional ONNX binary classifier (Text vs. Artwork) for HybridTextDetector.

Runs the lightweight (~1.87 MB) BN-folded Depthwise-Separable CNN on
`CPUExecutionProvider` (~0.23 ms/box, zero VRAM) to reject large non-text
manga artwork false positives (panel borders, hands, screentone, speedlines)
that slip past CTD segmentation recovery without OCR corroboration.
"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from pathlib import Path
from typing import Protocol, Self, cast

import cv2
import numpy as np
from numpy.typing import NDArray

from app.detector_postprocess import RgbImage
from app.model_store import ChecksumMismatch, ModelStore
from app.ort_utils import create_cpu_inference_session
from app.schemas import PixelRect

LOGGER = logging.getLogger(__name__)

CLASSIFIER_MODEL_FILENAME = "text_vs_artwork.onnx"
CLASSIFIER_INPUT_SIZE = 96
CLASSIFIER_CONTEXT_PAD_RATIO = 0.35
CLASSIFIER_MIN_CONTEXT_PAD_PX = 14
CLASSIFIER_MIN_FILE_BYTES = 1000


class _ClassifierInput(Protocol):
    name: str


class _ClassifierSession(Protocol):
    def get_inputs(self) -> Sequence[_ClassifierInput]: ...

    def run(
        self,
        output_names: None,
        input_feed: dict[str, NDArray[np.float32]],
    ) -> Sequence[np.ndarray]: ...


def prepare_classifier_input(
    image_rgb: RgbImage,
    rect: PixelRect,
    *,
    input_size: int = CLASSIFIER_INPUT_SIZE,
) -> NDArray[np.float32] | None:
    """Extract an aspect-preserving `(1, 4, S, S)` `[R, G, B, box_mask]` float32 tensor."""
    if image_rgb.ndim != 3 or image_rgb.shape[2] != 3:
        return None
    h, w = image_rgb.shape[:2]
    x1 = max(0, rect.x)
    y1 = max(0, rect.y)
    x2 = min(w, rect.x + rect.width)
    y2 = min(h, rect.y + rect.height)
    if x2 <= x1 or y2 <= y1:
        return None

    bw = x2 - x1
    bh = y2 - y1
    pad_x = max(CLASSIFIER_MIN_CONTEXT_PAD_PX, int(round(bw * CLASSIFIER_CONTEXT_PAD_RATIO)))
    pad_y = max(CLASSIFIER_MIN_CONTEXT_PAD_PX, int(round(bh * CLASSIFIER_CONTEXT_PAD_RATIO)))
    cx1 = max(0, x1 - pad_x)
    cy1 = max(0, y1 - pad_y)
    cx2 = min(w, x2 + pad_x)
    cy2 = min(h, y2 + pad_y)

    crop = image_rgb[cy1:cy2, cx1:cx2]
    ch, cw = crop.shape[:2]
    if ch <= 0 or cw <= 0:
        return None

    box_mask = np.zeros((ch, cw), dtype=np.uint8)
    box_mask[(y1 - cy1) : (y2 - cy1), (x1 - cx1) : (x2 - cx1)] = 255

    scale = min(input_size / max(cw, 1), input_size / max(ch, 1))
    rw = max(1, int(round(cw * scale)))
    rh = max(1, int(round(ch * scale)))
    interp = cv2.INTER_AREA if scale < 1.0 else cv2.INTER_CUBIC
    rgb_resized = cv2.resize(crop, (rw, rh), interpolation=interp)
    mask_resized = cv2.resize(box_mask, (rw, rh), interpolation=cv2.INTER_NEAREST)

    canvas_rgb = np.full((input_size, input_size, 3), 127, dtype=np.uint8)
    canvas_mask = np.zeros((input_size, input_size), dtype=np.uint8)
    ox = (input_size - rw) // 2
    oy = (input_size - rh) // 2
    canvas_rgb[oy : oy + rh, ox : ox + rw] = rgb_resized
    canvas_mask[oy : oy + rh, ox : ox + rw] = mask_resized

    tensor = np.empty((1, 4, input_size, input_size), dtype=np.float32)
    tensor[0, :3] = np.transpose(canvas_rgb, (2, 0, 1)).astype(np.float32) / 255.0
    tensor[0, 3] = canvas_mask.astype(np.float32) / 255.0
    return np.ascontiguousarray(tensor, dtype=np.float32)


class TextArtworkClassifier:
    """CPU ONNX Runtime wrapper for the optional Text-vs-Artwork binary classifier."""

    def __init__(
        self,
        session: _ClassifierSession,
        *,
        input_size: int = CLASSIFIER_INPUT_SIZE,
    ) -> None:
        self.session: _ClassifierSession | None = session
        self.input_size = int(input_size)
        self.input_name = session.get_inputs()[0].name

    @classmethod
    def from_session(
        cls,
        session: _ClassifierSession,
        *,
        input_size: int = CLASSIFIER_INPUT_SIZE,
    ) -> Self:
        return cls(session=session, input_size=input_size)

    @classmethod
    def from_model_dir(
        cls,
        model_dir: Path,
        *,
        filename: str = CLASSIFIER_MODEL_FILENAME,
        input_size: int = CLASSIFIER_INPUT_SIZE,
        model_store: ModelStore | None = None,
    ) -> Self | None:
        """Load `text_vs_artwork.onnx` on CPUExecutionProvider, or return None if absent."""
        model_path = Path(model_dir) / filename
        if not model_path.is_file() or model_path.stat().st_size <= CLASSIFIER_MIN_FILE_BYTES:
            LOGGER.debug("Optional text-vs-artwork classifier not present at %s", model_path)
            return None
        if model_store is not None and filename == CLASSIFIER_MODEL_FILENAME:
            try:
                model_store.verify_local("text-vs-artwork-onnx")
            except ChecksumMismatch as err:
                LOGGER.warning(
                    "Rejecting text-vs-artwork classifier due to checksum mismatch (%s).",
                    err,
                )
                return None
        try:
            session = create_cpu_inference_session(model_path)
            return cls(session=cast("_ClassifierSession", session), input_size=input_size)
        except Exception as err:
            LOGGER.warning(
                "Failed to load optional text-vs-artwork classifier (%s); continuing without it.",
                err,
            )
            return None

    @property
    def is_loaded(self) -> bool:
        return self.session is not None

    def unload(self) -> None:
        """Release the ONNX Runtime session."""
        self.session = None

    def predict_proba(self, image_rgb: RgbImage, rect: PixelRect) -> float | None:
        """Return probability `p_text` in `[0, 1]`, or `None` if unavailable/failed."""
        if self.session is None:
            return None
        tensor = prepare_classifier_input(image_rgb, rect, input_size=self.input_size)
        if tensor is None:
            return None
        try:
            outputs = self.session.run(None, {self.input_name: tensor})
            if not outputs:
                return None
            score = float(np.asarray(outputs[0], dtype=np.float32).reshape(-1)[0])
            if not np.isfinite(score):
                return None
            return float(np.clip(score, 0.0, 1.0))
        except Exception:
            LOGGER.debug("Text-vs-artwork classifier inference failed", exc_info=True)
            return None
