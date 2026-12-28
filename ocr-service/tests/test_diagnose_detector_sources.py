from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np

from app.detector import DetectedBlock, DetectionResult, HybridTextDetector, LetterboxTransform
from app.schemas import PixelRect
from scripts.diagnose_detector_sources import (
    count_contained_boxes,
    count_low_seed_density,
    diagnose_image,
)


class _StubCTD:
    def __init__(self, blocks: list[DetectedBlock], prob: np.ndarray) -> None:
        self._blocks = blocks
        self._prob = prob

    def detect(self, image_rgb: np.ndarray) -> DetectionResult:
        h, w = image_rgb.shape[:2]
        return DetectionResult(
            mask_probability=self._prob.copy(),
            blocks=list(self._blocks),
            scale=LetterboxTransform(w, h, 1024, min(1024 / w, 1024 / h), 0, 0),
        )


class _StubPaddle:
    def __init__(self, lines: list[tuple[list[list[int]], tuple[str, float]]]) -> None:
        self._lines = lines

    def ocr(self, _image_rgb: np.ndarray, cls: bool = True):
        return [self._lines]


def test_count_contained_boxes_flags_nested_child_only() -> None:
    parent = DetectedBlock(rect=PixelRect(x=10, y=10, width=100, height=100), confidence=0.95)
    child = DetectedBlock(rect=PixelRect(x=20, y=20, width=40, height=40), confidence=0.80)
    separate = DetectedBlock(rect=PixelRect(x=200, y=10, width=50, height=50), confidence=0.90)
    assert count_contained_boxes([parent, child, separate], threshold=0.90) == 1


def test_count_low_seed_density_distinguishes_sparse_border_fp() -> None:
    prob = np.zeros((200, 200), dtype=np.float32)
    # Dense text box: 50% seed coverage
    prob[20:60, 20:40] = 0.85
    # Sparse border FP: only 2 pixels in a 100x20 box (0.1% coverage)
    prob[100:102, 50:51] = 0.85

    dense_block = DetectedBlock(rect=PixelRect(x=20, y=20, width=40, height=40), confidence=0.9)
    sparse_block = DetectedBlock(rect=PixelRect(x=50, y=100, width=100, height=20), confidence=0.4)
    assert count_low_seed_density([dense_block, sparse_block], prob, density_threshold=0.05) == 1


def test_diagnose_image_attributes_ctd_and_paddle_sources(tmp_path: Path) -> None:
    img_path = tmp_path / "sample_page.png"
    img = np.full((300, 300, 3), 255, dtype=np.uint8)
    cv2.imwrite(str(img_path), img)

    prob = np.zeros((300, 300), dtype=np.float32)
    prob[20:70, 20:100] = 0.90

    ctd = _StubCTD(
        blocks=[DetectedBlock(rect=PixelRect(x=20, y=20, width=80, height=50), confidence=0.92)],
        prob=prob,
    )
    paddle = _StubPaddle(
        lines=[
            # Valid multi-char high-confidence box -> kept
            ([[180, 180], [260, 180], [260, 220], [180, 220]], ("SFX", 0.82)),
            # Low-confidence noise box (< 0.50) -> rejected by text verification gate
            ([[180, 40], [240, 40], [240, 70], [180, 70]], ("NOISE", 0.30)),
        ]
    )
    hybrid = HybridTextDetector(ctd_detector=ctd, paddle_engine=paddle)  # type: ignore[arg-type]

    row = diagnose_image(img_path, hybrid)
    assert row.name == "sample_page.png"
    assert row.ctd_raw == 1
    assert row.ctd_plus_seg_final == 1
    assert row.paddle_added == 1
    assert row.total_final == 2
    assert row.conf_lt_035 == 0
