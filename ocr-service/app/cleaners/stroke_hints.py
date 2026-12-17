from __future__ import annotations

import cv2
import numpy as np


def _extract_connected_halo_pixels(
    image_rgb: np.ndarray,
    mask: np.ndarray,
    halo_radius: int,
) -> np.ndarray:
    """Detect soft glows / drop shadows around `mask` relative to the outer background ring.

    Only pixels 8-connected to `mask` inside `halo_radius` whose RGB color deviates clearly
    from the clean outer reference ring are returned, preventing leaks into unrelated art.
    """
    mask_bin = (mask > 0).astype(np.uint8)
    rad = max(2, int(halo_radius))
    inner_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (rad * 2 + 1, rad * 2 + 1))
    outer_r = rad + 6
    outer_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (outer_r * 2 + 1, outer_r * 2 + 1))

    dilated = cv2.dilate(mask_bin, inner_k, iterations=1)
    ring_zone = (dilated > 0) & (mask_bin == 0)
    if not np.any(ring_zone):
        return np.zeros_like(mask)

    num_cc, labels, stats, _ = cv2.connectedComponentsWithStats(dilated, connectivity=8)
    h, w = mask.shape
    halo_out = np.zeros_like(mask)
    pad = outer_r + 2

    for idx in range(1, num_cc):
        bx = int(stats[idx, cv2.CC_STAT_LEFT])
        by = int(stats[idx, cv2.CC_STAT_TOP])
        bw = int(stats[idx, cv2.CC_STAT_WIDTH])
        bh = int(stats[idx, cv2.CC_STAT_HEIGHT])
        x1 = max(0, bx - pad)
        y1 = max(0, by - pad)
        x2 = min(w, bx + bw + pad)
        y2 = min(h, by + bh + pad)

        sub_img = image_rgb[y1:y2, x1:x2]
        sub_mask = mask_bin[y1:y2, x1:x2]
        sub_dilated = (labels[y1:y2, x1:x2] == idx).astype(np.uint8)
        sub_ring = (sub_dilated > 0) & (sub_mask == 0)
        if not np.any(sub_ring):
            continue

        sub_outer = (cv2.dilate(sub_dilated, outer_k, iterations=1) > 0) & (sub_dilated == 0)
        outer_pixels = sub_img[sub_outer]
        if outer_pixels.shape[0] < 16:
            continue

        bg_med = np.median(outer_pixels.astype(np.float32), axis=0)
        bg_dists = np.linalg.norm(outer_pixels.astype(np.float32) - bg_med, axis=1)
        p80_bg = float(np.percentile(bg_dists, 80))
        # Skip highly textured/busy backgrounds where a single median color is unreliable.
        if p80_bg > 42.0:
            continue

        threshold = max(18.0, p80_bg * 1.65)
        ring_dists = np.linalg.norm(sub_img.astype(np.float32) - bg_med, axis=2)
        candidate = ((sub_mask > 0) | (sub_ring & (ring_dists >= threshold))).astype(np.uint8)

        # Keep only halo pixels 8-connected to the original mask so we never jump to nearby art.
        n_cand, cand_labels = cv2.connectedComponents(candidate, connectivity=8)
        if n_cand <= 1:
            continue
        seed_labels = np.unique(cand_labels[sub_mask > 0])
        seed_labels = seed_labels[seed_labels > 0]
        if seed_labels.size == 0:
            continue
        connected = np.isin(cand_labels, seed_labels) & sub_ring
        halo_out[y1:y2, x1:x2][connected] = 255

    return halo_out


def extend_mask_with_stroke_hints(
    image_rgb: np.ndarray,
    mask: np.ndarray,
    dilation_px: int = 5,
) -> np.ndarray:
    """Smartly expands an inpaint mask into high-contrast edges and soft glow/drop-shadow halos.

    This captures anti-aliasing halos, soft outer glows, and drop-shadow artifacts while
    avoiding bleeding into unrelated smooth background artwork or screen tones.
    """
    if not np.any(mask):
        return np.zeros_like(mask)

    rad = max(1, int(dilation_px))
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (rad * 2 + 1, rad * 2 + 1))
    dilated = cv2.dilate(mask, kernel, iterations=1)
    ring_zone = cv2.subtract(dilated, mask)

    if not np.any(ring_zone):
        return mask.copy()

    gray = cv2.cvtColor(image_rgb, cv2.COLOR_RGB2GRAY)
    edges = cv2.Canny(gray, 60, 160)
    edges_dilated = cv2.dilate(edges, np.ones((3, 3), dtype=np.uint8))

    smart_extension = cv2.bitwise_and(ring_zone, edges_dilated)
    halo_extension = _extract_connected_halo_pixels(
        image_rgb,
        mask,
        halo_radius=max(rad + 3, 8),
    )
    combined_mask = cv2.bitwise_or(mask, cv2.bitwise_or(smart_extension, halo_extension))
    return cv2.dilate(combined_mask, np.ones((3, 3), dtype=np.uint8))


def apply_feather_blend(
    repaired_rgb: np.ndarray,
    original_rgb: np.ndarray,
    mask: np.ndarray,
    blur_kernel: tuple[int, int] = (5, 5),
) -> np.ndarray:
    """Performs soft alpha blending at mask boundaries to eliminate visible seam artifacts."""
    if not np.any(mask):
        return original_rgb.copy()

    kx, ky = blur_kernel
    if kx % 2 == 0:
        kx += 1
    if ky % 2 == 0:
        ky += 1

    feathered_alpha = cv2.GaussianBlur(
        mask.astype(np.float32) / 255.0, (kx, ky), 0
    )[..., None]

    composited = (
        repaired_rgb.astype(np.float32) * feathered_alpha
        + original_rgb.astype(np.float32) * (1.0 - feathered_alpha)
    )
    return np.clip(composited, 0, 255).astype(np.uint8)
