"""Risk-tiered OCR text-verification gate for HybridTextDetector.

Verifies ambiguous candidate boxes (low-seed CTD YOLO, low-confidence
segmentation-recovered blocks, uncovered PaddleOCR boxes, and tiny tattoo-CC
fragments) using real OCR recognition so non-text manga artwork is filtered
at the root cause without eroding recall on valid text/SFX.
"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Self

import cv2
import numpy as np

from app.artwork_silhouette import is_non_text_artwork_region
from app.detector_postprocess import DetectedBlock, FloatMask, RgbImage
from app.schemas import PixelRect
from app.text_artwork_classifier import TextArtworkClassifier

LOGGER = logging.getLogger(__name__)

# Uncovered PaddleOCR acceptance thresholds (calibrated on 57 real manga pages).
PADDLE_MIN_UNCOVERED_CONF = 0.50
PADDLE_HIGH_CONF_OVERRIDE = 0.80
PADDLE_SINGLE_CHAR_MIN_CONF = 0.70
PADDLE_SINGLE_CHAR_MIN_SEED_RATIO = 0.08
PADDLE_SINGLE_CHAR_MIN_SEED_MAX = 0.50

# Standalone tattoo-CC block minimum dimensions (smaller fragments still stamp
# mask probability when corroborated, without emitting junk tiny blocks).
TATTOO_MIN_SIDE = 12
TATTOO_MIN_AREA = 144
TATTOO_MAX_EXISTING_OVERLAP = 0.50

# Risk-tiered gate thresholds for seg_recovery and ctd_yolo candidates.
SEG_SAFE_SEED_MAX = 0.80
SEG_LOW_CONF_THRESHOLD = 0.30
SEG_LOW_SEED_RATIO = 0.15
SEG_LARGE_LOW_CONF_THRESHOLD = 0.43
SEG_LARGE_NONWHITE_RING_MAX = 0.75
SEG_LARGE_MIN_SIDE = 64

CTD_RISK_NONWHITE_RING_MAX = 0.50
CTD_RISK_VERY_LOW_SEED_RATIO = 0.04
CTD_RISK_LOW_SEED_RATIO = 0.10
CTD_RISK_LOW_CONF = 0.55

# OCR det+rec verification settings.
VERIFY_MIN_CONF = 0.50
VERIFY_SMALL_SIDE_THRESHOLD = 96
VERIFY_UPSCALE_FACTOR = 2.0
VERIFY_SMALL_BORDER_PX = 24
VERIFY_NORMAL_BORDER_PX = 16
VERIFY_TALL_ASPECT_RATIO = 1.25

# Optional ONNX Text-vs-Artwork classifier settings for large no-OCR seg_recovery blocks.
# Calibrated on 14 untouched held-out golden pages (R1 model: 4/5 large art FPs <= 0.2460,
# 8/8 large no-OCR GT TPs >= 0.8797) and verified across 43 additional manga pages
# (threshold 0.30 + high-conf clean-white-ring exemption preserves hand-drawn SFX).
SEG_CLASSIFIER_MIN_MAX_SIDE = 80
SEG_CLASSIFIER_THRESHOLD = 0.30
SEG_CLASSIFIER_EXEMPT_CONF = 0.65
SEG_CLASSIFIER_EXEMPT_RING_WHITE = 0.90


@dataclass(frozen=True)
class BoxContextStats:
    """Local segmentation support and border whiteness around a candidate box."""

    seed_ratio: float
    seed_max: float
    ring_white: float


def count_meaningful_chars(text: str) -> int:
    """Count readable alphanumeric, CJK, Kana, Hangul, or Thai characters."""
    count = 0
    for ch in text:
        if ch.isalnum():
            count += 1
            continue
        cp = ord(ch)
        if (
            0x0E01 <= cp <= 0x0E2E  # Thai consonants
            or 0x0E50 <= cp <= 0x0E59  # Thai digits
            or 0x3040 <= cp <= 0x30FF  # Hiragana & Katakana
            or 0x4E00 <= cp <= 0x9FFF  # CJK Unified Ideographs
            or 0xAC00 <= cp <= 0xD7AF  # Hangul syllables
        ):
            count += 1
    return count


def has_meaningful_text(text: str, *, min_chars: int = 1) -> bool:
    """Return True when `text` contains at least `min_chars` readable characters."""
    return count_meaningful_chars(text) >= min_chars


def compute_box_context_stats(
    image_rgb: RgbImage,
    ctd_prob: FloatMask,
    rect: PixelRect,
) -> BoxContextStats:
    """Compute local CTD seed density, peak probability, and 4px outer ring whiteness."""
    h, w = image_rgb.shape[:2]
    x1 = max(0, rect.x)
    y1 = max(0, rect.y)
    x2 = min(w, rect.x + rect.width)
    y2 = min(h, rect.y + rect.height)
    if x2 <= x1 or y2 <= y1:
        return BoxContextStats(seed_ratio=0.0, seed_max=0.0, ring_white=0.0)

    local_prob = ctd_prob[y1:y2, x1:x2]
    if local_prob.size > 0:
        seed_ratio = float(np.mean(local_prob >= 0.25))
        seed_max = float(np.max(local_prob))
    else:
        seed_ratio = 0.0
        seed_max = 0.0

    px1 = max(0, x1 - 4)
    py1 = max(0, y1 - 4)
    px2 = min(w, x2 + 4)
    py2 = min(h, y2 + 4)
    pad_gray = cv2.cvtColor(image_rgb[py1:py2, px1:px2], cv2.COLOR_RGB2GRAY)
    ring_mask = np.ones_like(pad_gray, dtype=bool)
    ring_mask[(y1 - py1) : (y2 - py1), (x1 - px1) : (x2 - px1)] = False
    if np.any(ring_mask):
        ring_white = float(np.mean(pad_gray[ring_mask] >= 225))
    else:
        ring_white = float(np.mean(pad_gray >= 225))

    return BoxContextStats(
        seed_ratio=seed_ratio,
        seed_max=seed_max,
        ring_white=ring_white,
    )


def is_valid_uncovered_paddle_detection(
    image_rgb: RgbImage,
    ctd_prob: FloatMask,
    rect: PixelRect,
    text: str,
    conf: float,
) -> bool:
    """Filter non-text PaddleOCR false positives (chins/mouths/punctuation/artwork)."""
    score = float(conf)
    if score < PADDLE_MIN_UNCOVERED_CONF:
        return False

    meaningful = count_meaningful_chars(text)
    if meaningful <= 0:
        return False

    if meaningful == 1:
        stats = compute_box_context_stats(image_rgb, ctd_prob, rect)
        has_ctd_support = (
            stats.seed_ratio >= PADDLE_SINGLE_CHAR_MIN_SEED_RATIO
            or stats.seed_max >= PADDLE_SINGLE_CHAR_MIN_SEED_MAX
        )
        if score < PADDLE_SINGLE_CHAR_MIN_CONF or not has_ctd_support:
            return False

    if meaningful >= 2 and score >= PADDLE_HIGH_CONF_OVERRIDE:
        return True

    return not is_non_text_artwork_region(image_rgb, rect)


def should_keep_tattoo_block(
    rect: PixelRect,
    existing_blocks: Sequence[DetectedBlock],
) -> bool:
    """Reject tiny standalone tattoo-CC fragments or ones already covered by a block."""
    if min(rect.width, rect.height) < TATTOO_MIN_SIDE:
        return False
    area = rect.width * rect.height
    if area < TATTOO_MIN_AREA:
        return False

    ax1, ay1 = rect.x, rect.y
    ax2, ay2 = rect.x + rect.width, rect.y + rect.height
    for block in existing_blocks:
        bx1, by1 = block.rect.x, block.rect.y
        bx2, by2 = block.rect.x + block.rect.width, block.rect.y + block.rect.height
        ox1, oy1 = max(ax1, bx1), max(ay1, by1)
        ox2, oy2 = min(ax2, bx2), min(ay2, by2)
        if ox2 > ox1 and oy2 > oy1:
            inter = (ox2 - ox1) * (oy2 - oy1)
            if float(inter) / float(area) >= TATTOO_MAX_EXISTING_OVERLAP:
                return False
    return True


def is_seg_recovery_at_risk(block: DetectedBlock, stats: BoxContextStats) -> bool:
    """Return True when a seg_recovery candidate needs OCR det+rec confirmation."""
    if stats.seed_max < SEG_SAFE_SEED_MAX:
        return True
    if block.confidence < SEG_LOW_CONF_THRESHOLD and stats.seed_ratio < SEG_LOW_SEED_RATIO:
        return True
    max_side = max(block.rect.width, block.rect.height)
    return (
        block.confidence < SEG_LARGE_LOW_CONF_THRESHOLD
        and stats.ring_white < SEG_LARGE_NONWHITE_RING_MAX
        and max_side >= SEG_LARGE_MIN_SIDE
    )


def is_ctd_yolo_at_risk(block: DetectedBlock, stats: BoxContextStats) -> bool:
    """Return True when a CTD YOLO box sits on non-white art with negligible seed."""
    if stats.ring_white >= CTD_RISK_NONWHITE_RING_MAX:
        return False
    if stats.seed_ratio < CTD_RISK_VERY_LOW_SEED_RATIO:
        return True
    return stats.seed_ratio < CTD_RISK_LOW_SEED_RATIO and block.confidence < CTD_RISK_LOW_CONF


def _parse_detrec_lines(ocr_res: object) -> list[tuple[str, float]]:
    """Extract (text, confidence) tuples from PaddleOCR det+rec output."""
    if not ocr_res or not isinstance(ocr_res, list):
        return []
    page = ocr_res[0]
    if not page or not isinstance(page, list):
        return []
    parsed: list[tuple[str, float]] = []
    for item in page:
        if not isinstance(item, list | tuple) or len(item) < 2:
            continue
        rec = item[1]
        if isinstance(rec, list | tuple) and len(rec) >= 2:
            try:
                parsed.append((str(rec[0]), float(rec[1])))
            except (TypeError, ValueError):
                continue
    return parsed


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
            classifier = TextArtworkClassifier.from_model_dir(model_dir)

        return cls(
            primary_engine=jp_engine,
            secondary_engine=en_engine,
            artwork_classifier=classifier,
        )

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
    ) -> tuple[bool, str, float]:
        """Verify whether `rect` contains real readable text via OCR det+rec."""
        if not self.is_available:
            return True, "", 0.0

        h, w = image_rgb.shape[:2]
        pad = 8
        x1 = max(0, rect.x - pad)
        y1 = max(0, rect.y - pad)
        x2 = min(w, rect.x + rect.width + pad)
        y2 = min(h, rect.y + rect.height + pad)
        crop = image_rgb[y1:y2, x1:x2]
        if crop.size == 0 or min(crop.shape[:2]) < 4:
            return False, "", 0.0

        ch, cw = crop.shape[:2]
        if upscale_small and min(ch, cw) < VERIFY_SMALL_SIDE_THRESHOLD:
            prepared = cv2.resize(
                crop,
                (
                    max(1, int(round(cw * VERIFY_UPSCALE_FACTOR))),
                    max(1, int(round(ch * VERIFY_UPSCALE_FACTOR))),
                ),
                interpolation=cv2.INTER_CUBIC,
            )
            border = VERIFY_SMALL_BORDER_PX
        else:
            prepared = crop
            border = VERIFY_NORMAL_BORDER_PX

        bordered = cv2.copyMakeBorder(
            prepared,
            border,
            border,
            border,
            border,
            cv2.BORDER_REPLICATE,
        )
        variants = [bordered]
        if ch > cw * VERIFY_TALL_ASPECT_RATIO:
            variants.append(cv2.rotate(bordered, cv2.ROTATE_90_COUNTERCLOCKWISE))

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
            verified, _text, _conf = self.verify_crop(image_rgb, block.rect)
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
                verified, _text, _conf = self.verify_crop(image_rgb, block.rect)
                return verified

        return True
