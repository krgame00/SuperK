from __future__ import annotations

import cv2
import numpy as np
from numpy.typing import NDArray

from app.schemas import PixelRect

BinaryMask = NDArray[np.uint8]
LabelMap = NDArray[np.int32]

BALLOON_BRIGHT_THRESHOLD = 210
BALLOON_MIN_SIDE = 28
BALLOON_MIN_BRIGHT_AREA = 500
BALLOON_MIN_FILLED_AREA = 600
BALLOON_MAX_BRIGHT_AREA_FRACTION = 0.12
BALLOON_MAX_FILLED_AREA_FRACTION = 0.15
BALLOON_MAX_SIDE_FRACTION = 0.60
BALLOON_MIN_SOLIDITY = 0.72
BALLOON_MIN_SEED_PIXELS = 30
BALLOON_MIN_SEED_FRACTION = 0.08
BALLOON_MIN_NON_TEXT_PIXELS = 200
BALLOON_MIN_LIGHT_FRACTION = 0.90
BALLOON_MIN_WHITE_MARGIN = 0.25
BALLOON_BORDER_DARK_THRESHOLD = 175
BALLOON_MIN_DARK_BORDER_FRACTION = 0.72
BALLOON_MAX_RING_SEED_FRACTION = 0.65
BALLOON_GLYPH_DARK_THRESHOLD = 160
BALLOON_MIN_DARK_GLYPH_PIXELS = 40
BALLOON_MIN_DARK_GLYPH_COMPONENTS = 2


def detect_closed_light_balloons(
    image_rgb: np.ndarray,
    text_prob: np.ndarray,
) -> tuple[LabelMap, BinaryMask]:
    """Locate closed white/light speech balloons and their outer dark ink walls.

    Returns ``(balloon_map, wall_mask)`` where ``balloon_map`` assigns a positive
    integer ID to every pixel inside a validated closed balloon interior, and
    ``wall_mask`` marks the dark border pixels immediately surrounding those
    balloons so downstream glyph completion and grouping never cross them.
    """
    if (
        image_rgb.ndim != 3
        or image_rgb.shape[2] != 3
        or text_prob.shape[:2] != image_rgb.shape[:2]
    ):
        shape = image_rgb.shape[:2]
        return np.zeros(shape, dtype=np.int32), np.zeros(shape, dtype=np.uint8)

    gray = cv2.cvtColor(image_rgb, cv2.COLOR_RGB2GRAY)
    h, w = gray.shape
    img_area = h * w
    bright = (gray >= BALLOON_BRIGHT_THRESHOLD).astype(np.uint8) * 255
    num_cc, labels, stats, _ = cv2.connectedComponentsWithStats(bright, connectivity=4)

    text_seed = text_prob >= 0.25
    text_core = text_prob >= 0.35
    text_seed_dil = (
        cv2.dilate(text_seed.astype(np.uint8) * 255, np.ones((7, 7), np.uint8)) > 0
    )
    erode_kernel = np.ones((5, 5), np.uint8)
    ring_kernel = np.ones((5, 5), np.uint8)

    balloon_map = np.zeros((h, w), dtype=np.int32)
    wall_mask = np.zeros((h, w), dtype=np.uint8)
    next_id = 1
    max_bright_area = img_area * BALLOON_MAX_BRIGHT_AREA_FRACTION
    max_filled_area = img_area * BALLOON_MAX_FILLED_AREA_FRACTION
    max_bw = w * BALLOON_MAX_SIDE_FRACTION
    max_bh = h * BALLOON_MAX_SIDE_FRACTION

    for cid in range(1, num_cc):
        x = int(stats[cid, cv2.CC_STAT_LEFT])
        y = int(stats[cid, cv2.CC_STAT_TOP])
        bw = int(stats[cid, cv2.CC_STAT_WIDTH])
        bh = int(stats[cid, cv2.CC_STAT_HEIGHT])
        area = int(stats[cid, cv2.CC_STAT_AREA])

        if x <= 1 or y <= 1 or x + bw >= w - 1 or y + bh >= h - 1:
            continue
        if bw < BALLOON_MIN_SIDE or bh < BALLOON_MIN_SIDE or area < BALLOON_MIN_BRIGHT_AREA:
            continue
        if area > max_bright_area or bw > max_bw or bh > max_bh:
            continue

        sub = (labels[y : y + bh, x : x + bw] == cid).astype(np.uint8) * 255
        cnts, _ = cv2.findContours(sub, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not cnts:
            continue
        outer = max(cnts, key=cv2.contourArea)
        filled = np.zeros_like(sub)
        cv2.drawContours(filled, [outer], -1, 255, cv2.FILLED)
        filled_area = int(np.count_nonzero(filled))
        if filled_area < BALLOON_MIN_FILLED_AREA or filled_area > max_filled_area:
            continue
        hull_area = cv2.contourArea(cv2.convexHull(outer))
        if filled_area / max(hull_area, 1.0) < BALLOON_MIN_SOLIDITY:
            continue

        sub_seed = text_seed[y : y + bh, x : x + bw]
        seed_in = int(np.count_nonzero((filled > 0) & sub_seed))
        if seed_in < BALLOON_MIN_SEED_PIXELS or (seed_in / filled_area) < BALLOON_MIN_SEED_FRACTION:
            continue

        sub_gray = gray[y : y + bh, x : x + bw]
        sub_seed_dil = text_seed_dil[y : y + bh, x : x + bw]
        non_text_in = sub_gray[(filled > 0) & ~sub_seed_dil]
        if (
            non_text_in.size < BALLOON_MIN_NON_TEXT_PIXELS
            or (non_text_in.size / filled_area) < BALLOON_MIN_WHITE_MARGIN
        ):
            continue
        if float(np.count_nonzero(non_text_in >= 200)) / non_text_in.size < BALLOON_MIN_LIGHT_FRACTION:
            continue

        # Require genuine dark glyph ink strictly inside the interior so hollow
        # white-outlined SFX letters are never misidentified as speech balloons.
        inner = cv2.erode(filled, erode_kernel) > 0
        inner_dark = inner & (sub_gray < BALLOON_GLYPH_DARK_THRESHOLD)
        if int(np.count_nonzero(inner_dark & sub_seed)) < BALLOON_MIN_DARK_GLYPH_PIXELS:
            continue
        n_g, _, g_stats, _ = cv2.connectedComponentsWithStats(
            inner_dark.astype(np.uint8),
            connectivity=8,
        )
        glyph_ccs = sum(
            1 for i in range(1, n_g) if int(g_stats[i, cv2.CC_STAT_AREA]) >= 4
        )
        if glyph_ccs < BALLOON_MIN_DARK_GLYPH_COMPONENTS:
            continue

        pad = 4
        py1, px1 = max(0, y - pad), max(0, x - pad)
        py2, px2 = min(h, y + bh + pad), min(w, x + bw + pad)
        pad_filled = np.zeros((py2 - py1, px2 - px1), dtype=np.uint8)
        pad_filled[y - py1 : y - py1 + bh, x - px1 : x - px1 + bw] = filled
        ring_mask = (cv2.dilate(pad_filled, ring_kernel) & ~pad_filled) > 0
        ring_size = int(np.count_nonzero(ring_mask))
        if ring_size == 0:
            continue
        ring_gray = gray[py1:py2, px1:px2][ring_mask]
        if (
            float(np.count_nonzero(ring_gray < BALLOON_BORDER_DARK_THRESHOLD)) / ring_size
            < BALLOON_MIN_DARK_BORDER_FRACTION
        ):
            continue
        ring_core = text_core[py1:py2, px1:px2][ring_mask]
        if float(np.count_nonzero(ring_core)) / ring_size >= BALLOON_MAX_RING_SEED_FRACTION:
            continue

        bid = next_id
        next_id += 1
        balloon_map[y : y + bh, x : x + bw][filled > 0] = bid
        border_ink = ring_mask & (gray[py1:py2, px1:px2] < BALLOON_BORDER_DARK_THRESHOLD)
        wall_mask[py1:py2, px1:px2][border_ink] = 255

    return balloon_map, wall_mask


def dominant_balloon_id(
    balloon_map: LabelMap | None,
    rect_or_xyxy: PixelRect | tuple[int, int, int, int],
    mask: np.ndarray | None = None,
) -> int:
    """Return the dominant closed-balloon ID inside a rect/mask, or 0 if exterior."""
    if balloon_map is None or balloon_map.size == 0:
        return 0
    h, w = balloon_map.shape[:2]
    if isinstance(rect_or_xyxy, PixelRect):
        rx1, ry1 = rect_or_xyxy.x, rect_or_xyxy.y
        rx2, ry2 = rx1 + rect_or_xyxy.width, ry1 + rect_or_xyxy.height
    else:
        rx1, ry1, rx2, ry2 = rect_or_xyxy
    x1, y1 = max(0, int(rx1)), max(0, int(ry1))
    x2, y2 = min(w, int(rx2)), min(h, int(ry2))
    if x2 <= x1 or y2 <= y1:
        return 0

    sub_b = balloon_map[y1:y2, x1:x2]
    vals = sub_b.ravel()
    if mask is not None:
        if mask.shape == balloon_map.shape:
            sub_m = mask[y1:y2, x1:x2] > 0
            if np.any(sub_m):
                vals = sub_b[sub_m]
        elif mask.shape == sub_b.shape:
            sub_m = mask > 0
            if np.any(sub_m):
                vals = sub_b[sub_m]

    if vals.size == 0:
        return 0
    pos = vals[vals > 0]
    if pos.size == 0 or pos.size * 2 < vals.size:
        return 0
    unique_ids, counts = np.unique(pos, return_counts=True)
    return int(unique_ids[int(np.argmax(counts))])
