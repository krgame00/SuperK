from __future__ import annotations

from pathlib import Path

import numpy as np

from app.detector import DetectedBlock, DetectionResult, HybridTextDetector, LetterboxTransform
from app.schemas import PixelRect
from app.text_artwork_classifier import TextArtworkClassifier, prepare_classifier_input
from app.text_verification_gate import TextVerificationGate


class _StubInputMeta:
    name = "input"


class _StubClassifierSession:
    def __init__(self, score: float | Exception) -> None:
        self._score = score
        self.calls = 0

    def get_inputs(self) -> list[_StubInputMeta]:
        return [_StubInputMeta()]

    def run(
        self,
        _outputs: None,
        input_feed: dict[str, np.ndarray],
    ) -> list[np.ndarray]:
        self.calls += 1
        tensor = input_feed["input"]
        assert tensor.shape == (1, 4, 96, 96)
        assert tensor.dtype == np.float32
        if isinstance(self._score, Exception):
            raise self._score
        return [np.array([[self._score]], dtype=np.float32)]


class _StubOCR:
    def __init__(self, lines: list[tuple[list[list[float]], tuple[str, float]]]) -> None:
        self._lines = lines
        self.calls = 0

    def ocr(self, _img: np.ndarray, det: bool = True, rec: bool = True, cls: bool = False):
        assert det is True and rec is True and cls is False
        self.calls += 1
        return [self._lines]


def test_prepare_classifier_input_produces_letterboxed_4ch_tensor() -> None:
    image = np.full((300, 300, 3), 220, dtype=np.uint8)
    image[80:200, 100:160] = (30, 40, 50)
    rect = PixelRect(x=100, y=80, width=60, height=120)

    tensor = prepare_classifier_input(image, rect)
    assert tensor is not None
    assert tensor.shape == (1, 4, 96, 96)
    assert tensor.dtype == np.float32
    assert float(tensor.min()) >= 0.0
    assert float(tensor.max()) <= 1.0
    # Center pixel must lie inside the box mask (channel 3 == 1.0)
    assert float(tensor[0, 3, 48, 48]) == 1.0
    # Corner pixel lies in context/letterbox border (channel 3 == 0.0)
    assert float(tensor[0, 3, 0, 0]) == 0.0

    # Empty / out-of-bounds rect returns None
    assert prepare_classifier_input(image, PixelRect(x=400, y=400, width=20, height=20)) is None


def test_classifier_from_model_dir_is_optional_fallback(tmp_path: Path) -> None:
    # Missing model returns None quietly
    assert TextArtworkClassifier.from_model_dir(tmp_path) is None

    # Corrupt model returns None without crashing
    bad_file = tmp_path / "text_vs_artwork.onnx"
    bad_file.write_bytes(b"not-a-valid-onnx-model" * 100)
    assert TextArtworkClassifier.from_model_dir(tmp_path) is None


def test_classifier_predict_proba_clips_and_fails_open() -> None:
    image = np.full((200, 200, 3), 240, dtype=np.uint8)
    rect = PixelRect(x=40, y=40, width=90, height=60)

    ok_sess = _StubClassifierSession(0.82)
    clf = TextArtworkClassifier.from_session(ok_sess)
    assert clf.is_loaded is True
    assert np.isclose(clf.predict_proba(image, rect), 0.82)
    assert ok_sess.calls == 1

    # Unload releases session and fails open with None
    clf.unload()
    assert clf.is_loaded is False
    assert clf.predict_proba(image, rect) is None

    # Runtime inference error fails open with None
    err_clf = TextArtworkClassifier.from_session(_StubClassifierSession(RuntimeError("boom")))
    assert err_clf.predict_proba(image, rect) is None


def test_gate_uses_classifier_fast_path_for_large_no_ocr_seg_recovery_only() -> None:
    image = np.full((240, 240, 3), 245, dtype=np.uint8)
    prob = np.zeros((240, 240), dtype=np.float32)
    prob[40:150, 40:140] = 0.96  # high seed_max so it bypasses is_seg_recovery_at_risk
    large_block = DetectedBlock(rect=PixelRect(x=40, y=40, width=100, height=110), confidence=0.55)

    # 1. p_text >= 0.30 -> kept immediately without calling OCR (including 0.30..0.35 band)
    ocr_unused = _StubOCR([])
    clf_high = TextArtworkClassifier.from_session(_StubClassifierSession(0.32))
    gate_high = TextVerificationGate(primary_engine=ocr_unused, artwork_classifier=clf_high)
    assert gate_high.should_keep_block(image, prob, large_block, from_ctd_yolo=False) is True
    assert ocr_unused.calls == 0

    # 2. p_text < 0.30 AND OCR finds no text -> REJECTED
    ocr_empty = _StubOCR([])
    clf_low = TextArtworkClassifier.from_session(_StubClassifierSession(0.25))
    gate_drop = TextVerificationGate(primary_engine=ocr_empty, artwork_classifier=clf_low)
    assert gate_drop.should_keep_block(image, prob, large_block, from_ctd_yolo=False) is False
    assert ocr_empty.calls >= 1

    # 3. p_text < 0.30 BUT OCR reads real banner text -> KEPT (zero recall drop)
    ocr_hit = _StubOCR([([[[0, 0], [80, 0], [80, 20], [0, 20]], ("CHAPTER", 0.97)])])
    gate_rescue = TextVerificationGate(primary_engine=ocr_hit, artwork_classifier=clf_low)
    assert gate_rescue.should_keep_block(image, prob, large_block, from_ctd_yolo=False) is True
    assert ocr_hit.calls == 1

    # 4. Small seg_recovery block (max_side < 80) never triggers classifier
    prob[170:210, 170:210] = 0.96
    small_block = DetectedBlock(rect=PixelRect(x=170, y=170, width=40, height=40), confidence=0.55)
    clf_spy = _StubClassifierSession(0.01)
    gate_small = TextVerificationGate(
        primary_engine=_StubOCR([]),
        artwork_classifier=TextArtworkClassifier.from_session(clf_spy),
    )
    assert gate_small.should_keep_block(image, prob, small_block, from_ctd_yolo=False) is True
    assert clf_spy.calls == 0

    # 5. CTD YOLO block (from_ctd_yolo=True) never triggers seg_recovery classifier branch
    assert gate_small.should_keep_block(image, prob, large_block, from_ctd_yolo=True) is True
    assert clf_spy.calls == 0


def test_gate_exempts_high_conf_clean_white_ring_seg_recovery_from_classifier() -> None:
    # Clean white background (ring_white == 1.0 >= 0.90)
    white_image = np.full((240, 240, 3), 250, dtype=np.uint8)
    # Non-white artwork background (ring_white == 0.0 < 0.90)
    dark_image = np.full((240, 240, 3), 120, dtype=np.uint8)
    prob = np.zeros((240, 240), dtype=np.float32)
    prob[40:150, 40:140] = 0.98

    # High-confidence (0.70 >= 0.65) + clean white ring (1.0 >= 0.90) -> exempt from ONNX drop
    high_conf_block = DetectedBlock(rect=PixelRect(x=40, y=40, width=100, height=110), confidence=0.70)
    clf_spy = _StubClassifierSession(0.10)
    ocr_empty = _StubOCR([])
    gate = TextVerificationGate(
        primary_engine=ocr_empty,
        artwork_classifier=TextArtworkClassifier.from_session(clf_spy),
    )
    assert gate.should_keep_block(white_image, prob, high_conf_block, from_ctd_yolo=False) is True
    assert clf_spy.calls == 0
    assert ocr_empty.calls == 0

    # High confidence alone on non-white ring is NOT exempt -> classifier runs and rejects
    assert gate.should_keep_block(dark_image, prob, high_conf_block, from_ctd_yolo=False) is False
    assert clf_spy.calls == 1

    # Clean white ring alone with lower confidence (0.55 < 0.65) is NOT exempt -> classifier runs
    mid_conf_block = DetectedBlock(rect=PixelRect(x=40, y=40, width=100, height=110), confidence=0.55)
    assert gate.should_keep_block(white_image, prob, mid_conf_block, from_ctd_yolo=False) is False
    assert clf_spy.calls == 2


def test_hybrid_detector_unload_releases_artwork_classifier() -> None:
    class _EmptyCTD:
        def detect(self, img: np.ndarray) -> DetectionResult:
            h, w = img.shape[:2]
            return DetectionResult(
                mask_probability=np.zeros((h, w), dtype=np.float32),
                blocks=[],
                scale=LetterboxTransform(w, h, 1024, 1.0, 0, 0),
            )

    clf = TextArtworkClassifier.from_session(_StubClassifierSession(0.5))
    gate = TextVerificationGate(primary_engine=_StubOCR([]), artwork_classifier=clf)
    detector = HybridTextDetector(
        ctd_detector=_EmptyCTD(),  # type: ignore[arg-type]
        paddle_engine=None,
        verification_gate=gate,
    )
    assert clf.is_loaded is True
    detector.unload()
    assert clf.is_loaded is False
