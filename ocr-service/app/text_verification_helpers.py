"""Pure helper functions and threshold constants for TextVerificationGate."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

import cv2
import numpy as np

from app.artwork_silhouette import is_non_text_artwork_region
from app.detector_postprocess import DetectedBlock, FloatMask, RgbImage
from app.schemas import PixelRect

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
VERIFY_ROTATE_MAX_WIDTH = 72
VERIFY_PAGE_DET_OVERLAP_MIN = 0.35

# Fixed-size DBNet canvas & ONNX R1 pre-filter settings (verified on 14 golden + 43 extra pages).
VERIFY_FIXED_CANVAS_SIZE = 256
AT_RISK_CLASSIFIER_REJECT_THRESHOLD = 0.08
AT_RISK_CLASSIFIER_FALLBACK_THRESHOLD = 0.50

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
            0x0E01 <= cp <= 0x0E2E
            or 0x0E50 <= cp <= 0x0E59
            or 0x3040 <= cp <= 0x30FF
            or 0x4E00 <= cp <= 0x9FFF
            or 0xAC00 <= cp <= 0xD7AF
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


def fit_fixed_verify_canvas(
    image: np.ndarray,
    size: int = VERIFY_FIXED_CANVAS_SIZE,
) -> np.ndarray:
    """Place `image` on a fixed `size x size` canvas using BORDER_REPLICATE padding.

    Downscales aspect-preserving with INTER_AREA only when `max(h, w) > size`.
    Avoids constant white borders that create synthetic edges for DBNet.
    """
    h, w = image.shape[:2]
    if h > size or w > size:
        scale = min(size / float(w), size / float(h))
        nw = max(1, int(round(w * scale)))
        nh = max(1, int(round(h * scale)))
        image = cv2.resize(image, (nw, nh), interpolation=cv2.INTER_AREA)
        h, w = image.shape[:2]
    if h == size and w == size:
        return image
    return cv2.copyMakeBorder(image, 0, size - h, 0, size - w, cv2.BORDER_REPLICATE)


def _parse_rec_only(rec_res: object) -> tuple[str, float]:
    """Extract (text, confidence) from PaddleOCR `det=False, rec=True` output."""
    if not rec_res or not isinstance(rec_res, list):
        return "", 0.0
    first = rec_res[0]
    if isinstance(first, list) and first:
        first = first[0]
    if isinstance(first, tuple | list) and len(first) >= 2:
        try:
            return str(first[0]), float(first[1])
        except (TypeError, ValueError):
            return str(first[0]), 0.0
    return "", 0.0


def _supports_split_det_rec(engine: object | None) -> bool:
    return (
        engine is not None
        and hasattr(engine, "text_detector")
        and hasattr(engine, "text_recognizer")
    )


def _crop_polygon_bbox(image: np.ndarray, polygon: object, pad: int = 2) -> np.ndarray | None:
    try:
        pts = np.asarray(polygon, dtype=np.int32)
        if pts.size == 0:
            return None
        bx, by, bw, bh = cv2.boundingRect(pts)
    except Exception:
        return None
    h, w = image.shape[:2]
    x1, y1 = max(0, bx - pad), max(0, by - pad)
    x2, y2 = min(w, bx + bw + pad), min(h, by + bh + pad)
    return image[y1:y2, x1:x2] if (x2 - x1 >= 4 and y2 - y1 >= 4) else None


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
