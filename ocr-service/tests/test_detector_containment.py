from __future__ import annotations

import numpy as np

from app.detector import DetectedBlock, DetectionResult, HybridTextDetector, LetterboxTransform
from app.detector_postprocess import _suppress_contained_blocks
from app.schemas import PixelRect


def test_suppress_contained_blocks_drops_nested_children_and_preserves_order() -> None:
    parent = DetectedBlock(rect=PixelRect(x=10, y=10, width=200, height=120), confidence=0.88)
    child_1 = DetectedBlock(rect=PixelRect(x=20, y=20, width=40, height=30), confidence=0.75)
    child_2 = DetectedBlock(rect=PixelRect(x=100, y=50, width=60, height=40), confidence=0.95)
    separate = DetectedBlock(rect=PixelRect(x=260, y=10, width=80, height=60), confidence=0.82)

    kept = _suppress_contained_blocks([child_1, parent, child_2, separate], containment_threshold=0.90)
    assert kept == [parent, separate]


def test_suppress_contained_blocks_keeps_partially_overlapping_siblings() -> None:
    left = DetectedBlock(rect=PixelRect(x=0, y=0, width=100, height=100), confidence=0.90)
    # 50% overlap — must NOT be suppressed at 0.90 threshold
    right = DetectedBlock(rect=PixelRect(x=50, y=0, width=100, height=100), confidence=0.85)

    kept = _suppress_contained_blocks([left, right], containment_threshold=0.90)
    assert kept == [left, right]


def test_suppress_contained_blocks_dedups_identical_box_keeping_higher_confidence() -> None:
    low = DetectedBlock(rect=PixelRect(x=40, y=40, width=80, height=50), confidence=0.60)
    high = DetectedBlock(rect=PixelRect(x=40, y=40, width=80, height=50), confidence=0.94)

    kept = _suppress_contained_blocks([low, high], containment_threshold=0.90)
    assert kept == [high]


def test_hybrid_detector_suppresses_nested_subboxes_while_keeping_parent() -> None:
    prob = np.zeros((300, 300), dtype=np.float32)
    prob[20:140, 20:220] = 0.90

    parent = DetectedBlock(rect=PixelRect(x=20, y=20, width=200, height=120), confidence=0.92)
    nested_child = DetectedBlock(rect=PixelRect(x=35, y=35, width=40, height=30), confidence=0.75)

    class _StubCTD:
        def detect(self, image_rgb: np.ndarray) -> DetectionResult:
            h, w = image_rgb.shape[:2]
            return DetectionResult(
                mask_probability=prob.copy(),
                blocks=[parent, nested_child],
                scale=LetterboxTransform(w, h, 1024, min(1024 / w, 1024 / h), 0, 0),
            )

    hybrid = HybridTextDetector(ctd_detector=_StubCTD(), paddle_engine=None)  # type: ignore[arg-type]
    rgb = np.full((300, 300, 3), 250, dtype=np.uint8)
    result = hybrid.detect(rgb)

    assert len(result.blocks) == 1
    assert result.blocks[0].rect == parent.rect
