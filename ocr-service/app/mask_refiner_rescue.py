from __future__ import annotations

import cv2
import numpy as np
from numpy.typing import NDArray

from app.detector_postprocess import BinaryMask, RgbImage
from app.schemas import TextEvidenceRegion

ADAPTIVE_FLOOR = 0.15
ADAPTIVE_MIN_SEPARATION = 0.08
LOW_COVERAGE_RESCUE = 0.01


def _adaptive_seed_threshold(
    probability: NDArray[np.float32],
    zone: BinaryMask | None,
    default_threshold: float,
    floor: float = ADAPTIVE_FLOOR,
    minimum_separation: float = ADAPTIVE_MIN_SEPARATION,
) -> float:
    """Lower the fixed seed cut when the text mass peaks below it.

    Soft-contrast stylised text (colored glyphs on dark bubble fills) peaks
    around 0.15-0.30 in the detector probability map, so the legacy 0.35 cut
    leaves a nearly empty seed and the inpainter erases almost nothing. Otsu
    over the envelope's probabilities finds the text/bubble valley; the cut
    only ever moves DOWN (clamped to ``floor``) and only when the
    high-probability class itself sits below the default, so strong-contrast
    crops keep the exact legacy mask. Degenerate (unimodal) maps return the
    default.
    """
    if zone is not None and np.any(zone):
        values = probability[zone > 0].astype(np.float64)
    else:
        values = probability.astype(np.float64).ravel()
    if values.size < 2:
        return default_threshold
    hist, edges = np.histogram(values, bins=100, range=(0.0, 1.0))
    centers = (edges[:-1] + edges[1:]) / 2
    weights = hist.astype(np.float64)
    total = weights.sum()
    if total == 0:
        return default_threshold
    sum_all = float((weights * centers).sum())
    w_low = 0.0
    sum_low = 0.0
    best_var = -1.0
    best: tuple[float, float, float] | None = None  # (cut, mean_low, mean_high)
    for i in range(len(weights) - 1):
        w_low += weights[i]
        if w_low == 0:
            continue
        w_high = total - w_low
        if w_high == 0:
            break
        sum_low += weights[i] * centers[i]
        mean_low = sum_low / w_low
        mean_high = (sum_all - sum_low) / w_high
        gap = mean_low - mean_high
        var = w_low * w_high * gap * gap
        if var > best_var:
            best_var = var
            best = (float(centers[i]), mean_low, mean_high)
    if best is None:
        return default_threshold
    cut, mean_low, mean_high = best
    if mean_high - mean_low < minimum_separation:
        return default_threshold
    if mean_high >= default_threshold:
        return default_threshold
    return min(default_threshold, max(floor, cut))


def _extract_local_glyph_mask(image_crop: np.ndarray) -> np.ndarray:
    """Extract local text glyphs when detector seed is weak to avoid solid block fills."""
    if image_crop.size == 0:
        return np.zeros((0, 0), dtype=np.uint8)
    if len(image_crop.shape) == 3:
        gray = cv2.cvtColor(image_crop, cv2.COLOR_RGB2GRAY)
    else:
        gray = image_crop.copy()

    if float(np.std(gray)) < 5.0:
        return np.zeros_like(gray, dtype=np.uint8)

    mean_val = float(np.mean(gray))
    thresh_type = (
        cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU
        if mean_val >= 127
        else cv2.THRESH_BINARY + cv2.THRESH_OTSU
    )
    _, binary = cv2.threshold(gray, 0, 255, thresh_type)
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3))
    return cv2.dilate(binary, kernel, iterations=1)


def _rescue_low_coverage_regions(
    mask: BinaryMask,
    evidence_regions: list[TextEvidenceRegion],
    trusted: BinaryMask,
    envelope: BinaryMask,
    protected_edges: BinaryMask,
    coverage_floor: float = LOW_COVERAGE_RESCUE,
    image_rgb: RgbImage | None = None,
    probability: NDArray[np.float32] | None = None,
) -> BinaryMask:
    """Text-supported regions whose refined mask is nearly empty get a
    safe adaptive rescue instead of destroying background artwork.

    First tries lower probability floor; if that yields insufficient glyphs,
    runs local adaptive contrast on the image crop. If both fail, falls back
    to the constrained envelope fill.
    """
    out = mask.copy()
    h, w = out.shape[:2]
    for evidence in evidence_regions:
        if not evidence.text_supported:
            continue
        zone = np.zeros_like(mask)
        if evidence.polygon and len(evidence.polygon) >= 3:
            pts = np.asarray(evidence.polygon, dtype=np.int32).reshape((-1, 1, 2))
            cv2.fillPoly(zone, [pts], 255)
        else:
            r = evidence.rect
            zone[r.y : r.y + r.height, r.x : r.x + r.width] = 255
        area = int(np.count_nonzero((zone > 0) & (trusted > 0)))
        if area == 0:
            continue
        covered = int(np.count_nonzero((out > 0) & (zone > 0)))
        if covered / area >= coverage_floor:
            continue

        fill = zone.copy()
        fill[(envelope == 0) | (protected_edges > 0)] = 0

        r = evidence.rect
        rx1, ry1 = max(0, min(r.x, w)), max(0, min(r.y, h))
        rx2, ry2 = max(0, min(r.x + r.width, w)), max(0, min(r.y + r.height, h))
        crop_area = (rx2 - rx1) * (ry2 - ry1)

        recovered = False
        if probability is not None and crop_area > 0:
            crop_prob = probability[ry1:ry2, rx1:rx2]
            low_thresh = ADAPTIVE_FLOOR * 0.5
            rescuable = (crop_prob >= low_thresh).astype(np.uint8) * 255
            rescuable_masked = rescuable & fill[ry1:ry2, rx1:rx2]
            if np.count_nonzero(rescuable_masked) >= 0.15 * crop_area:
                out[ry1:ry2, rx1:rx2] = np.maximum(out[ry1:ry2, rx1:rx2], rescuable_masked)
                recovered = True

        if not recovered and image_rgb is not None and crop_area > 0:
            crop_img = image_rgb[ry1:ry2, rx1:rx2]
            local_glyphs = _extract_local_glyph_mask(crop_img)
            local_fill = local_glyphs & fill[ry1:ry2, rx1:rx2]
            if np.count_nonzero(local_fill) >= 0.05 * crop_area:
                out[ry1:ry2, rx1:rx2] = np.maximum(out[ry1:ry2, rx1:rx2], local_fill)
                recovered = True

        if not recovered:
            out[fill > 0] = 255

    return out
