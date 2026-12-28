"""Non-text manga artwork false-positive filters (v3).

Targets three specific B&W manga false-positive classes that slip past the
general silhouette/specular/skin-linework filters:
1. Solid dark architectural beams/bars crossing through a box over halftone
   screentone (with open white highlight stripes along the bar).
2. Tiny boxes framing a single solid ink stroke (e.g. manga shock-burst /
   emotion mark edge) that crosses the box boundary into external lineart.
3. Tiny near-square boxes framing a character's eye/pupil (single oval/ring
   with bright glint) embedded in dense surrounding B&W manga face/hair art.
"""

from __future__ import annotations

import cv2
import numpy as np

from app.schemas import PixelRect

RgbImage = np.ndarray
BinaryMask = np.ndarray

DARK_INK_THRESHOLD = 95
BRIGHT_COUNTER_THRESHOLD = 150

# 1. Solid dark bar/beam on halftone screentone (#1, #2)
BAR_MAX_SIDE = 240
BAR_MAX_AREA = 30_000
BAR_MIN_BOX_AREA = 120
BAR_MIN_AREA = 40
BAR_MIN_RATIO = 0.10
BAR_MAX_RATIO = 0.88
BAR_MIN_BRIGHT_BG_RATIO = 0.08
BAR_DOMINANT_SHARE_MIN = 0.78
BAR_MAX_SIGNIFICANT_COMPS = 2
BAR_MIN_SOLIDITY = 0.65
BAR_MIN_BORDER_CONTACT = 4
BAR_MIN_EXTERNAL_PIXELS = 160
BAR_MIN_EXTERNAL_RATIO = 1.2

# 2. Tiny single solid ink stroke continuing into external lineart (#6)
STROKE_MAX_SIDE = 56
STROKE_MAX_AREA = 2_400
STROKE_MIN_BOX_AREA = 36
STROKE_MIN_DARK_PIXELS = 12
STROKE_MAX_DARK_RATIO = 0.55
STROKE_DOMINANT_SHARE_MIN = 0.85
STROKE_MAX_RADIUS = 5.5
STROKE_MIN_ELONGATION = 2.2
STROKE_MIN_RECT_FILL = 0.45
STROKE_MIN_EXTERNAL_PIXELS = 30
STROKE_MIN_EXTERNAL_RATIO = 0.60
STROKE_MIN_REACH = 8

# 3. Tiny eye/pupil oval inside dense B&W manga artwork (#8)
EYE_MIN_SIDE = 12
EYE_MAX_SIDE = 48
EYE_MAX_AREA = 2_200
EYE_MIN_ASPECT = 0.50
EYE_MAX_ASPECT = 2.00
EYE_DARK_THRESHOLD = 115
EYE_MIN_DARK_PIXELS = 16
EYE_MIN_DARK_RATIO = 0.08
EYE_MAX_DARK_RATIO = 0.65
EYE_DOMINANT_SHARE_MIN = 0.72
EYE_MIN_FILLED_SOLIDITY = 0.72
EYE_MIN_HOLLOW_PIXELS = 4
EYE_SURROUND_DARK_THRESHOLD = 140
EYE_MIN_CONNECTED_SURROUND_DARK_RATIO = 0.05
EYE_MIN_SURROUND_DARK_RATIO = 0.16
EYE_MIN_EXTERNAL_PIXELS = 25
EYE_MIN_EXTERNAL_REACH = 6
EYE_MIN_OUTER_RING_DARK_RATIO = 0.15


def enclosed_bright_area(dom_mask: np.ndarray, box_gray: np.ndarray) -> int:
    """Count bright pixels enclosed inside the dominant dark component (glyph counters)."""
    padded = np.pad(dom_mask, 1, mode="constant", constant_values=0)
    inv = (padded == 0).astype(np.uint8)
    num_bg, bg_labels = cv2.connectedComponents(inv, connectivity=4)
    if num_bg <= 2:
        return 0
    exterior_label = bg_labels[0, 0]
    holes = (inv > 0) & (bg_labels != exterior_label)
    holes_inner = holes[1:-1, 1:-1]
    return int(np.count_nonzero(holes_inner & (box_gray >= BRIGHT_COUNTER_THRESHOLD)))


def component_solidity(dom_mask: np.ndarray, area: int) -> float:
    """Return convex-hull solidity of the largest external contour in `dom_mask`."""
    contours, _ = cv2.findContours(
        dom_mask,
        cv2.RETR_EXTERNAL,
        cv2.CHAIN_APPROX_SIMPLE,
    )
    if not contours:
        return 0.0
    contour = max(contours, key=cv2.contourArea)
    hull = cv2.convexHull(contour)
    hull_area = float(cv2.contourArea(hull))
    if hull_area <= 0.0:
        return 0.0
    return float(area) / hull_area


def _count_touched_sides(mask: np.ndarray) -> tuple[int, int]:
    """Return `(num_touched_sides, total_border_contact_pixels)` for a binary mask."""
    top = int(np.count_nonzero(mask[0, :] > 0))
    bottom = int(np.count_nonzero(mask[-1, :] > 0))
    left = int(np.count_nonzero(mask[:, 0] > 0))
    right = int(np.count_nonzero(mask[:, -1] > 0))
    sides = int(top > 0) + int(bottom > 0) + int(left > 0) + int(right > 0)
    border_mask = np.zeros_like(mask, dtype=bool)
    border_mask[0, :] = True
    border_mask[-1, :] = True
    border_mask[:, 0] = True
    border_mask[:, -1] = True
    contact_pixels = int(np.count_nonzero((mask > 0) & border_mask))
    return sides, contact_pixels


def _external_connectivity(
    win_binary: np.ndarray,
    dom_mask: np.ndarray,
    lx1: int,
    ly1: int,
    lx2: int,
    ly2: int,
) -> tuple[int, int, int]:
    """Measure `(external_pixels, inside_pixels, max_reach)` of components touching `dom_mask`."""
    num_win, win_labels, win_stats, _ = cv2.connectedComponentsWithStats(
        win_binary,
        connectivity=8,
    )
    if num_win <= 1:
        return 0, 0, 0
    box_win_labels = win_labels[ly1:ly2, lx1:lx2]
    touched = np.unique(box_win_labels[dom_mask > 0])
    touched = touched[touched > 0]
    if touched.size == 0:
        return 0, 0, 0

    total_connected = 0
    inside_connected = 0
    max_reach = 0
    for lbl in touched:
        total_connected += int(win_stats[lbl, cv2.CC_STAT_AREA])
        inside_connected += int(np.count_nonzero(box_win_labels == lbl))
        cx = int(win_stats[lbl, cv2.CC_STAT_LEFT])
        cy = int(win_stats[lbl, cv2.CC_STAT_TOP])
        cw = int(win_stats[lbl, cv2.CC_STAT_WIDTH])
        ch = int(win_stats[lbl, cv2.CC_STAT_HEIGHT])
        reach = max(
            lx1 - cx,
            (cx + cw) - lx2,
            ly1 - cy,
            (cy + ch) - ly2,
            0,
        )
        max_reach = max(max_reach, reach)
    return total_connected - inside_connected, inside_connected, max_reach


def is_continuing_dark_bar_on_screentone(
    image_rgb: RgbImage,
    rect: PixelRect,
    region_mask: BinaryMask | None = None,
) -> bool:
    """Return True for a solid dark beam/bar crossing `rect` over halftone screentone."""
    del region_mask
    if image_rgb.ndim != 3 or image_rgb.shape[2] != 3:
        return False
    img_h, img_w = image_rgb.shape[:2]
    bw, bh = rect.width, rect.height
    if bw <= 0 or bh <= 0 or max(bw, bh) > BAR_MAX_SIDE or bw * bh > BAR_MAX_AREA:
        return False

    x1, y1 = max(0, rect.x), max(0, rect.y)
    x2, y2 = min(img_w, rect.x + bw), min(img_h, rect.y + bh)
    if x2 <= x1 or y2 <= y1:
        return False

    pad = max(32, int(round(max(bw, bh) * 0.8)))
    wx1, wy1 = max(0, x1 - pad), max(0, y1 - pad)
    wx2, wy2 = min(img_w, x2 + pad), min(img_h, y2 + pad)

    win_gray = cv2.cvtColor(image_rgb[wy1:wy2, wx1:wx2], cv2.COLOR_RGB2GRAY)
    win_dark = (win_gray < DARK_INK_THRESHOLD).astype(np.uint8)
    # 3x3 morphological opening strips 1-2px halftone screentone dots while preserving solid bars.
    open_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3))
    win_bar = cv2.morphologyEx(win_dark, cv2.MORPH_OPEN, open_kernel)

    lx1, ly1, lx2, ly2 = x1 - wx1, y1 - wy1, x2 - wx1, y2 - wy1
    box_gray = win_gray[ly1:ly2, lx1:lx2]
    box_bar = win_bar[ly1:ly2, lx1:lx2]
    box_area = int(box_gray.size)
    if box_area < BAR_MIN_BOX_AREA:
        return False

    bar_area = int(np.count_nonzero(box_bar))
    bar_ratio = float(bar_area) / float(box_area)
    if bar_area < BAR_MIN_AREA or not (BAR_MIN_RATIO <= bar_ratio <= BAR_MAX_RATIO):
        return False

    bright_bg_ratio = float(np.count_nonzero(box_gray >= BRIGHT_COUNTER_THRESHOLD)) / float(box_area)
    if bright_bg_ratio < BAR_MIN_BRIGHT_BG_RATIO:
        return False

    num_in, in_labels, in_stats, _ = cv2.connectedComponentsWithStats(box_bar, connectivity=8)
    valid_comps = [
        (idx, int(in_stats[idx, cv2.CC_STAT_AREA]))
        for idx in range(1, num_in)
        if int(in_stats[idx, cv2.CC_STAT_AREA]) >= 12
    ]
    if not valid_comps:
        return False

    dom_idx, dom_area = max(valid_comps, key=lambda item: item[1])
    if float(dom_area) / float(bar_area) < BAR_DOMINANT_SHARE_MIN:
        return False

    sig_threshold = max(20, int(bar_area * 0.08))
    if sum(1 for _, area in valid_comps if area >= sig_threshold) > BAR_MAX_SIGNIFICANT_COMPS:
        return False

    dom_mask = (in_labels == dom_idx).astype(np.uint8)
    # Protect white-on-dark outlined lettering and glyphs with interior counters.
    enclosed = enclosed_bright_area(dom_mask, box_gray)
    if enclosed >= max(16, int(dom_area * 0.03)):
        return False

    if component_solidity(dom_mask, dom_area) < BAR_MIN_SOLIDITY:
        return False

    touched_sides, contact_pixels = _count_touched_sides(dom_mask)
    if touched_sides < 2 or contact_pixels < BAR_MIN_BORDER_CONTACT:
        return False

    ext_dark, inside_dark, max_reach = _external_connectivity(
        win_bar, dom_mask, lx1, ly1, lx2, ly2
    )
    min_ext = max(BAR_MIN_EXTERNAL_PIXELS, int(round(inside_dark * BAR_MIN_EXTERNAL_RATIO)))
    min_reach = max(16, int(round(min(bw, bh) * 0.45)))
    return ext_dark >= min_ext and max_reach >= min_reach


def is_continuing_single_stroke_fragment(
    image_rgb: RgbImage,
    rect: PixelRect,
    region_mask: BinaryMask | None = None,
) -> bool:
    """Return True for a tiny box framing 1 solid ink stroke continuing into external lineart."""
    del region_mask
    if image_rgb.ndim != 3 or image_rgb.shape[2] != 3:
        return False
    img_h, img_w = image_rgb.shape[:2]
    bw, bh = rect.width, rect.height
    if bw <= 0 or bh <= 0 or max(bw, bh) > STROKE_MAX_SIDE or bw * bh > STROKE_MAX_AREA:
        return False

    x1, y1 = max(0, rect.x), max(0, rect.y)
    x2, y2 = min(img_w, rect.x + bw), min(img_h, rect.y + bh)
    if x2 <= x1 or y2 <= y1:
        return False

    pad = max(24, max(bw, bh))
    wx1, wy1 = max(0, x1 - pad), max(0, y1 - pad)
    wx2, wy2 = min(img_w, x2 + pad), min(img_h, y2 + pad)

    win_gray = cv2.cvtColor(image_rgb[wy1:wy2, wx1:wx2], cv2.COLOR_RGB2GRAY)
    win_dark = (win_gray < DARK_INK_THRESHOLD).astype(np.uint8)

    lx1, ly1, lx2, ly2 = x1 - wx1, y1 - wy1, x2 - wx1, y2 - wy1
    box_gray = win_gray[ly1:ly2, lx1:lx2]
    box_dark = win_dark[ly1:ly2, lx1:lx2]
    box_area = int(box_gray.size)
    if box_area < STROKE_MIN_BOX_AREA:
        return False

    dark_count = int(np.count_nonzero(box_dark))
    dark_ratio = float(dark_count) / float(box_area)
    if dark_count < STROKE_MIN_DARK_PIXELS or dark_ratio > STROKE_MAX_DARK_RATIO:
        return False

    num_in, in_labels, in_stats, _ = cv2.connectedComponentsWithStats(box_dark, connectivity=8)
    min_sig_area = max(12, int(dark_count * 0.12))
    sig_comps = [
        (idx, int(in_stats[idx, cv2.CC_STAT_AREA]))
        for idx in range(1, num_in)
        if int(in_stats[idx, cv2.CC_STAT_AREA]) >= min_sig_area
    ]
    if len(sig_comps) != 1:
        return False

    dom_idx, dom_area = sig_comps[0]
    if float(dom_area) / float(dark_count) < STROKE_DOMINANT_SHARE_MIN:
        return False

    dom_mask = (in_labels == dom_idx).astype(np.uint8)
    if enclosed_bright_area(dom_mask, box_gray) >= 6:
        return False

    dist = cv2.distanceTransform(dom_mask, cv2.DIST_L2, 3)
    if float(dist.max()) > STROKE_MAX_RADIUS:
        return False

    contours, _ = cv2.findContours(dom_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return False
    (_, (rw, rh), _) = cv2.minAreaRect(max(contours, key=cv2.contourArea))
    long_side = max(float(rw), float(rh))
    short_side = max(min(float(rw), float(rh)), 1.0)
    if long_side / short_side < STROKE_MIN_ELONGATION:
        return False
    if float(dom_area) / max(long_side * short_side, 1.0) < STROKE_MIN_RECT_FILL:
        return False

    touched_sides, _ = _count_touched_sides(dom_mask)
    if touched_sides < 2:
        return False

    ext_dark, inside_dark, max_reach = _external_connectivity(
        win_dark, dom_mask, lx1, ly1, lx2, ly2
    )
    min_ext = max(STROKE_MIN_EXTERNAL_PIXELS, int(round(inside_dark * STROKE_MIN_EXTERNAL_RATIO)))
    return ext_dark >= min_ext and max_reach >= STROKE_MIN_REACH


def is_tiny_eye_or_oval_in_artwork(
    image_rgb: RgbImage,
    rect: PixelRect,
    region_mask: BinaryMask | None = None,
) -> bool:
    """Return True for a tiny near-square box framing an eye/pupil oval in dense manga art."""
    del region_mask
    if image_rgb.ndim != 3 or image_rgb.shape[2] != 3:
        return False
    img_h, img_w = image_rgb.shape[:2]
    bw, bh = rect.width, rect.height
    if (
        bw < EYE_MIN_SIDE
        or bh < EYE_MIN_SIDE
        or max(bw, bh) > EYE_MAX_SIDE
        or bw * bh > EYE_MAX_AREA
    ):
        return False
    aspect = float(bw) / float(bh)
    if not (EYE_MIN_ASPECT <= aspect <= EYE_MAX_ASPECT):
        return False

    x1, y1 = max(0, rect.x), max(0, rect.y)
    x2, y2 = min(img_w, rect.x + bw), min(img_h, rect.y + bh)
    if x2 <= x1 or y2 <= y1:
        return False

    pad = max(24, int(round(max(bw, bh) * 1.1)))
    wx1, wy1 = max(0, x1 - pad), max(0, y1 - pad)
    wx2, wy2 = min(img_w, x2 + pad), min(img_h, y2 + pad)

    win_gray = cv2.cvtColor(image_rgb[wy1:wy2, wx1:wx2], cv2.COLOR_RGB2GRAY)
    lx1, ly1, lx2, ly2 = x1 - wx1, y1 - wy1, x2 - wx1, y2 - wy1
    box_gray = win_gray[ly1:ly2, lx1:lx2]
    box_area = int(box_gray.size)
    if box_area < EYE_MIN_SIDE * EYE_MIN_SIDE:
        return False

    win_dark = (win_gray < EYE_DARK_THRESHOLD).astype(np.uint8)
    box_dark = win_dark[ly1:ly2, lx1:lx2]
    dark_count = int(np.count_nonzero(box_dark))
    dark_ratio = float(dark_count) / float(box_area)
    if dark_count < EYE_MIN_DARK_PIXELS or not (EYE_MIN_DARK_RATIO <= dark_ratio <= EYE_MAX_DARK_RATIO):
        return False

    num_in, in_labels, in_stats, _ = cv2.connectedComponentsWithStats(box_dark, connectivity=8)
    sig_comps = [
        (idx, int(in_stats[idx, cv2.CC_STAT_AREA]))
        for idx in range(1, num_in)
        if int(in_stats[idx, cv2.CC_STAT_AREA]) >= 8
    ]
    if not sig_comps or len(sig_comps) > 2:
        return False

    dom_idx, dom_area = max(sig_comps, key=lambda item: item[1])
    if float(dom_area) / float(dark_count) < EYE_DOMINANT_SHARE_MIN:
        return False

    dom_mask = (in_labels == dom_idx).astype(np.uint8)
    contours, _ = cv2.findContours(dom_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return False
    largest_contour = max(contours, key=cv2.contourArea)
    filled = np.zeros_like(dom_mask)
    cv2.drawContours(filled, [largest_contour], -1, 1, thickness=-1)
    filled_area = int(np.count_nonzero(filled))
    hollow_pixels = filled_area - dom_area
    if hollow_pixels < EYE_MIN_HOLLOW_PIXELS:
        return False
    if component_solidity(filled, filled_area) < EYE_MIN_FILLED_SOLIDITY:
        return False

    # Require surrounding manga artwork (excludes clean white speech bubbles).
    surround_mask = np.ones_like(win_gray, dtype=bool)
    surround_mask[ly1:ly2, lx1:lx2] = False
    surround_pixels = int(np.count_nonzero(surround_mask))
    if surround_pixels < 100:
        return False
    surround_dark_ratio = float(
        np.count_nonzero(win_gray[surround_mask] < EYE_SURROUND_DARK_THRESHOLD)
    ) / float(surround_pixels)
    if surround_dark_ratio < EYE_MIN_CONNECTED_SURROUND_DARK_RATIO:
        return False

    # Require either external dark connectivity (eyelid/lash entering box) or tight dark ring.
    ext_dark, _inside_dark, max_reach = _external_connectivity(
        win_dark, box_dark, lx1, ly1, lx2, ly2
    )
    if ext_dark >= EYE_MIN_EXTERNAL_PIXELS and max_reach >= EYE_MIN_EXTERNAL_REACH:
        return True

    if surround_dark_ratio < EYE_MIN_SURROUND_DARK_RATIO:
        return False

    ring_pad = 4
    rx1, ry1 = max(0, lx1 - ring_pad), max(0, ly1 - ring_pad)
    rx2, ry2 = min(win_gray.shape[1], lx2 + ring_pad), min(win_gray.shape[0], ly2 + ring_pad)
    ring_mask = np.zeros_like(win_gray, dtype=bool)
    ring_mask[ry1:ry2, rx1:rx2] = True
    ring_mask[ly1:ly2, lx1:lx2] = False
    ring_pixels = int(np.count_nonzero(ring_mask))
    if ring_pixels < 20:
        return False
    ring_dark_ratio = float(
        np.count_nonzero(win_gray[ring_mask] < EYE_SURROUND_DARK_THRESHOLD)
    ) / float(ring_pixels)
    return ring_dark_ratio >= EYE_MIN_OUTER_RING_DARK_RATIO


def is_manga_lineart_false_positive(
    image_rgb: RgbImage,
    rect: PixelRect,
    region_mask: BinaryMask | None = None,
) -> bool:
    """Return True when `rect` matches one of the v3 B&W manga artwork false positives."""
    return (
        is_continuing_dark_bar_on_screentone(image_rgb, rect, region_mask)
        or is_continuing_single_stroke_fragment(image_rgb, rect, region_mask)
        or is_tiny_eye_or_oval_in_artwork(image_rgb, rect, region_mask)
    )
