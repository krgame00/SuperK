"""Risk-tiered OCR text-verification gate for HybridTextDetector.

Verifies ambiguous candidate boxes (low-seed CTD YOLO, low-confidence
segmentation-recovered blocks, uncovered PaddleOCR boxes, and tiny tattoo-CC
fragments) using real OCR recognition plus optional ONNX pre-filtering and
a fixed 256x256 BORDER_REPLICATE DBNet canvas so non-text manga artwork is
filtered accurately with low latency and zero recall loss.
"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from pathlib import Path
from typing import Self

import cv2
import numpy as np

from app.detector_postprocess import DetectedBlock, FloatMask, RgbImage
from app.model_store import ModelStore
from app.schemas import PixelRect
from app.text_artwork_classifier import TextArtworkClassifier
from app.text_verification_helpers import (
    AT_RISK_CLASSIFIER_FALLBACK_THRESHOLD,
    AT_RISK_CLASSIFIER_REJECT_THRESHOLD,
    CTD_RISK_LOW_CONF,
    CTD_RISK_LOW_SEED_RATIO,
    CTD_RISK_NONWHITE_RING_MAX,
    CTD_RISK_VERY_LOW_SEED_RATIO,
    PADDLE_HIGH_CONF_OVERRIDE,
    PADDLE_MIN_UNCOVERED_CONF,
    PADDLE_SINGLE_CHAR_MIN_CONF,
    PADDLE_SINGLE_CHAR_MIN_SEED_MAX,
    PADDLE_SINGLE_CHAR_MIN_SEED_RATIO,
    SEG_CLASSIFIER_EXEMPT_CONF,
    SEG_CLASSIFIER_EXEMPT_RING_WHITE,
    SEG_CLASSIFIER_MIN_MAX_SIDE,
    SEG_CLASSIFIER_THRESHOLD,
    SEG_LARGE_LOW_CONF_THRESHOLD,
    SEG_LARGE_MIN_SIDE,
    SEG_LARGE_NONWHITE_RING_MAX,
    SEG_LOW_CONF_THRESHOLD,
    SEG_LOW_SEED_RATIO,
    SEG_SAFE_SEED_MAX,
    TATTOO_MAX_EXISTING_OVERLAP,
    TATTOO_MIN_AREA,
    TATTOO_MIN_SIDE,
    VERIFY_FIXED_CANVAS_SIZE,
    VERIFY_MIN_CONF,
    VERIFY_NORMAL_BORDER_PX,
    VERIFY_PAGE_DET_OVERLAP_MIN,
    VERIFY_ROTATE_MAX_WIDTH,
    VERIFY_SMALL_BORDER_PX,
    VERIFY_SMALL_SIDE_THRESHOLD,
    VERIFY_TALL_ASPECT_RATIO,
    VERIFY_UPSCALE_FACTOR,
    BoxContextStats,
    _crop_polygon_bbox,
    _parse_detrec_lines,
    _parse_rec_only,
    _supports_split_det_rec,
    compute_box_context_stats,
    count_meaningful_chars,
    fit_fixed_verify_canvas,
    has_meaningful_text,
    is_ctd_yolo_at_risk,
    is_seg_recovery_at_risk,
    is_valid_uncovered_paddle_detection,
    should_keep_tattoo_block,
)

LOGGER = logging.getLogger(__name__)

__all__ = [
    "AT_RISK_CLASSIFIER_FALLBACK_THRESHOLD",
    "AT_RISK_CLASSIFIER_REJECT_THRESHOLD",
    "BoxContextStats",
    "CTD_RISK_LOW_CONF",
    "CTD_RISK_LOW_SEED_RATIO",
    "CTD_RISK_NONWHITE_RING_MAX",
    "CTD_RISK_VERY_LOW_SEED_RATIO",
    "PADDLE_HIGH_CONF_OVERRIDE",
    "PADDLE_MIN_UNCOVERED_CONF",
    "PADDLE_SINGLE_CHAR_MIN_CONF",
    "PADDLE_SINGLE_CHAR_MIN_SEED_MAX",
    "PADDLE_SINGLE_CHAR_MIN_SEED_RATIO",
    "SEG_CLASSIFIER_EXEMPT_CONF",
    "SEG_CLASSIFIER_EXEMPT_RING_WHITE",
    "SEG_CLASSIFIER_MIN_MAX_SIDE",
    "SEG_CLASSIFIER_THRESHOLD",
    "SEG_LARGE_LOW_CONF_THRESHOLD",
    "SEG_LARGE_MIN_SIDE",
    "SEG_LARGE_NONWHITE_RING_MAX",
    "SEG_LOW_CONF_THRESHOLD",
    "SEG_LOW_SEED_RATIO",
    "SEG_SAFE_SEED_MAX",
    "TATTOO_MAX_EXISTING_OVERLAP",
    "TATTOO_MIN_AREA",
    "TATTOO_MIN_SIDE",
    "TextVerificationGate",
    "VERIFY_FIXED_CANVAS_SIZE",
    "VERIFY_MIN_CONF",
    "VERIFY_NORMAL_BORDER_PX",
    "VERIFY_PAGE_DET_OVERLAP_MIN",
    "VERIFY_ROTATE_MAX_WIDTH",
    "VERIFY_SMALL_BORDER_PX",
    "VERIFY_SMALL_SIDE_THRESHOLD",
    "VERIFY_TALL_ASPECT_RATIO",
    "VERIFY_UPSCALE_FACTOR",
    "compute_box_context_stats",
    "count_meaningful_chars",
    "fit_fixed_verify_canvas",
    "has_meaningful_text",
    "is_ctd_yolo_at_risk",
    "is_seg_recovery_at_risk",
    "is_valid_uncovered_paddle_detection",
    "should_keep_tattoo_block",
]


class TextVerificationGate:
    """OCR det+rec + optional ONNX verification gate for at-risk manga text candidates."""

    def __init__(
        self,
        primary_engine: object | None = None,
        secondary_engine: object | None = None,
        *,
        min_conf: float = VERIFY_MIN_CONF,
        min_chars: int = 1,
        artwork_classifier: TextArtworkClassifier | None = None,
        classifier_min_max_side: int = SEG_CLASSIFIER_MIN_MAX_SIDE,
        classifier_threshold: float = SEG_CLASSIFIER_THRESHOLD,
        classifier_exempt_conf: float = SEG_CLASSIFIER_EXEMPT_CONF,
        classifier_exempt_ring_white: float = SEG_CLASSIFIER_EXEMPT_RING_WHITE,
        verify_canvas_size: int | None = VERIFY_FIXED_CANVAS_SIZE,
        at_risk_reject_threshold: float = AT_RISK_CLASSIFIER_REJECT_THRESHOLD,
        at_risk_fallback_threshold: float = AT_RISK_CLASSIFIER_FALLBACK_THRESHOLD,
    ) -> None:
        self.primary_engine = primary_engine
        self.secondary_engine = secondary_engine
        self.min_conf = float(min_conf)
        self.min_chars = int(min_chars)
        self.artwork_classifier = artwork_classifier
        self.classifier_min_max_side = int(classifier_min_max_side)
        self.classifier_threshold = float(classifier_threshold)
        self.classifier_exempt_conf = float(classifier_exempt_conf)
        self.classifier_exempt_ring_white = float(classifier_exempt_ring_white)
        self.verify_canvas_size = verify_canvas_size
        self.at_risk_reject_threshold = float(at_risk_reject_threshold)
        self.at_risk_fallback_threshold = float(at_risk_fallback_threshold)

    @property
    def is_available(self) -> bool:
        return self.primary_engine is not None or self.secondary_engine is not None

    def unload(self) -> None:
        """Release references to OCR verification engines and optional ONNX classifier."""
        if self.artwork_classifier is not None:
            try:
                self.artwork_classifier.unload()
            except Exception:
                pass
        self.primary_engine = None
        self.secondary_engine = None
        self.artwork_classifier = None

    @classmethod
    def from_paddle_engines(
        cls,
        en_engine: object | None = None,
        *,
        model_dir: Path | None = None,
        enable_artwork_classifier: bool = True,
        model_store: ModelStore | None = None,
    ) -> Self:
        """Build a verification gate using cached Japanese + English PaddleOCR engines
        and the optional CPU ONNX Text-vs-Artwork classifier if present."""
        jp_engine: object | None = None
        try:
            from paddleocr import PaddleOCR

            jp_engine = PaddleOCR(
                use_gpu=False,
                use_angle_cls=False,
                lang="japan",
                show_log=False,
            )
        except (ImportError, RuntimeError, OSError):
            LOGGER.debug("Japanese PaddleOCR verification engine unavailable", exc_info=True)
            jp_engine = None

        classifier: TextArtworkClassifier | None = None
        if enable_artwork_classifier and model_dir is not None:
            classifier = TextArtworkClassifier.from_model_dir(
                model_dir,
                model_store=model_store,
            )

        return cls(
            primary_engine=jp_engine,
            secondary_engine=en_engine,
            artwork_classifier=classifier,
        )

    def _run_rec_only(
        self,
        sub_crop: np.ndarray,
        engines: Sequence[object | None],
    ) -> tuple[bool, str, float]:
        best_text = ""
        best_conf = 0.0
        for engine in engines:
            if engine is None:
                continue
            try:
                raw = engine.ocr(sub_crop, det=False, rec=True, cls=False)  # type: ignore[attr-defined]
            except Exception:
                LOGGER.debug("Verification rec-only call failed", exc_info=True)
                continue
            text, conf = _parse_rec_only(raw)
            if conf > best_conf:
                best_text = text
                best_conf = conf
            if conf >= self.min_conf and has_meaningful_text(text, min_chars=self.min_chars):
                return True, text, conf
        return False, best_text, best_conf

    def _verify_via_page_det_boxes(
        self,
        image_rgb: RgbImage,
        rect: PixelRect,
        page_det_boxes: Sequence[PixelRect],
    ) -> tuple[bool, str, float]:
        """Reuse page-level Paddle det boxes with rec-only (~5-15 ms, 0 extra DBNet)."""
        h, w = image_rgb.shape[:2]
        ax1, ay1 = rect.x, rect.y
        ax2, ay2 = rect.x + rect.width, rect.y + rect.height
        best_text = ""
        best_conf = 0.0
        for pb in page_det_boxes:
            bx1, by1 = pb.x, pb.y
            bx2, by2 = pb.x + pb.width, pb.y + pb.height
            ox1, oy1 = max(ax1, bx1), max(ay1, by1)
            ox2, oy2 = min(ax2, bx2), min(ay2, by2)
            if ox2 <= ox1 or oy2 <= oy1:
                continue
            inter = (ox2 - ox1) * (oy2 - oy1)
            pb_area = max(1, pb.width * pb.height)
            if float(inter) / float(pb_area) < VERIFY_PAGE_DET_OVERLAP_MIN:
                continue
            sub = image_rgb[
                max(0, by1 - 2) : min(h, by2 + 2),
                max(0, bx1 - 2) : min(w, bx2 + 2),
            ]
            if sub.size == 0 or min(sub.shape[:2]) < 4:
                continue
            ok, text, conf = self._run_rec_only(
                sub,
                (self.secondary_engine, self.primary_engine),
            )
            if ok:
                return True, text, conf
            if conf > best_conf:
                best_text = text
                best_conf = conf
        return False, best_text, best_conf

    def _run_fast_split_detrec(
        self,
        det_engine: object,
        crop_variants: Sequence[np.ndarray],
        *,
        use_fixed_canvas: bool = True,
    ) -> tuple[bool, str, float]:
        """Run a single fast DBNet pass (en_PP-OCRv3_det) then rec-only with jp/en."""
        best_text = ""
        best_conf = 0.0
        rec_engines = (
            (self.primary_engine, det_engine)
            if self.primary_engine is not None and self.primary_engine is not det_engine
            else (det_engine,)
        )
        for variant in crop_variants:
            det_input = (
                fit_fixed_verify_canvas(variant, self.verify_canvas_size)
                if (use_fixed_canvas and self.verify_canvas_size is not None)
                else variant
            )
            try:
                det_res = det_engine.ocr(det_input, det=True, rec=False, cls=False)  # type: ignore[attr-defined]
            except Exception:
                LOGGER.debug("Verification fast-det call failed", exc_info=True)
                continue
            polys = det_res[0] if (det_res and isinstance(det_res, list) and det_res[0]) else []
            for poly in polys:
                sub = _crop_polygon_bbox(det_input, poly)
                if sub is None:
                    continue
                ok, text, conf = self._run_rec_only(sub, rec_engines)
                if ok:
                    return True, text, conf
                if conf > best_conf:
                    best_text = text
                    best_conf = conf
        return False, best_text, best_conf

    def _run_engine_detrec(
        self,
        engine: object,
        crop_variants: Sequence[np.ndarray],
    ) -> tuple[bool, str, float]:
        best_text = ""
        best_conf = 0.0
        for variant in crop_variants:
            try:
                raw = engine.ocr(variant, det=True, rec=True, cls=False)  # type: ignore[attr-defined]
            except Exception:
                LOGGER.debug("Verification OCR engine call failed", exc_info=True)
                continue
            for text, conf in _parse_detrec_lines(raw):
                if conf > best_conf:
                    best_text = text
                    best_conf = conf
                if conf >= self.min_conf and has_meaningful_text(text, min_chars=self.min_chars):
                    return True, text, conf
        return False, best_text, best_conf

    def verify_crop(
        self,
        image_rgb: RgbImage,
        rect: PixelRect,
        *,
        upscale_small: bool = True,
        page_det_boxes: Sequence[PixelRect] | None = None,
        use_fixed_canvas: bool = True,
    ) -> tuple[bool, str, float]:
        """Verify whether `rect` contains real readable text via OCR det+rec."""
        if not self.is_available:
            return True, "", 0.0

        if page_det_boxes:
            ok, text, conf = self._verify_via_page_det_boxes(image_rgb, rect, page_det_boxes)
            if ok:
                return True, text, conf

        h, w = image_rgb.shape[:2]
        pad = 8
        x1, y1 = max(0, rect.x - pad), max(0, rect.y - pad)
        x2, y2 = min(w, rect.x + rect.width + pad), min(h, rect.y + rect.height + pad)
        crop = image_rgb[y1:y2, x1:x2]
        if crop.size == 0 or min(crop.shape[:2]) < 4:
            return False, "", 0.0

        ch, cw = crop.shape[:2]
        if upscale_small and min(ch, cw) < VERIFY_SMALL_SIDE_THRESHOLD:
            nw = max(1, int(round(cw * VERIFY_UPSCALE_FACTOR)))
            nh = max(1, int(round(ch * VERIFY_UPSCALE_FACTOR)))
            prepared = cv2.resize(crop, (nw, nh), interpolation=cv2.INTER_CUBIC)
            border = VERIFY_SMALL_BORDER_PX
        else:
            prepared, border = crop, VERIFY_NORMAL_BORDER_PX

        bordered = cv2.copyMakeBorder(
            prepared, border, border, border, border, cv2.BORDER_REPLICATE
        )
        variants = [bordered]
        if ch > cw * VERIFY_TALL_ASPECT_RATIO and rect.width <= VERIFY_ROTATE_MAX_WIDTH:
            variants.append(cv2.rotate(bordered, cv2.ROTATE_90_COUNTERCLOCKWISE))

        # Fast-path 2: when a split det/rec secondary (en_PP-OCRv3_det, ~4.5x faster than
        # ch_PP-OCRv4_det) is available, run DBNet once and recognize polygons with jp/en.
        if _supports_split_det_rec(self.secondary_engine):
            assert self.secondary_engine is not None
            return self._run_fast_split_detrec(
                self.secondary_engine,
                variants,
                use_fixed_canvas=use_fixed_canvas,
            )

        best_text = ""
        best_conf = 0.0
        for engine in (self.primary_engine, self.secondary_engine):
            if engine is None:
                continue
            ok, text, conf = self._run_engine_detrec(engine, variants)
            if ok:
                return True, text, conf
            if conf > best_conf:
                best_text = text
                best_conf = conf
        return False, best_text, best_conf

    def should_keep_block(
        self,
        image_rgb: RgbImage,
        ctd_prob: FloatMask,
        block: DetectedBlock,
        *,
        from_ctd_yolo: bool,
        page_det_boxes: Sequence[PixelRect] | None = None,
    ) -> bool:
        """Apply risk-tiered OCR + optional ONNX verification to a candidate block."""
        if not self.is_available:
            return True

        stats = compute_box_context_stats(image_rgb, ctd_prob, block.rect)
        at_risk = (
            is_ctd_yolo_at_risk(block, stats)
            if from_ctd_yolo
            else is_seg_recovery_at_risk(block, stats)
        )
        if at_risk:
            if page_det_boxes:
                ok, _t, _c = self._verify_via_page_det_boxes(image_rgb, block.rect, page_det_boxes)
                if ok:
                    return True
            p_text: float | None = None
            if self.artwork_classifier is not None and self.artwork_classifier.is_loaded:
                p_text = self.artwork_classifier.predict_proba(image_rgb, block.rect)
                if p_text is not None and p_text < self.at_risk_reject_threshold:
                    return False
            verified, _text, _conf = self.verify_crop(
                image_rgb,
                block.rect,
                page_det_boxes=None,
                use_fixed_canvas=True,
            )
            if (
                not verified
                and p_text is not None
                and p_text >= self.at_risk_fallback_threshold
                and self.verify_canvas_size is not None
            ):
                verified, _text, _conf = self.verify_crop(
                    image_rgb,
                    block.rect,
                    page_det_boxes=None,
                    use_fixed_canvas=False,
                )
            return verified

        # Fast-path (~0.23 ms CPU) ONNX check for large seg_recovery blocks:
        # exempt high-confidence blocks surrounded by a clean white ring (e.g. large
        # isolated katakana SFX like "オ" on white speedlines); otherwise keep immediately
        # if p_text >= threshold, or confirm via OCR det+rec when p_text < threshold.
        exempt_clean_white_sfx = (
            block.confidence >= self.classifier_exempt_conf
            and stats.ring_white >= self.classifier_exempt_ring_white
        )
        if (
            not from_ctd_yolo
            and not exempt_clean_white_sfx
            and self.artwork_classifier is not None
            and self.artwork_classifier.is_loaded
            and max(block.rect.width, block.rect.height) >= self.classifier_min_max_side
        ):
            p_text = self.artwork_classifier.predict_proba(image_rgb, block.rect)
            if p_text is not None and p_text < self.classifier_threshold:
                verified, _text, _conf = self.verify_crop(
                    image_rgb,
                    block.rect,
                    page_det_boxes=page_det_boxes,
                )
                return verified

        return True
