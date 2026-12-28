from __future__ import annotations

import numpy as np

from app.detector import (
    DetectedBlock,
    DetectionResult,
    HybridTextDetector,
    LetterboxTransform,
)
from app.schemas import PixelRect
from app.text_verification_gate import (
    TextVerificationGate,
    compute_box_context_stats,
    count_meaningful_chars,
    has_meaningful_text,
    is_valid_uncovered_paddle_detection,
    should_keep_tattoo_block,
)


class _StubVerifyOCR:
    def __init__(self, responses: list[list[tuple[list[list[float]], tuple[str, float]]]]) -> None:
        self._responses = responses
        self.calls = 0

    def ocr(self, _img: np.ndarray, det: bool = True, rec: bool = True, cls: bool = False):
        assert det is True and rec is True and cls is False
        idx = min(self.calls, len(self._responses) - 1)
        self.calls += 1
        return [self._responses[idx]]


def test_meaningful_char_counting_supports_multilingual_and_rejects_punctuation() -> None:
    assert count_meaningful_chars("...::---!?") == 0
    assert has_meaningful_text(":", min_chars=1) is False
    assert count_meaningful_chars("HOLD") == 4
    assert count_meaningful_chars("りません") == 4
    assert count_meaningful_chars("~เงียบ~") >= 4
    assert count_meaningful_chars("A") == 1
    assert has_meaningful_text("*GOSSIP*", min_chars=2) is True


def test_uncovered_paddle_gate_filters_low_conf_punctuation_and_uncorroborated_single_char() -> None:
    image = np.full((120, 120, 3), 250, dtype=np.uint8)
    prob = np.zeros((120, 120), dtype=np.float32)
    rect = PixelRect(x=30, y=30, width=30, height=28)

    # Low-confidence noise
    assert is_valid_uncovered_paddle_detection(image, prob, rect, "SFX", 0.34) is False
    # Punctuation-only high-confidence hallucination (page_12 ':' 0.943)
    assert is_valid_uncovered_paddle_detection(image, prob, rect, ":", 0.943) is False
    # Single-char chin/mouth hallucination with zero CTD seed (extra_audit 'U' 0.958)
    assert is_valid_uncovered_paddle_detection(image, prob, rect, "U", 0.958) is False

    # Multi-character real text passes even without CTD seed
    assert is_valid_uncovered_paddle_detection(image, prob, rect, "hmm", 0.948) is True
    assert is_valid_uncovered_paddle_detection(image, prob, rect, '"leap"', 0.897) is True

    # Single-char text WITH CTD segmentation corroboration passes
    prob[35:50, 35:50] = 0.85
    assert is_valid_uncovered_paddle_detection(image, prob, rect, "A", 0.85) is True

    # High-confidence multi-char OCR overrides dark-bar/silhouette shape heuristics
    dark_art = np.full((120, 120, 3), 240, dtype=np.uint8)
    dark_art[32:56, 0:120] = 20  # continuous dark bar crossing the box
    assert is_valid_uncovered_paddle_detection(dark_art, prob, rect, "hmm", 0.948) is True


def test_tattoo_block_guard_drops_tiny_and_covered_fragments() -> None:
    existing = [
        DetectedBlock(rect=PixelRect(x=50, y=50, width=80, height=40), confidence=0.90),
    ]
    assert should_keep_tattoo_block(PixelRect(x=10, y=10, width=8, height=8), existing) is False
    assert should_keep_tattoo_block(PixelRect(x=10, y=10, width=16, height=10), existing) is False
    # Overlapping >= 50% with existing block
    assert should_keep_tattoo_block(PixelRect(x=55, y=55, width=20, height=20), existing) is False
    # Distinct substantial tattoo block survives
    assert should_keep_tattoo_block(PixelRect(x=160, y=120, width=28, height=24), existing) is True


def test_risk_tiered_gate_verifies_at_risk_seg_recovery_and_skips_safe_blocks() -> None:
    image = np.full((160, 160, 3), 250, dtype=np.uint8)
    prob = np.zeros((160, 160), dtype=np.float32)

    # 1. Safe seg_recovery block (high peak prob and confidence) skips OCR completely
    prob[20:60, 20:50] = 0.95
    safe_block = DetectedBlock(rect=PixelRect(x=20, y=20, width=30, height=40), confidence=0.55)
    never_called = _StubVerifyOCR([[]])
    gate_safe = TextVerificationGate(primary_engine=never_called)
    assert gate_safe.should_keep_block(image, prob, safe_block, from_ctd_yolo=False) is True
    assert never_called.calls == 0

    # 2. At-risk seg_recovery block (low seed_max=0.63) is rescued when OCR reads text
    prob[80:112, 20:40] = 0.63
    rescued_block = DetectedBlock(rect=PixelRect(x=20, y=80, width=20, height=32), confidence=0.27)
    jp_ok = _StubVerifyOCR([[[[[0, 0], [10, 0], [10, 10], [0, 10]], ("りません", 0.968)]]])
    gate_rescue = TextVerificationGate(primary_engine=jp_ok)
    assert gate_rescue.should_keep_block(image, prob, rescued_block, from_ctd_yolo=False) is True
    assert jp_ok.calls == 1

    # 3. At-risk seg_recovery artwork block is rejected when OCR finds no readable text
    jp_empty = _StubVerifyOCR([[]])
    gate_reject = TextVerificationGate(primary_engine=jp_empty)
    assert gate_reject.should_keep_block(image, prob, rescued_block, from_ctd_yolo=False) is False
    assert jp_empty.calls >= 1


def test_risk_tiered_gate_catches_nonwhite_zero_seed_ctd_yolo_and_uses_secondary_fallback() -> None:
    # Dark non-white artwork background (ring_white == 0.0)
    image = np.full((160, 160, 3), 70, dtype=np.uint8)
    prob = np.zeros((160, 160), dtype=np.float32)
    # Very sparse seed (2x2 = 4 px in 80x80 = 0.06% < 4%)
    prob[40:42, 40:42] = 0.40
    ctd_risk_block = DetectedBlock(rect=PixelRect(x=20, y=20, width=80, height=80), confidence=0.62)

    stats = compute_box_context_stats(image, prob, ctd_risk_block.rect)
    assert stats.ring_white == 0.0
    assert stats.seed_ratio < 0.04

    # Both engines return empty -> rejected
    gate_drop = TextVerificationGate(
        primary_engine=_StubVerifyOCR([[]]),
        secondary_engine=_StubVerifyOCR([[]]),
    )
    assert gate_drop.should_keep_block(image, prob, ctd_risk_block, from_ctd_yolo=True) is False

    # Primary returns empty, secondary English engine reads real word -> kept
    gate_fallback = TextVerificationGate(
        primary_engine=_StubVerifyOCR([[]]),
        secondary_engine=_StubVerifyOCR(
            [[[[[0, 0], [40, 0], [40, 20], [0, 20]], ("BANG", 0.91)]]]
        ),
    )
    assert gate_fallback.should_keep_block(image, prob, ctd_risk_block, from_ctd_yolo=True) is True


def test_hybrid_detector_drops_paddle_chin_hallucination_and_gate_rejected_seg_fp() -> None:
    class _StubCTD:
        def detect(self, img: np.ndarray) -> DetectionResult:
            h, w = img.shape[:2]
            prob = np.zeros((h, w), dtype=np.float32)
            # Low-peak seg_recovery FP cluster (smax=0.55 < 0.80)
            prob[20:55, 20:55] = 0.55
            return DetectionResult(
                mask_probability=prob,
                blocks=[],
                scale=LetterboxTransform(w, h, 1024, 1.0, 0, 0),
            )

    class _MixedPaddle:
        def ocr(self, _img: np.ndarray, cls: bool = True):
            return [
                [
                    # Single-char chin hallucination -> rejected
                    [[[100.0, 20.0], [125.0, 20.0], [125.0, 45.0], [100.0, 45.0]], ("U", 0.96)],
                    # Low-confidence noise -> rejected
                    [[[100.0, 70.0], [140.0, 70.0], [140.0, 95.0], [100.0, 95.0]], ("NOISE", 0.32)],
                    # Valid multi-character text -> kept
                    [[[100.0, 120.0], [160.0, 120.0], [160.0, 145.0], [100.0, 145.0]], ("HOLD", 0.94)],
                ]
            ]

    image = np.full((200, 200, 3), 245, dtype=np.uint8)
    # Textured pattern inside seg_recovery cluster so _recover_uncovered_blocks proposes it
    for y in range(22, 53, 3):
        for x in range(22, 53, 3):
            image[y : y + 2, x : x + 2] = 20
    # Dark strokes inside valid Paddle box
    image[125:140, 110:150] = 20

    gate = TextVerificationGate(primary_engine=_StubVerifyOCR([[]]))
    hybrid = HybridTextDetector(
        ctd_detector=_StubCTD(),  # type: ignore[arg-type]
        paddle_engine=_MixedPaddle(),
        verification_gate=gate,
    )
    res = hybrid.detect(image)

    assert len(res.blocks) == 1
    assert res.blocks[0].rect.y >= 110
    assert res.blocks[0].confidence == 0.94
