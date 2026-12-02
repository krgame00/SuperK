from __future__ import annotations

import numpy as np

from app.detector import DetectedBlock, DetectionResult, HybridTextDetector, LetterboxTransform
from app.detector_postprocess import _has_glyph_support
from app.schemas import PixelRect


def test_multi_speck_sparse_border_box_stays_inspectable_without_text_support() -> None:
    """Two tiny stray specks in a large border box must stay in blocks with text_supported=False."""
    prob = np.zeros((200, 200), dtype=np.float32)
    # Two 2x3 = 6 px specks (12 px total) inside a 100x80 = 8000 px box (0.15% density < 1.5%)
    prob[30:33, 30:32] = 0.85
    prob[60:63, 90:92] = 0.85

    border_fp = DetectedBlock(rect=PixelRect(x=20, y=20, width=100, height=80), confidence=0.80)
    assert _has_glyph_support(prob, border_fp) is False

    class _StubCTD:
        def detect(self, image_rgb: np.ndarray) -> DetectionResult:
            h, w = image_rgb.shape[:2]
            return DetectionResult(
                mask_probability=prob.copy(),
                blocks=[border_fp],
                scale=LetterboxTransform(w, h, 1024, min(1024 / w, 1024 / h), 0, 0),
            )

    hybrid = HybridTextDetector(ctd_detector=_StubCTD(), paddle_engine=None)  # type: ignore[arg-type]
    rgb = np.full((200, 200, 3), 245, dtype=np.uint8)
    result = hybrid.detect(rgb)

    # Weak candidate remains inspectable in blocks, but cannot authorize pixel removal.
    assert len(result.blocks) == 1
    assert len(result.evidence_regions) == 1
    assert result.evidence_regions[0].text_supported is False


def test_normal_multi_glyph_dialogue_retains_text_support() -> None:
    prob = np.zeros((200, 200), dtype=np.float32)
    # 3 glyphs of 12x16 = 192 px each (576 px total) in 80x80 = 6400 px box (9.0% density)
    prob[24:40, 24:36] = 0.88
    prob[24:40, 44:56] = 0.88
    prob[50:66, 34:46] = 0.88

    dialogue = DetectedBlock(rect=PixelRect(x=20, y=20, width=80, height=80), confidence=0.90)
    assert _has_glyph_support(prob, dialogue) is True
