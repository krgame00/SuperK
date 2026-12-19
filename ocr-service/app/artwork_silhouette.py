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


# Thresholds tuned to reject unoutlined white/bright specular highlights on flat
# light-to-mid pastel artwork (e.g. anime hair shine, eye glints) while keeping
# white text on dark backgrounds, dark-outlined white lettering, black text, and
# colored SFX.
SPECULAR_BRIGHT_THRESHOLD = 235
SPECULAR_MAX_SIDE = 280
SPECULAR_MAX_AREA = 50_000
SPECULAR_MIN_BRIGHT_RATIO = 0.02
SPECULAR_MAX_BRIGHT_RATIO = 0.55
SPECULAR_MAX_DARK_RATIO = 0.08
SPECULAR_MIN_BG_MEDIAN = 135.0
SPECULAR_MAX_BG_MEDIAN = 230.0
SPECULAR_MAX_CONTRAST = 115.0
SPECULAR_MAX_BG_TRIMMED_STD = 28.0
SPECULAR_RING_DARK_THRESHOLD = 110
SPECULAR_MAX_RING_DARK_RATIO = 0.12
SPECULAR_MAX_RING_DROP = 28.0


def _select_specular_ring_target(bright: np.ndarray) -> np.ndarray:
    """Exclude border-touching exterior white canvas when interior highlight blobs exist."""
    bh, bw = bright.shape
    num_cc, labels, stats, _ = cv2.connectedComponentsWithStats(bright.astype(np.uint8), connectivity=8)
    if num_cc <= 2:
        return bright

    interior = np.zeros_like(bright, dtype=bool)
    non_corner = np.zeros_like(bright, dtype=bool)
    has_border = False
    for idx in range(1, num_cc):
        area = int(stats[idx, cv2.CC_STAT_AREA])
        if area < 6:
            continue
        x = int(stats[idx, cv2.CC_STAT_LEFT])
        y = int(stats[idx, cv2.CC_STAT_TOP])
        cw = int(stats[idx, cv2.CC_STAT_WIDTH])
        ch = int(stats[idx, cv2.CC_STAT_HEIGHT])
        touches = int(x == 0) + int(y == 0) + int(x + cw >= bw) + int(y + ch >= bh)
        comp_mask = labels == idx
        if touches == 0:
            interior |= comp_mask
        else:
            has_border = True
        if touches < 2:
            non_corner |= comp_mask

    if has_border and int(np.count_nonzero(interior)) >= 12:
        return interior
    if has_border and int(np.count_nonzero(non_corner)) >= 12:
        return non_corner
    return bright


def is_unoutlined_specular_highlight(
    image_rgb: RgbImage,
    rect: PixelRect,
    region_mask: BinaryMask | None = None,
) -> bool:
    """Return True when `rect` frames unoutlined white specular highlights on flat pastel art."""
    if image_rgb.ndim != 3 or image_rgb.shape[2] != 3:
        return False
    img_h, img_w = image_rgb.shape[:2]
    bw, bh = rect.width, rect.height
    if bw <= 0 or bh <= 0 or max(bw, bh) > SPECULAR_MAX_SIDE or bw * bh > SPECULAR_MAX_AREA:
        return False

    x1 = max(0, rect.x)
    y1 = max(0, rect.y)
    x2 = min(img_w, rect.x + bw)
    y2 = min(img_h, rect.y + bh)
    if x2 <= x1 or y2 <= y1:
        return False

    box_gray = cv2.cvtColor(image_rgb[y1:y2, x1:x2], cv2.COLOR_RGB2GRAY)
    box_area = int(box_gray.size)
    if box_area < 64:
        return False

    if region_mask is not None:
        local_mask = region_mask[y1:y2, x1:x2] > 0
        if np.any(local_mask) and float(np.mean(box_gray[local_mask])) < 200.0:
            return False

    bright = box_gray >= SPECULAR_BRIGHT_THRESHOLD
    bright_count = int(np.count_nonzero(bright))
    bright_ratio = float(bright_count) / float(box_area)
    if not (SPECULAR_MIN_BRIGHT_RATIO <= bright_ratio <= SPECULAR_MAX_BRIGHT_RATIO):
        return False

    dark_ratio = float(np.count_nonzero(box_gray < DARK_INK_THRESHOLD)) / float(box_area)
    if dark_ratio > SPECULAR_MAX_DARK_RATIO:
        return False

    bg = box_gray[~bright]
    if bg.size < 20:
        return False
    p10, p90 = np.percentile(bg, [10, 90])
    trimmed = bg[(bg >= p10) & (bg <= p90)]
    bg_med = float(np.median(bg))
    bg_tstd = float(np.std(trimmed)) if trimmed.size else float(np.std(bg))
    bright_med = float(np.median(box_gray[bright]))

    if not (SPECULAR_MIN_BG_MEDIAN <= bg_med <= SPECULAR_MAX_BG_MEDIAN):
        return False
    if (bright_med - bg_med) > SPECULAR_MAX_CONTRAST:
        return False
    if bg_tstd > SPECULAR_MAX_BG_TRIMMED_STD:
        return False

    ring_target = _select_specular_ring_target(bright)
    ring_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    ring = (cv2.dilate(ring_target.astype(np.uint8), ring_kernel) > 0) & (~bright)
    ring_vals = box_gray[ring]
    if ring_vals.size < 10:
        return False
    ring_dark_ratio = float(np.count_nonzero(ring_vals < SPECULAR_RING_DARK_THRESHOLD)) / float(
        ring_vals.size
    )
    ring_p15 = float(np.percentile(ring_vals, 15))
    return ring_dark_ratio <= SPECULAR_MAX_RING_DARK_RATIO and (bg_med - ring_p15) <= SPECULAR_MAX_RING_DROP


# Thresholds for tiny thin curved hair/eyebrow lineart fragments on colored/skin art.
THIN_LINE_MAX_SIDE = 96
THIN_LINE_MAX_AREA = 6_400
THIN_LINE_MAX_DARK_RATIO = 0.08
THIN_LINE_MAX_STROKE_RADIUS = 2.2
THIN_LINE_MAX_COMPONENTS = 2
THIN_LINE_MAX_BG_MEDIAN = 232.0
THIN_LINE_MIN_SKIN_RATIO = 0.25


def is_thin_artwork_linework(
    image_rgb: RgbImage,
    rect: PixelRect,
    region_mask: BinaryMask | None = None,
) -> bool:
    """Return True for small boxes framing 1-2 hair-thin dark lines continuing out on art/skin."""
    del region_mask
    if image_rgb.ndim != 3 or image_rgb.shape[2] != 3:
        return False
    img_h, img_w = image_rgb.shape[:2]
    bw, bh = rect.width, rect.height
    if bw <= 0 or bh <= 0 or max(bw, bh) > THIN_LINE_MAX_SIDE or bw * bh > THIN_LINE_MAX_AREA:
        return False

    x1 = max(0, rect.x)
    y1 = max(0, rect.y)
    x2 = min(img_w, rect.x + bw)
    y2 = min(img_h, rect.y + bh)
    if x2 <= x1 or y2 <= y1:
        return False

    crop = image_rgb[y1:y2, x1:x2]
    box_gray = cv2.cvtColor(crop, cv2.COLOR_RGB2GRAY)
    box_area = int(box_gray.size)
    if box_area < 16:
        return False

    box_dark = (box_gray < DARK_INK_THRESHOLD).astype(np.uint8)
    dark_count = int(np.count_nonzero(box_dark))
    dark_ratio = float(dark_count) / float(box_area)

    # Micro-box (<= 40x40, down to 4x4) containing a single 1px diagonal/straight hairline crossing
    # edges (e.g. anti-aliased shirt fold on white fabric or hair strand on flat beige hair).
    if max(bw, bh) <= 40 and bw * bh <= 1400:
        micro_bg_med = float(np.median(box_gray))
        if micro_bg_med >= 150.0:
            ink_thresh = min(160, max(DARK_INK_THRESHOLD, int(micro_bg_med - 45.0)))
            micro_ink = (box_gray < ink_thresh).astype(np.uint8)
        else:
            micro_ink = box_dark
        micro_count = int(np.count_nonzero(micro_ink))
        micro_ratio = float(micro_count) / float(box_area)
        max_micro_ratio = 0.42 if max(bw, bh) <= 14 else 0.24
        if micro_count >= 3 and micro_ratio <= max_micro_ratio:
            ink_rgb = crop[micro_ink > 0]
            chroma_spread = float(np.median(np.max(ink_rgb, axis=1) - np.min(ink_rgb, axis=1)))
            micro_dist = cv2.distanceTransform(micro_ink, cv2.DIST_L2, 3)
            if chroma_spread <= 30.0 and float(micro_dist.max()) <= 1.8:
                bridge_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3))
                micro_bridged = cv2.dilate(micro_ink, bridge_kernel)
                n_micro, _m_lbl, m_stats, _ = cv2.connectedComponentsWithStats(micro_bridged, connectivity=8)
                micro_comps = [idx for idx in range(1, n_micro) if int(m_stats[idx, cv2.CC_STAT_AREA]) >= 4]
                if len(micro_comps) == 1:
                    touched_sides = sum(
                        1
                        for side in (
                            np.any(micro_bridged[0, :] > 0),
                            np.any(micro_bridged[-1, :] > 0),
                            np.any(micro_bridged[:, 0] > 0),
                            np.any(micro_bridged[:, -1] > 0),
                        )
                        if side
                    )
                    if touched_sides >= 2:
                        return True

    if box_area < 64 or dark_count < 8 or dark_ratio > THIN_LINE_MAX_DARK_RATIO:
        return False

    bg = box_gray[box_dark == 0]
    if bg.size < 20:
        return False
    bg_med = float(np.median(bg))
    crop_ycrcb = cv2.cvtColor(crop, cv2.COLOR_RGB2YCrCb)
    cr = crop_ycrcb[:, :, 1]
    cb = crop_ycrcb[:, :, 2]
    skin_ratio = float(
        np.count_nonzero((cr >= 135) & (cr <= 170) & (cb >= 85) & (cb <= 125))
    ) / float(box_area)
    # Never filter text inside white speech bubbles unless clearly on anime skin.
    if bg_med >= THIN_LINE_MAX_BG_MEDIAN and skin_ratio < THIN_LINE_MIN_SKIN_RATIO:
        return False

    dist = cv2.distanceTransform(box_dark, cv2.DIST_L2, 3)
    if float(dist.max()) > THIN_LINE_MAX_STROKE_RADIUS:
        return False

    num_cc, _labels, stats, _ = cv2.connectedComponentsWithStats(box_dark, connectivity=8)
    significant = [
        idx for idx in range(1, num_cc) if int(stats[idx, cv2.CC_STAT_AREA]) >= 6
    ]
    if not significant or len(significant) > THIN_LINE_MAX_COMPONENTS:
        return False

    # Require the thin linework to touch the box edge (continuing into external hair/eyebrow).
    border_mask = np.zeros_like(box_dark, dtype=bool)
    border_mask[0, :] = True
    border_mask[-1, :] = True
    border_mask[:, 0] = True
    border_mask[:, -1] = True
    return int(np.count_nonzero((box_dark > 0) & border_mask)) >= 2


# Thresholds for tiny low-contrast anti-aliased hair/shading patches on flat mid-tone artwork.
FLAT_ART_MAX_SIDE = 80
FLAT_ART_MAX_AREA = 4_800
FLAT_ART_MAX_DARK_RATIO = 0.03
FLAT_ART_MAX_BRIGHT_RATIO = 0.18
FLAT_ART_MIN_BG_MEDIAN = 110.0
FLAT_ART_MAX_BG_MEDIAN = 230.0
FLAT_ART_MAX_TRIMMED_STD = 20.0
FLAT_ART_MAX_LUMA_SPAN = 70.0
FLAT_ART_MAX_CHROMA_SPAN = 35.0


def is_low_contrast_flat_artwork(
    image_rgb: RgbImage,
    rect: PixelRect,
    region_mask: BinaryMask | None = None,
) -> bool:
    """Return True for small boxes on flat mid-tone art with negligible dark, outlined, or colored ink."""
    del region_mask
    if image_rgb.ndim != 3 or image_rgb.shape[2] != 3:
        return False
    img_h, img_w = image_rgb.shape[:2]
    bw, bh = rect.width, rect.height
    if bw <= 0 or bh <= 0 or max(bw, bh) > FLAT_ART_MAX_SIDE or bw * bh > FLAT_ART_MAX_AREA:
        return False

    x1 = max(0, rect.x)
    y1 = max(0, rect.y)
    x2 = min(img_w, rect.x + bw)
    y2 = min(img_h, rect.y + bh)
    if x2 <= x1 or y2 <= y1:
        return False

    crop = image_rgb[y1:y2, x1:x2]
    box_gray = cv2.cvtColor(crop, cv2.COLOR_RGB2GRAY)
    box_area = int(box_gray.size)
    if box_area < 64:
        return False

    dark_ratio = float(np.count_nonzero(box_gray < DARK_INK_THRESHOLD)) / float(box_area)
    if dark_ratio >= FLAT_ART_MAX_DARK_RATIO:
        return False

    bright = box_gray >= SPECULAR_BRIGHT_THRESHOLD
    bright_count = int(np.count_nonzero(bright))
    bright_ratio = float(bright_count) / float(box_area)
    if bright_ratio > FLAT_ART_MAX_BRIGHT_RATIO:
        return False

    if bright_count > 0:
        ring_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        ring = (cv2.dilate(bright.astype(np.uint8), ring_kernel) > 0) & (~bright)
        ring_vals = box_gray[ring]
        if ring_vals.size >= 4:
            ring_dark_ratio = float(np.count_nonzero(ring_vals < SPECULAR_RING_DARK_THRESHOLD)) / float(
                ring_vals.size
            )
            if ring_dark_ratio > SPECULAR_MAX_RING_DARK_RATIO:
                return False

    bg = box_gray[~bright]
    if bg.size < 20:
        return False
    p5, p10, p50, p90, p95 = np.percentile(bg, [5, 10, 50, 90, 95])
    if not (FLAT_ART_MIN_BG_MEDIAN <= float(p50) <= FLAT_ART_MAX_BG_MEDIAN):
        return False
    if float(p95 - p5) > FLAT_ART_MAX_LUMA_SPAN:
        return False

    trimmed = bg[(bg >= p10) & (bg <= p90)]
    bg_tstd = float(np.std(trimmed)) if trimmed.size else float(np.std(bg))
    if bg_tstd > FLAT_ART_MAX_TRIMMED_STD:
        return False

    channel_spread = np.max(crop, axis=2).astype(np.int16) - np.min(crop, axis=2).astype(np.int16)
    c_p5, c_p95 = np.percentile(channel_spread, [5, 95])
    return float(c_p95 - c_p5) <= FLAT_ART_MAX_CHROMA_SPAN


def is_non_text_mask_component(
    image_rgb: RgbImage,
    rect: PixelRect,
    comp_mask: BinaryMask,
) -> bool:
    """Return True when a refined mask component sits on plain skin/chin/hair art with no real text ink."""
    if image_rgb.ndim != 3 or image_rgb.shape[2] != 3:
        return False
    if is_non_text_artwork_region(image_rgb, rect):
        return True

    bw, bh = rect.width, rect.height
    if bw <= 0 or bh <= 0 or max(bw, bh) > 260 or bw * bh > 36_000:
        return False

    img_h, img_w = image_rgb.shape[:2]
    pad = 8
    x1 = max(0, rect.x - pad)
    y1 = max(0, rect.y - pad)
    x2 = min(img_w, rect.x + bw + pad)
    y2 = min(img_h, rect.y + bh + pad)
    if x2 <= x1 or y2 <= y1:
        return False

    crop = image_rgb[y1:y2, x1:x2]
    if comp_mask.shape == (img_h, img_w):
        local_mask = comp_mask[y1:y2, x1:x2] > 0
    else:
        local_mask = np.zeros((y2 - y1, x2 - x1), dtype=bool)
        ox = rect.x - x1
        oy = rect.y - y1
        mh, mw = comp_mask.shape[:2]
        local_mask[oy : oy + mh, ox : ox + mw] = comp_mask > 0
    comp_count = int(np.count_nonzero(local_mask))
    if comp_count < 24:
        return False

    crop_gray = cv2.cvtColor(crop, cv2.COLOR_RGB2GRAY)
    comp_gray = crop_gray[local_mask]
    dark_ratio = float(np.count_nonzero(comp_gray < DARK_INK_THRESHOLD)) / float(comp_count)
    if dark_ratio >= 0.10:
        return False

    comp_rgb = crop[local_mask]
    comp_spread = np.max(comp_rgb, axis=1).astype(np.int16) - np.min(comp_rgb, axis=1).astype(np.int16)
    if float(np.percentile(comp_spread, 75)) > 55.0:
        return False

    bg_vals = crop_gray[~local_mask]
    if bg_vals.size < 20:
        return False
    bg_med = float(np.median(bg_vals))
    comp_med = float(np.median(comp_gray))
    if bg_med < 165.0 or abs(comp_med - bg_med) > 45.0:
        return False

    crop_ycrcb = cv2.cvtColor(crop, cv2.COLOR_RGB2YCrCb)
    cr = crop_ycrcb[:, :, 1]
    cb = crop_ycrcb[:, :, 2]
    r_ch = crop[:, :, 0].astype(np.int16)
    g_ch = crop[:, :, 1].astype(np.int16)
    b_ch = crop[:, :, 2].astype(np.int16)
    pale_skin = (crop_gray >= 200) & (r_ch > g_ch) & (g_ch >= b_ch) & ((r_ch - b_ch) >= 5) & ((r_ch - b_ch) <= 60)
    skin_pixels = ((cr >= 131) & (cr <= 170) & (cb >= 85) & (cb <= 128)) | pale_skin
    skin_ratio = float(np.count_nonzero(skin_pixels)) / float(crop_gray.size)
    return skin_ratio >= 0.30


def is_non_text_artwork_region(
    image_rgb: RgbImage,
    rect: PixelRect,
    region_mask: BinaryMask | None = None,
) -> bool:
    """Return True when `rect` matches a verified non-text artwork false-positive pattern."""
    return (
        is_connected_artwork_silhouette(image_rgb, rect, region_mask)
        or is_unoutlined_specular_highlight(image_rgb, rect, region_mask)
        or is_thin_artwork_linework(image_rgb, rect, region_mask)
        or is_low_contrast_flat_artwork(image_rgb, rect, region_mask)
    )
