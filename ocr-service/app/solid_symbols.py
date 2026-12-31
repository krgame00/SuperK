"""Peel solid non-text symbol blobs out of a dialogue region's ink mask.

The detection mask head reads every dark blob inside a speech balloon as text,
including hand-drawn symbols (music notes, hearts, stars). Erasing those is
irreversible artwork damage, so the pipeline peels components that look like
solid symbols into a protected layer instead of the eligible removal mask.

A component counts as a solid symbol only when it is chunky (large area, no
thin stroke side), mostly filled, and has no glyph counter (hole). Real glyph
strokes stay in the text mask through the min-side and hole rules.
"""

import cv2
import numpy as np

from app.mask_refiner import BinaryMask

SOLID_SYMBOL_MIN_AREA = 120
SOLID_SYMBOL_MAX_AREA = 2500
SOLID_SYMBOL_MIN_SIDE = 12
SOLID_SYMBOL_MAX_SIDE = 72
SOLID_SYMBOL_MAX_ASPECT = 2.0
SOLID_SYMBOL_MIN_FILL = 0.72
SOLID_SYMBOL_MAX_HOLE_RATIO = 0.02
# A hand-drawn symbol is a minority of a text region's ink. A component that
# owns most of the ink is the region's actual text mask (or a rescue fill), so
# peeling is skipped to never hollow out the text being cleaned.
SOLID_SYMBOL_MAX_REGION_SHARE = 0.5
SOLID_SYMBOL_MAX_INK_COMPONENTS = 3
SOLID_SYMBOL_MIN_DOMINANT_INK_SHARE = 0.65
SOLID_SYMBOL_MIN_INK_FILL = 0.52
SOLID_SYMBOL_MIN_INK_AREA = 60
SOLID_SYMBOL_DARK_THRESHOLD = 150
SOLID_SYMBOL_LIGHT_THRESHOLD = 120


def _enclosed_hole_pixels(component: np.ndarray) -> int:
    """Count background pixels fully enclosed by the component inside its bbox."""
    inverted = (component == 0).astype(np.uint8)
    count, _labels, stats, _centroids = cv2.connectedComponentsWithStats(
        inverted,
        connectivity=4,
    )
    height, width = component.shape
    hole_pixels = 0
    for index in range(1, count):
        x, y, box_w, box_h, area = stats[index]
        touches_border = x == 0 or y == 0 or x + box_w >= width or y + box_h >= height
        if not touches_border:
            hole_pixels += area
    return hole_pixels


def _is_solid_image_symbol(
    image_rgb: np.ndarray,
    component_mask: np.ndarray,
    x: int,
    y: int,
    box_w: int,
    box_h: int,
) -> bool:
    """Verify the underlying image pixels inside a dilated blob form one solid symbol."""
    img_h, img_w = image_rgb.shape[:2]
    x1, y1 = max(0, x), max(0, y)
    x2, y2 = min(img_w, x + box_w), min(img_h, y + box_h)
    if x2 <= x1 or y2 <= y1:
        return False

    crop_rgb = image_rgb[y1:y2, x1:x2]
    if crop_rgb.size == 0:
        return False
    crop_gray = (
        cv2.cvtColor(crop_rgb, cv2.COLOR_RGB2GRAY)
        if crop_rgb.ndim == 3
        else crop_rgb
    )
    comp_slice = component_mask[y1 - y : y2 - y, x1 - x : x2 - x] > 0
    if not np.any(comp_slice):
        return False

    pad = 4
    py1, px1 = max(0, y1 - pad), max(0, x1 - pad)
    py2, px2 = min(img_h, y2 + pad), min(img_w, x2 + pad)
    pad_rgb = image_rgb[py1:py2, px1:px2]
    pad_gray = (
        cv2.cvtColor(pad_rgb, cv2.COLOR_RGB2GRAY)
        if pad_rgb.ndim == 3
        else pad_rgb
    )
    in_comp_pad = np.zeros_like(pad_gray, dtype=bool)
    in_comp_pad[y1 - py1 : y2 - py1, x1 - px1 : x2 - px1] = comp_slice
    outer_bg = pad_gray[~in_comp_pad]
    bg_median = (
        float(np.median(outer_bg))
        if outer_bg.size > 0
        else float(np.percentile(crop_gray[comp_slice], 80))
    )

    if bg_median >= 140.0:
        fg = (crop_gray < min(SOLID_SYMBOL_DARK_THRESHOLD, bg_median - 35.0)) & comp_slice
    else:
        fg = (crop_gray > max(SOLID_SYMBOL_LIGHT_THRESHOLD, bg_median + 35.0)) & comp_slice

    fg_count, fg_labels, fg_stats, _ = cv2.connectedComponentsWithStats(
        fg.astype(np.uint8),
        connectivity=8,
    )
    fg_entries = [
        (i, int(fg_stats[i, cv2.CC_STAT_AREA]))
        for i in range(1, fg_count)
        if int(fg_stats[i, cv2.CC_STAT_AREA]) >= 4
    ]
    if not fg_entries or len(fg_entries) > SOLID_SYMBOL_MAX_INK_COMPONENTS:
        return False

    total_fg_area = sum(area for _, area in fg_entries)
    if total_fg_area < SOLID_SYMBOL_MIN_INK_AREA:
        return False

    dominant_idx, dominant_area = max(fg_entries, key=lambda entry: entry[1])
    if dominant_area / float(total_fg_area) < SOLID_SYMBOL_MIN_DOMINANT_INK_SHARE:
        return False

    fx = int(fg_stats[dominant_idx, cv2.CC_STAT_LEFT])
    fy = int(fg_stats[dominant_idx, cv2.CC_STAT_TOP])
    fw = int(fg_stats[dominant_idx, cv2.CC_STAT_WIDTH])
    fh = int(fg_stats[dominant_idx, cv2.CC_STAT_HEIGHT])
    if min(fw, fh) < SOLID_SYMBOL_MIN_SIDE:
        return False
    if max(fw, fh) / float(min(fw, fh)) > SOLID_SYMBOL_MAX_ASPECT:
        return False
    if dominant_area / float(fw * fh) < SOLID_SYMBOL_MIN_INK_FILL:
        return False

    dom_comp = (fg_labels[fy : fy + fh, fx : fx + fw] == dominant_idx).astype(np.uint8)
    hole_ratio = _enclosed_hole_pixels(dom_comp) / float(fw * fh)
    return hole_ratio <= SOLID_SYMBOL_MAX_HOLE_RATIO


def peel_solid_symbols(
    region_mask: BinaryMask,
    keep_mask: BinaryMask | None = None,
    image_rgb: np.ndarray | None = None,
) -> tuple[BinaryMask, BinaryMask]:
    """Split a region mask into (text_mask, symbol_mask), pixel-exact partition.

    Both returned masks use the same binary convention (255 = mask) as the
    input and always sum back to the original ink pixel for pixel. Pixels in
    ``keep_mask`` (rescue-recovered ink) are never treated as symbols, because
    a rescued low-coverage region can legitimately fill its whole zone.
    """
    mask_u8 = (
        region_mask
        if region_mask.dtype == np.uint8
        else region_mask.astype(np.uint8)
    )
    bx, by, bw, bh = cv2.boundingRect(mask_u8)
    if bw == 0 or bh == 0:
        empty = np.zeros_like(region_mask, dtype=np.uint8)
        return empty, empty.copy()

    ink = (mask_u8[by : by + bh, bx : bx + bw] > 0).astype(np.uint8)
    symbols_crop = np.zeros_like(ink)
    ink_total = int(np.count_nonzero(ink))
    max_symbol_area = ink_total * SOLID_SYMBOL_MAX_REGION_SHARE
    count, labels, stats, _centroids = cv2.connectedComponentsWithStats(
        ink,
        connectivity=8,
    )
    for index in range(1, count):
        x, y, box_w, box_h, area = stats[index]
        if area < SOLID_SYMBOL_MIN_AREA or area > SOLID_SYMBOL_MAX_AREA:
            continue
        if area > max_symbol_area:
            continue
        if min(box_w, box_h) < SOLID_SYMBOL_MIN_SIDE:
            continue
        if max(box_w, box_h) > SOLID_SYMBOL_MAX_SIDE:
            continue
        if max(box_w, box_h) / float(min(box_w, box_h)) > SOLID_SYMBOL_MAX_ASPECT:
            continue
        if area / float(box_w * box_h) < SOLID_SYMBOL_MIN_FILL:
            continue
        component = (labels[y : y + box_h, x : x + box_w] == index).astype(np.uint8)
        hole_ratio = _enclosed_hole_pixels(component) / float(box_w * box_h)
        if hole_ratio > SOLID_SYMBOL_MAX_HOLE_RATIO:
            continue
        if image_rgb is not None and not _is_solid_image_symbol(
            image_rgb,
            component,
            bx + int(x),
            by + int(y),
            int(box_w),
            int(box_h),
        ):
            continue
        symbols_crop[labels == index] = 255
    if keep_mask is not None:
        keep_crop = keep_mask[by : by + bh, bx : bx + bw]
        symbols_crop[keep_crop > 0] = 0
    text_crop = ink.copy()
    text_crop[symbols_crop > 0] = 0
    full_text = np.zeros_like(region_mask, dtype=np.uint8)
    full_symbols = np.zeros_like(region_mask, dtype=np.uint8)
    full_text[by : by + bh, bx : bx + bw] = (text_crop * 255).astype(np.uint8)
    full_symbols[by : by + bh, bx : bx + bw] = symbols_crop.astype(np.uint8)
    return full_text, full_symbols
