from __future__ import annotations

import cv2
import numpy as np

from app.mask_refiner import BinaryMask

# Typeset dialogue strokes measure up to 0.41 irregularity on real pages
# (vertical disclaimer 0.405, hand-set balloon 0.351) while every SFX-like
# region in the measured corpus at that backing quality sits above 0.42.
BUBBLE_REGULARITY_CEILING = 0.42
BACKING_STD_NORMALIZER = 96.0
# Relaxed balloon rescue behind the strict pass: oval balloons fill ~pi/4 of
# their bounding rect (under the 1.10x area bar) and open balloons reach the
# crop edge on white panels. Measured over 11 real pages: rescued interiors
# sit at uniformity >= 0.85 while every SFX region stays <= 0.79; irregularity
# reuses BUBBLE_REGULARITY_CEILING above.
RELAXED_BALLOON_THRESHOLDS = (200, 215, 220)
RELAXED_BALLOON_MIN_COVER = 0.85
RELAXED_BALLOON_MIN_UNIFORMITY = 0.85
RELAXED_BALLOON_MIN_LIGHT = 0.70
MIN_BALLOON_INTERIOR_PIXELS = 400

# Dark translucent caption pills and banners (white outlined text on a dark
# gray backing) often touch dark background poles or screentone lines that
# merge under `gray < 180`, so `_backing_shape_scores` misses them. These
# gates isolate a bounded, convex, local-tone backing contrasting against its
# outer ring while rejecting full-crop dark clothing, night sky, and panels.
DARK_PILL_MAX_MEDIAN = 175.0
DARK_PILL_MAX_P90 = 185.0
DARK_PILL_MAX_LIGHT_FRACTION = 0.15
DARK_PILL_MAX_SPREAD = 80.0
DARK_PILL_MIN_TEXT_BRIGHT = 175.0
DARK_PILL_MIN_TEXT_CONTRAST = 50.0
DARK_PILL_MIN_AREA_RATIO = 0.95
DARK_PILL_MAX_AREA_RATIO = 4.5
DARK_PILL_MAX_CROP_FRACTION = 0.75
DARK_PILL_MIN_SOLIDITY = 0.85
DARK_PILL_MIN_COVER = 0.90
DARK_PILL_MIN_INTERIOR_PIXELS = 100
DARK_PILL_MIN_INTERIOR_RATIO = 0.15
DARK_PILL_MIN_IN_BAND = 0.78
DARK_PILL_MIN_UNIFORMITY = 0.68
DARK_PILL_MIN_OUTER_PIXELS = 40
DARK_PILL_OUTER_MARGIN = 12.0
DARK_PILL_MIN_OUTER_CONTRAST_FRAC = 0.55


def _dark_contour_scores(
    dark: np.ndarray,
    *,
    rect_center: tuple[float, float],
    minimum_area: float,
) -> tuple[float, float]:
    contours, _ = cv2.findContours(
        dark,
        cv2.RETR_EXTERNAL,
        cv2.CHAIN_APPROX_SIMPLE,
    )
    enclosure = 0.0
    rectangle = 0.0
    crop_area = dark.shape[0] * dark.shape[1]
    for contour in contours:
        area = cv2.contourArea(contour)
        if area < minimum_area:
            continue
        if cv2.pointPolygonTest(contour, rect_center, False) < 0:
            continue
        x, y, width, height = cv2.boundingRect(contour)
        if (
            (x <= 1 and x + width >= dark.shape[1] - 1 and y <= 1 and y + height >= dark.shape[0] - 1)
            or (crop_area > 0 and area / crop_area >= 0.85)
        ):
            continue
        perimeter = cv2.arcLength(contour, True)
        vertices = len(cv2.approxPolyDP(contour, 0.03 * perimeter, True))
        if vertices <= 4:
            rectangle = max(rectangle, 0.92)
        else:
            enclosure = max(enclosure, 0.90)
    return enclosure, rectangle


def _backing_shape_scores(
    gray: np.ndarray,
    *,
    rect_center: tuple[float, float],
    minimum_area: float,
) -> tuple[float, float]:
    dark = np.where(gray < 180, 255, 0).astype(np.uint8)
    enclosure, rectangle = _dark_contour_scores(
        dark,
        rect_center=rect_center,
        minimum_area=minimum_area,
    )
    if enclosure == 0.0 and rectangle == 0.0:
        # Artwork lines touching a dialogue card merge the card into a
        # window-filling blob under RETR_EXTERNAL, and the window-border skip
        # then discards it. Opening breaks the thin connections so a solid
        # card can testify for itself under the same area bar, which real
        # artwork slashes and glasses frames (measured 0.3-0.7x the text
        # rect on 638800 p12/p30) never reach.
        opened = cv2.morphologyEx(
            dark,
            cv2.MORPH_OPEN,
            np.ones((3, 3), np.uint8),
            iterations=2,
        )
        enclosure, rectangle = _dark_contour_scores(
            opened,
            rect_center=rect_center,
            minimum_area=minimum_area,
        )
    return enclosure, rectangle


def _closed_light_backing_features(
    gray: np.ndarray,
    text_mask: np.ndarray,
    *,
    minimum_area: float,
) -> tuple[float, float, float] | None:
    """Measure a bounded light balloon/caption without sampling outside its border.

    A bright area reaching the crop edge is not evidence of an enclosure in
    the strict pass; the relaxed rescue below accepts it under measured gates.
    The closed contour must contain the text mask; this cannot establish text
    identity on its own, which remains the pipeline's separate evidence gate.
    """
    text_pixels = np.count_nonzero(text_mask)
    if not text_pixels:
        return None
    contours, _ = cv2.findContours(
        (gray >= 220).astype(np.uint8) * 255,
        cv2.RETR_EXTERNAL,
        cv2.CHAIN_APPROX_SIMPLE,
    )
    for contour in sorted(contours, key=cv2.contourArea):
        if cv2.contourArea(contour) < minimum_area:
            continue
        x, y, width, height = cv2.boundingRect(contour)
        if x == 0 or y == 0 or x + width >= gray.shape[1] or y + height >= gray.shape[0]:
            continue
        interior = np.zeros_like(gray)
        cv2.drawContours(interior, [contour], -1, 255, cv2.FILLED)
        if np.count_nonzero((interior > 0) & text_mask) / text_pixels < 0.98:
            continue
        # Exclude antialiased border pixels, but retain any unmasked marks
        # inside the balloon when measuring variation.
        interior = cv2.erode(interior, np.ones((3, 3), np.uint8))
        backing = gray[(interior > 0) & ~text_mask]
        if backing.size < minimum_area * 0.25:
            continue
        uniformity = float(np.clip(1.0 - np.std(backing) / BACKING_STD_NORMALIZER, 0, 1))
        perimeter = cv2.arcLength(contour, True)
        vertices = len(cv2.approxPolyDP(contour, 0.03 * perimeter, True))
        return (0.0, 0.92, uniformity) if vertices <= 4 else (0.90, 0.0, uniformity)
    # Relaxed rescue when the strict pass finds nothing: the measured blind
    # spots (oval balloons under the 1.10x area bar, open balloons reaching
    # the crop edge) are covered by the gates documented at RELAXED_BALLOON_*.
    irregularity = _stroke_irregularity(text_mask)
    for thresh in RELAXED_BALLOON_THRESHOLDS:
        contours, _ = cv2.findContours(
            (gray >= thresh).astype(np.uint8) * 255,
            cv2.RETR_EXTERNAL,
            cv2.CHAIN_APPROX_SIMPLE,
        )
        # The tightest covering contour is the balloon, not the panel around it.
        for contour in sorted(contours, key=cv2.contourArea):
            if cv2.contourArea(contour) < RELAXED_BALLOON_MIN_COVER * text_pixels:
                continue
            interior = np.zeros_like(gray)
            cv2.drawContours(interior, [contour], -1, 255, cv2.FILLED)
            cover = np.count_nonzero((interior > 0) & text_mask) / text_pixels
            if cover < RELAXED_BALLOON_MIN_COVER:
                continue
            eroded = cv2.erode(interior, np.ones((3, 3), np.uint8))
            backing = gray[(eroded > 0) & ~text_mask]
            if backing.size < MIN_BALLOON_INTERIOR_PIXELS:
                continue
            uniformity = float(np.clip(1.0 - np.std(backing) / BACKING_STD_NORMALIZER, 0, 1))
            if uniformity < RELAXED_BALLOON_MIN_UNIFORMITY:
                continue
            if np.count_nonzero(backing >= 220) / backing.size < RELAXED_BALLOON_MIN_LIGHT:
                continue
            if irregularity > BUBBLE_REGULARITY_CEILING:
                continue
            perimeter = cv2.arcLength(contour, True)
            vertices = len(cv2.approxPolyDP(contour, 0.03 * perimeter, True))
            return (0.0, 0.92, uniformity) if vertices <= 4 else (0.90, 0.0, uniformity)
    return None


def _closed_dark_backing_features(
    gray: np.ndarray,
    text_mask: np.ndarray,
    rect_xywh: tuple[int, int, int, int],
) -> tuple[float, float, float] | None:
    """Detect a bounded dark or translucent caption pill/banner around bright text."""
    h, w = gray.shape
    rx, ry, rw, rh = rect_xywh
    rx1, ry1 = max(0, rx), max(0, ry)
    rx2, ry2 = min(w, rx + rw), min(h, ry + rh)
    text_pixels = int(np.count_nonzero(text_mask))
    if text_pixels == 0 or rx2 <= rx1 or ry2 <= ry1:
        return None
    rect_area = rw * rh
    box_gray = gray[ry1:ry2, rx1:rx2]
    box_mask = text_mask[ry1:ry2, rx1:rx2]
    backing_in = box_gray[~box_mask]
    if backing_in.size < 40:
        return None
    p10, med, p90 = (float(v) for v in np.percentile(backing_in, [10, 50, 90]))
    if med > DARK_PILL_MAX_MEDIAN or p90 > DARK_PILL_MAX_P90:
        return None
    if np.count_nonzero(backing_in >= 220) / backing_in.size >= DARK_PILL_MAX_LIGHT_FRACTION:
        return None
    if p90 - p10 > DARK_PILL_MAX_SPREAD:
        return None
    text_p90 = float(np.percentile(gray[text_mask], 90))
    if text_p90 < DARK_PILL_MIN_TEXT_BRIGHT or (text_p90 - med) < DARK_PILL_MIN_TEXT_CONTRAST:
        return None

    crop_area = h * w
    text_dil = cv2.dilate(text_mask.astype(np.uint8) * 255, np.ones((3, 3), np.uint8)) > 0
    open_kernel = np.ones((3, 3), np.uint8)
    erode_kernel = np.ones((3, 3), np.uint8)
    outer_dil_kernel = np.ones((11, 11), np.uint8)
    outer_inner_kernel = np.ones((3, 3), np.uint8)
    min_area = max(rect_area * DARK_PILL_MIN_AREA_RATIO, 200.0)
    max_area = rect_area * DARK_PILL_MAX_AREA_RATIO
    min_interior = max(DARK_PILL_MIN_INTERIOR_PIXELS, int(rect_area * DARK_PILL_MIN_INTERIOR_RATIO))
    bands = (
        (
            max(0.0, min(p10 - 10.0, med - 24.0)),
            min(DARK_PILL_MAX_P90, max(p90 + 10.0, med + 24.0)),
        ),
        (
            max(0.0, med - 22.0),
            min(DARK_PILL_MAX_P90, med + 22.0),
        ),
    )
    for lo, hi in bands:
        band = (((gray >= lo) & (gray <= hi)) | text_dil).astype(np.uint8) * 255
        opened = cv2.morphologyEx(band, cv2.MORPH_OPEN, open_kernel, iterations=2)
        for mask_img in (band, opened):
            contours, _ = cv2.findContours(mask_img, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            for contour in sorted(contours, key=cv2.contourArea):
                area = cv2.contourArea(contour)
                if area < min_area or area > max_area:
                    continue
                x, y, cw, ch = cv2.boundingRect(contour)
                spans_all = x <= 1 and x + cw >= w - 1 and y <= 1 and y + ch >= h - 1
                if spans_all or (crop_area > 0 and area / crop_area >= DARK_PILL_MAX_CROP_FRACTION):
                    continue
                bounded_v = y > 1 and y + ch < h - 1
                bounded_h = x > 1 and x + cw < w - 1
                if not (bounded_v or bounded_h):
                    continue
                hull_area = cv2.contourArea(cv2.convexHull(contour))
                if area / max(hull_area, 1.0) < DARK_PILL_MIN_SOLIDITY:
                    continue
                interior = np.zeros_like(gray)
                cv2.drawContours(interior, [contour], -1, 255, cv2.FILLED)
                if np.count_nonzero((interior > 0) & text_mask) / text_pixels < DARK_PILL_MIN_COVER:
                    continue
                eroded = cv2.erode(interior, erode_kernel)
                int_back = gray[(eroded > 0) & ~text_dil]
                if int_back.size < min_interior:
                    continue
                in_band = np.count_nonzero((int_back >= lo) & (int_back <= hi)) / int_back.size
                if in_band < DARK_PILL_MIN_IN_BAND:
                    continue
                uniformity = float(np.clip(1.0 - np.std(int_back) / BACKING_STD_NORMALIZER, 0, 1))
                if uniformity < DARK_PILL_MIN_UNIFORMITY:
                    continue
                outer_ring = (
                    cv2.dilate(interior, outer_dil_kernel)
                    & ~cv2.dilate(interior, outer_inner_kernel)
                )
                outer_vals = gray[outer_ring > 0]
                if outer_vals.size < DARK_PILL_MIN_OUTER_PIXELS:
                    continue
                contrasts = (
                    (outer_vals < lo - DARK_PILL_OUTER_MARGIN)
                    | (outer_vals > hi + DARK_PILL_OUTER_MARGIN)
                )
                if np.count_nonzero(contrasts) / outer_vals.size < DARK_PILL_MIN_OUTER_CONTRAST_FRAC:
                    continue
                perimeter = cv2.arcLength(contour, True)
                vertices = len(cv2.approxPolyDP(contour, 0.03 * perimeter, True))
                return (0.0, 0.92, uniformity) if vertices <= 4 else (0.90, 0.0, uniformity)
    return None


def _stroke_irregularity(region_mask: BinaryMask) -> float:
    contours, _ = cv2.findContours(
        np.where(region_mask > 0, 255, 0).astype(np.uint8),
        cv2.RETR_EXTERNAL,
        cv2.CHAIN_APPROX_SIMPLE,
    )
    if not contours:
        return 0.0
    contour = max(contours, key=cv2.contourArea)
    area = cv2.contourArea(contour)
    if area <= 0:
        return 0.0
    perimeter = cv2.arcLength(contour, True)
    compactness = perimeter * perimeter / (4 * np.pi * area)
    return float(np.clip((compactness - 1) / 4, 0, 1))
