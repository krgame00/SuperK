from __future__ import annotations

import cv2
import numpy as np

from app.schemas import PixelRect

RgbImage = np.ndarray
BinaryMask = np.ndarray

# Thresholds tuned to reject solid black manga artwork silhouettes fused into
# larger background structures (e.g. utility-pole insulators on crossarms,
# hair tufts, lampposts) while preserving real black text, single glyphs, and
# white-on-dark outlined lettering.
DARK_INK_THRESHOLD = 95
BRIGHT_COUNTER_THRESHOLD = 150
MAX_SILHOUETTE_SIDE = 220
MAX_SILHOUETTE_AREA = 25_000
MIN_INSIDE_DARK_AREA = 40
MAX_INSIDE_DARK_RATIO = 0.90
MIN_INSIDE_BRIGHT_RATIO = 0.08
MIN_COMPONENT_AREA = 12
DOMINANT_SHARE_MIN = 0.72
MAX_SIGNIFICANT_COMPONENTS = 2
MIN_SILHOUETTE_SOLIDITY = 0.55
MIN_BORDER_CONTACT_PIXELS = 4
MIN_EXTERNAL_DARK_PIXELS = 200
MIN_EXTERNAL_DARK_RATIO = 1.5
MAX_ENCLOSED_BRIGHT_RATIO = 0.03
MIN_ENCLOSED_BRIGHT_PIXELS = 16


def _enclosed_bright_area(dom_mask: np.ndarray, box_gray: np.ndarray) -> int:
    """Count bright pixels enclosed inside the dominant dark component (glyph counters)."""
    padded = np.pad(dom_mask, 1, mode="constant", constant_values=0)
    inv = (padded == 0).astype(np.uint8)
    num_bg, bg_labels = cv2.connectedComponents(inv, connectivity=4)
    if num_bg <= 2:
        # Only 1 background component (the exterior connected to the 1px border) -> no holes.
        return 0
    exterior_label = bg_labels[0, 0]
    holes = (inv > 0) & (bg_labels != exterior_label)
    holes_inner = holes[1:-1, 1:-1]
    return int(np.count_nonzero(holes_inner & (box_gray >= BRIGHT_COUNTER_THRESHOLD)))


def _component_solidity(dom_mask: np.ndarray, area: int) -> float:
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


def is_connected_artwork_silhouette(
    image_rgb: RgbImage,
    rect: PixelRect,
    region_mask: BinaryMask | None = None,
) -> bool:
    """Return True when `rect` frames a solid dark artwork silhouette fused to external art.

    All conditions must hold simultaneously:
    1. Compact candidate size (excludes multi-line dialogue blocks / large banners).
    2. Dark ink inside `rect` is dominated by a single chunky solid blob (no multi-glyph layout).
    3. Dominant dark blob has no bright enclosed counters (exempts white-on-dark outlined text
       and letters with holes like 口/日/爱/A/O/B) and has high convex solidity.
    4. Dominant dark blob touches the box edge and is 8-connected to a substantially larger
       external dark artwork structure extending well outside `rect` (exempts all isolated
       black text on white sky or inside speech balloons).
    """
    if image_rgb.ndim != 3 or image_rgb.shape[2] != 3:
        return False
    img_h, img_w = image_rgb.shape[:2]
    bw, bh = rect.width, rect.height
    if bw <= 0 or bh <= 0 or max(bw, bh) > MAX_SILHOUETTE_SIDE or bw * bh > MAX_SILHOUETTE_AREA:
        return False

    x1 = max(0, rect.x)
    y1 = max(0, rect.y)
    x2 = min(img_w, rect.x + bw)
    y2 = min(img_h, rect.y + bh)
    if x2 <= x1 or y2 <= y1:
        return False

    pad = max(32, int(round(max(bw, bh) * 0.8)))
    wx1 = max(0, x1 - pad)
    wy1 = max(0, y1 - pad)
    wx2 = min(img_w, x2 + pad)
    wy2 = min(img_h, y2 + pad)

    win_gray = cv2.cvtColor(image_rgb[wy1:wy2, wx1:wx2], cv2.COLOR_RGB2GRAY)
    win_dark = (win_gray < DARK_INK_THRESHOLD).astype(np.uint8)

    lx1, ly1 = x1 - wx1, y1 - wy1
    lx2, ly2 = x2 - wx1, y2 - wy1
    box_gray = win_gray[ly1:ly2, lx1:lx2]
    box_dark = win_dark[ly1:ly2, lx1:lx2]

    if region_mask is not None:
        local_mask = region_mask[y1:y2, x1:x2] > 0
        if np.any(local_mask):
            # If the refined foreground mask itself contains substantial bright interior
            # pixels (e.g. white text over dark art), it is not a solid dark silhouette.
            mask_pixels = int(np.count_nonzero(local_mask))
            bright_in_mask = int(np.count_nonzero(local_mask & (box_gray >= BRIGHT_COUNTER_THRESHOLD)))
            if bright_in_mask >= max(MIN_ENCLOSED_BRIGHT_PIXELS, int(mask_pixels * 0.12)):
                return False

    inside_dark_area = int(np.count_nonzero(box_dark))
    if inside_dark_area < MIN_INSIDE_DARK_AREA:
        return False
    box_area = int(box_dark.size)
    if box_area <= 0 or float(inside_dark_area) / float(box_area) > MAX_INSIDE_DARK_RATIO:
        return False
    bright_bg_pixels = int(np.count_nonzero(box_gray >= BRIGHT_COUNTER_THRESHOLD))
    if bright_bg_pixels < max(MIN_ENCLOSED_BRIGHT_PIXELS, int(box_area * MIN_INSIDE_BRIGHT_RATIO)):
        return False

    num_in, in_labels, in_stats, _ = cv2.connectedComponentsWithStats(box_dark, connectivity=8)
    valid_comps: list[tuple[int, int]] = []
    for idx in range(1, num_in):
        area = int(in_stats[idx, cv2.CC_STAT_AREA])
        if area >= MIN_COMPONENT_AREA:
            valid_comps.append((idx, area))
    if not valid_comps:
        return False

    dom_idx, dom_area = max(valid_comps, key=lambda item: item[1])
    if float(dom_area) / float(inside_dark_area) < DOMINANT_SHARE_MIN:
        return False

    sig_threshold = max(20, int(inside_dark_area * 0.08))
    significant_comps = sum(1 for _, area in valid_comps if area >= sig_threshold)
    if significant_comps > MAX_SIGNIFICANT_COMPONENTS:
        return False

    dom_mask = (in_labels == dom_idx).astype(np.uint8)

    # Reject if the dominant dark blob encloses bright glyph counters/strokes.
    enclosed_bright = _enclosed_bright_area(dom_mask, box_gray)
    if enclosed_bright >= max(MIN_ENCLOSED_BRIGHT_PIXELS, int(dom_area * MAX_ENCLOSED_BRIGHT_RATIO)):
        return False

    # Reject thin-stroke single characters that have low convex solidity.
    if _component_solidity(dom_mask, dom_area) < MIN_SILHOUETTE_SOLIDITY:
        return False

    # Require direct border contact where the silhouette connects out of the box.
    border_mask = np.zeros_like(dom_mask, dtype=bool)
    border_mask[0, :] = True
    border_mask[-1, :] = True
    border_mask[:, 0] = True
    border_mask[:, -1] = True
    if int(np.count_nonzero((dom_mask > 0) & border_mask)) < MIN_BORDER_CONTACT_PIXELS:
        return False

    # Check 8-connectivity to a much larger external dark structure in the padded window.
    num_win, win_labels, win_stats, _ = cv2.connectedComponentsWithStats(win_dark, connectivity=8)
    if num_win <= 1:
        return False

    box_win_labels = win_labels[ly1:ly2, lx1:lx2]
    touched_labels = np.unique(box_win_labels[dom_mask > 0])
    touched_labels = touched_labels[touched_labels > 0]
    if touched_labels.size == 0:
        return False

    total_connected_dark = 0
    inside_connected_dark = 0
    max_reach = 0
    for lbl in touched_labels:
        total_connected_dark += int(win_stats[lbl, cv2.CC_STAT_AREA])
        inside_connected_dark += int(np.count_nonzero(box_win_labels == lbl))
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

    external_connected_dark = total_connected_dark - inside_connected_dark
    min_required_external = max(
        MIN_EXTERNAL_DARK_PIXELS,
        int(round(inside_connected_dark * MIN_EXTERNAL_DARK_RATIO)),
    )
    min_required_reach = max(16, int(round(min(bw, bh) * 0.45)))

    return external_connected_dark >= min_required_external and max_reach >= min_required_reach
