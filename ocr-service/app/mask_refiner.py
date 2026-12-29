from __future__ import annotations

from dataclasses import dataclass, replace

import cv2
import numpy as np
from numpy.typing import NDArray

from app.artwork_silhouette import is_non_text_mask_component
from app.detector import DetectionResult, RgbImage
from app.mask_refiner_balloons import (
    detect_closed_light_balloons,
    dominant_balloon_id,
)
from app.mask_refiner_rescue import (
    ADAPTIVE_FLOOR,
    ADAPTIVE_MIN_SEPARATION,
    LOW_COVERAGE_RESCUE,
    _adaptive_seed_threshold,
    _extract_local_glyph_mask,
    _rescue_low_coverage_regions,
)
from app.schemas import PixelRect

BinaryMask = NDArray[np.uint8]

__all__ = [
    "ADAPTIVE_FLOOR",
    "ADAPTIVE_MIN_SEPARATION",
    "BinaryMask",
    "LOW_COVERAGE_RESCUE",
    "MaskRefinementConfig",
    "MaskRegion",
    "RefinedMask",
    "_adaptive_seed_threshold",
    "_extract_local_glyph_mask",
    "_rescue_low_coverage_regions",
    "build_protected_edges",
    "close_paragraph_notches",
    "complete_glyph_mask",
    "constrained_dilate",
    "refine_mask",
    "refine_probability_mask",
]


@dataclass(frozen=True)
class MaskRefinementConfig:
    threshold: float = 0.35
    minimum_component_area: int | None = None


@dataclass(frozen=True)
class MaskRegion:
    id: str
    rect: PixelRect
    component_ids: tuple[int, ...]
    stroke_radius: int
    text_supported: bool = True
    label_id: int | None = None


@dataclass(frozen=True)
class RefinedMask:
    mask: BinaryMask
    regions: list[MaskRegion]
    protected_edges: BinaryMask
    envelope: BinaryMask | None = None
    """Ink pixels added by the low-coverage rescue, excluded from symbol peeling."""
    rescued_mask: BinaryMask | None = None
    region_label_map: NDArray[np.int32] | None = None


def build_protected_edges(
    image_rgb: RgbImage,
    probability: NDArray[np.float32],
    edge_lock_threshold: float = 0.20,
) -> BinaryMask:
    luminance = cv2.cvtColor(image_rgb, cv2.COLOR_RGB2GRAY)
    edges = cv2.Canny(luminance, 80, 160)
    text_zone = (probability >= edge_lock_threshold).astype(np.uint8)
    if np.any(text_zone):
        text_zone = cv2.dilate(text_zone, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
        edges[text_zone > 0] = 0
    else:
        edges[probability >= edge_lock_threshold] = 0
    return edges


def constrained_dilate(
    seed: BinaryMask,
    protected_edges: BinaryMask,
    radius: int,
) -> BinaryMask:
    grown = np.where(seed > 0, 255, 0).astype(np.uint8)
    blocked = protected_edges > 0
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    for _ in range(max(0, radius)):
        next_mask = cv2.dilate(grown, kernel, iterations=1)
        next_mask[blocked] = 0
        grown = np.maximum(grown, next_mask)
    return grown


def complete_glyph_mask(
    image_rgb: RgbImage,
    seed: BinaryMask,
    envelope: BinaryMask,
    protected_edges: BinaryMask,
) -> BinaryMask:
    """Completes text glyphs (fill and outline) as connected components inside the

    evidence envelope without expanding across protected artwork edges.
    """
    if np.count_nonzero(seed) == 0 or np.count_nonzero(envelope) == 0:
        return seed.copy()

    seed_bin = np.where(seed > 0, 255, 0).astype(np.uint8)
    seed_bin[envelope == 0] = 0
    if np.count_nonzero(seed_bin) == 0:
        return seed.copy()

    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(seed_bin, connectivity=8)
    if num_labels <= 1:
        return seed_bin

    completed = np.zeros_like(seed_bin)
    h_img, w_img = image_rgb.shape[:2]

    for comp_idx in range(1, num_labels):
        seed_area = int(stats[comp_idx, cv2.CC_STAT_AREA])
        bx = int(stats[comp_idx, cv2.CC_STAT_LEFT])
        by = int(stats[comp_idx, cv2.CC_STAT_TOP])
        bw = int(stats[comp_idx, cv2.CC_STAT_WIDTH])
        bh = int(stats[comp_idx, cv2.CC_STAT_HEIGHT])

        margin = max(4, min(12, int(max(bw, bh) * 0.4)))
        x1 = max(0, bx - margin)
        y1 = max(0, by - margin)
        x2 = min(w_img, bx + bw + margin)
        y2 = min(h_img, by + bh + margin)

        sub_img = image_rgb[y1:y2, x1:x2]
        sub_seed = (labels[y1:y2, x1:x2] == comp_idx).astype(np.uint8) * 255
        sub_env = envelope[y1:y2, x1:x2]
        sub_prot = protected_edges[y1:y2, x1:x2]
        sub_valid = (sub_env > 0) & (sub_prot == 0)

        seed_pts = sub_img[sub_seed > 0]
        if seed_pts.size == 0:
            continue
        fill_median = np.median(seed_pts, axis=0)
        fill_std = np.std(seed_pts, axis=0)

        dist_to_seed = cv2.distanceTransform((255 - sub_seed).astype(np.uint8), cv2.DIST_L2, 3)

        bg_mask = (sub_env > 0) & (dist_to_seed >= max(3.0, margin - 1.5))
        if np.count_nonzero(bg_mask) < 5:
            bg_mask = (sub_env > 0) & (dist_to_seed >= 2.0)
        if np.count_nonzero(bg_mask) >= 5:
            bg_median = np.median(sub_img[bg_mask], axis=0)
        else:
            bg_median = np.median(sub_img[[0, -1], :], axis=(0, 1))

        dist_fill = np.linalg.norm(sub_img.astype(float) - fill_median, axis=2)
        dist_bg = np.linalg.norm(sub_img.astype(float) - bg_median, axis=2)

        fill_candidate = (dist_fill <= max(40.0, float(np.mean(fill_std) * 3.0 + 15.0))) & (dist_to_seed <= 4.0)
        outline_candidate = (dist_to_seed <= 4.5) & (dist_bg >= 14.0)

        candidate = (sub_seed > 0) | fill_candidate | outline_candidate
        candidate = candidate & sub_valid

        cand_u8 = candidate.astype(np.uint8) * 255
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
        closed = cv2.morphologyEx(cand_u8, cv2.MORPH_CLOSE, kernel)

        flood_padded = np.pad(closed, 1, mode="constant", constant_values=0)
        flood_mask = np.zeros(
            (flood_padded.shape[0] + 2, flood_padded.shape[1] + 2),
            dtype=np.uint8,
        )
        cv2.floodFill(flood_padded, flood_mask, (0, 0), 255)
        flood = flood_padded[1:-1, 1:-1]
        filled = closed | (255 - flood)
        filled = filled & (sub_valid.astype(np.uint8) * 255)

        n_cc, l_cc, s_cc, _ = cv2.connectedComponentsWithStats(filled, connectivity=8)
        sub_comp_out = np.zeros_like(filled)
        for c in range(1, n_cc):
            m = (l_cc == c).astype(np.uint8) * 255
            if np.any((m > 0) & (sub_seed > 0)):
                c_area = int(s_cc[c, cv2.CC_STAT_AREA])
                if c_area <= seed_area * 5.0 or seed_area < 20:
                    sub_comp_out = np.maximum(sub_comp_out, m)
                else:
                    sub_comp_out = np.maximum(sub_comp_out, sub_seed)

        sub_comp_out[sub_prot > 0] = 0
        completed[y1:y2, x1:x2] = np.maximum(completed[y1:y2, x1:x2], sub_comp_out)

    completed[protected_edges > 0] = 0
    return completed


def _refine_seed_mask(
    seed: BinaryMask,
    protected_edges: BinaryMask,
    minimum_component_area: int | None = None,
    envelope: BinaryMask | None = None,
    image_rgb: RgbImage | None = None,
    balloon_map: NDArray[np.int32] | None = None,
) -> RefinedMask:
    if seed.shape != protected_edges.shape:
        raise ValueError("seed and protected_edges must have the same shape")

    image_area = seed.shape[0] * seed.shape[1]
    minimum_area = minimum_component_area
    if minimum_area is None:
        minimum_area = max(6, round(image_area * 0.000002))

    seed_bin = np.where(seed > 0, 255, 0).astype(np.uint8)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(
        seed_bin,
        connectivity=8,
    )
    combined = np.zeros_like(seed_bin, dtype=np.uint8)
    comp_label_map = np.zeros_like(seed_bin, dtype=np.int32)
    rects: dict[int, PixelRect] = {}
    radii: dict[int, int] = {}
    comp_balloons: dict[int, int] = {}
    height, width = seed_bin.shape
    for component_id in range(1, count):
        if int(stats[component_id, cv2.CC_STAT_AREA]) < minimum_area:
            continue
        bx = int(stats[component_id, cv2.CC_STAT_LEFT])
        by = int(stats[component_id, cv2.CC_STAT_TOP])
        bw = int(stats[component_id, cv2.CC_STAT_WIDTH])
        bh = int(stats[component_id, cv2.CC_STAT_HEIGHT])
        pad = 6
        x1 = max(0, bx - pad)
        y1 = max(0, by - pad)
        x2 = min(width, bx + bw + pad)
        y2 = min(height, by + bh + pad)
        component = (labels[y1:y2, x1:x2] == component_id).astype(np.uint8) * 255
        sub_protected = protected_edges[y1:y2, x1:x2]
        radius = _estimate_stroke_radius(component)
        # Adaptive dilation based on estimated stroke radius (minimum 2px, up to 5px for thick stroke/shadow)
        dilation_radius = max(2, min(5, radius))
        grown = constrained_dilate(component, sub_protected, dilation_radius)
        grown[sub_protected > 0] = 0
        grown = np.maximum(grown, component)
        points = cv2.findNonZero(grown)
        if points is None:
            continue
        rx, ry, rw, rh = cv2.boundingRect(points)
        comp_rect = PixelRect(x=x1 + rx, y=y1 + ry, width=rw, height=rh)
        if image_rgb is not None and is_non_text_mask_component(
            image_rgb,
            comp_rect,
            grown[ry : ry + rh, rx : rx + rw],
        ):
            continue
        combined[y1:y2, x1:x2] = np.maximum(combined[y1:y2, x1:x2], grown)
        sub_labels = comp_label_map[y1:y2, x1:x2]
        sub_labels[(grown > 0) & (sub_labels == 0)] = component_id
        sub_labels[component > 0] = component_id
        rects[component_id] = comp_rect
        radii[component_id] = radius
        comp_balloons[component_id] = (
            dominant_balloon_id(balloon_map, (x1, y1, x2, y2), component > 0)
            if balloon_map is not None
            else 0
        )

    regions = _group_component_rects(
        rects,
        radii,
        seed_bin.shape,
        component_balloons=comp_balloons if balloon_map is not None else None,
    )
    region_label_map = np.zeros_like(seed_bin, dtype=np.int32)
    if regions:
        lut = np.zeros(count, dtype=np.int32)
        for region in regions:
            if region.label_id is not None:
                for cid in region.component_ids:
                    lut[cid] = region.label_id
        region_label_map = lut[comp_label_map]
    return RefinedMask(
        mask=combined,
        regions=regions,
        protected_edges=protected_edges.copy(),
        envelope=envelope.copy() if envelope is not None else None,
        region_label_map=region_label_map,
    )


def refine_probability_mask(
    probability: NDArray[np.float32],
    protected_edges: BinaryMask,
    threshold: float = 0.35,
    minimum_component_area: int | None = None,
) -> RefinedMask:
    seed = (probability >= threshold).astype(np.uint8) * 255
    return _refine_seed_mask(
        seed,
        protected_edges,
        minimum_component_area=minimum_component_area,
    )


def close_paragraph_notches(
    mask: BinaryMask,
    regions: list[MaskRegion],
    envelope: BinaryMask | None,
    protected_edges: BinaryMask,
    region_label_map: NDArray[np.int32] | None = None,
) -> BinaryMask:
    """Closes inter-line gaps and stepped notches in multi-line text blocks."""
    if envelope is None or not np.any(mask) or not regions:
        return mask

    result = mask.copy()
    close_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (7, 9))

    for region in regions:
        # Only multi-component or multi-line blocks benefit from paragraph gap closing
        if len(region.component_ids) < 2 and region.rect.height < 32:
            continue
        r = region.rect
        y1, y2 = max(0, r.y), min(mask.shape[0], r.y + r.height)
        x1, x2 = max(0, r.x), min(mask.shape[1], r.x + r.width)
        sub_mask = result[y1:y2, x1:x2]
        if not np.any(sub_mask):
            continue

        use_labels = region_label_map is not None and region.label_id is not None
        sub_labels = region_label_map[y1:y2, x1:x2] if use_labels else None
        other_owned = (
            (sub_labels > 0) & (sub_labels != region.label_id)
            if sub_labels is not None
            else None
        )
        own_mask = np.where(other_owned, np.uint8(0), sub_mask) if other_owned is not None else sub_mask
        if not np.any(own_mask):
            continue

        closed = cv2.morphologyEx(own_mask, cv2.MORPH_CLOSE, close_kernel)
        sub_env = envelope[y1:y2, x1:x2]
        sub_prot = protected_edges[y1:y2, x1:x2]

        valid_fill = (closed > 0) & (sub_env > 0) & (sub_prot == 0)
        if other_owned is not None:
            valid_fill = valid_fill & ~other_owned
        sub_result = result[y1:y2, x1:x2].copy()
        sub_result[valid_fill] = 255
        result[y1:y2, x1:x2] = sub_result
        if sub_labels is not None and region.label_id is not None:
            sub_labels[valid_fill & (sub_labels == 0)] = region.label_id

    result[protected_edges > 0] = 0
    return result



def refine_mask(
    image_rgb: RgbImage,
    detection: DetectionResult,
    config: MaskRefinementConfig | None = None,
) -> RefinedMask:
    active = config or MaskRefinementConfig()
    balloon_map, balloon_walls = detect_closed_light_balloons(
        image_rgb,
        detection.mask_probability,
    )
    protected_edges = build_protected_edges(
        image_rgb,
        detection.mask_probability,
    )
    protected_edges = np.maximum(protected_edges, balloon_walls)
    h, w = image_rgb.shape[:2]
    envelope = np.zeros((h, w), dtype=np.uint8)
    if detection.evidence_regions:
        for ev in detection.evidence_regions:
            if ev.polygon and len(ev.polygon) >= 3:
                pts = np.array(ev.polygon, dtype=np.int32).reshape((-1, 1, 2))
                cv2.fillPoly(envelope, [pts], 255)
            else:
                rect = ev.rect
                envelope[rect.y : rect.y + rect.height, rect.x : rect.x + rect.width] = 255
    elif detection.blocks:
        for b in detection.blocks:
            rect = b.rect
            envelope[rect.y : rect.y + rect.height, rect.x : rect.x + rect.width] = 255
    else:
        seed_raw = (detection.mask_probability >= active.threshold).astype(np.uint8) * 255
        envelope = cv2.dilate(seed_raw, cv2.getStructuringElement(cv2.MORPH_RECT, (9, 9)))

    given_zone = bool(detection.evidence_regions or detection.blocks)
    effective_threshold = _adaptive_seed_threshold(
        detection.mask_probability,
        envelope if given_zone else None,
        active.threshold,
    )

    if np.any(envelope):
        envelope = cv2.dilate(envelope, cv2.getStructuringElement(cv2.MORPH_RECT, (17, 17)))
        envelope[protected_edges > 0] = 0

    seed = (detection.mask_probability >= effective_threshold).astype(np.uint8) * 255
    seed[balloon_walls > 0] = 0
    completed_seed = complete_glyph_mask(image_rgb, seed, envelope, protected_edges)
    completed_seed[balloon_walls > 0] = 0

    refined = _refine_seed_mask(
        completed_seed,
        protected_edges,
        minimum_component_area=active.minimum_component_area,
        envelope=envelope,
        image_rgb=image_rgb,
        balloon_map=balloon_map,
    )
    if detection.evidence_regions:
        trusted = np.zeros_like(refined.mask)
        for evidence in detection.evidence_regions:
            if not evidence.text_supported:
                continue
            if evidence.polygon:
                cv2.fillPoly(trusted, [np.asarray(evidence.polygon, dtype=np.int32)], 255)
            else:
                r = evidence.rect
                trusted[r.y : r.y + r.height, r.x : r.x + r.width] = 255
        rescued = _rescue_low_coverage_regions(
            refined.mask,
            detection.evidence_regions,
            trusted,
            envelope,
            protected_edges,
            image_rgb=image_rgb,
            probability=detection.mask_probability,
        )
        refined = replace(
            refined,
            mask=rescued,
            rescued_mask=((rescued > 0) & (refined.mask == 0)).astype(np.uint8) * 255,
        )
        regions = []
        for region in refined.regions:
            r = region.rect
            pixels = refined.mask[r.y : r.y + r.height, r.x : r.x + r.width] > 0
            if refined.region_label_map is not None and region.label_id is not None:
                sub_labels = refined.region_label_map[r.y : r.y + r.height, r.x : r.x + r.width]
                pixels = pixels & ((sub_labels == 0) | (sub_labels == region.label_id))
            support = trusted[r.y : r.y + r.height, r.x : r.x + r.width] > 0
            supported = (
                bool(np.any(pixels))
                and np.count_nonzero(pixels & support) / np.count_nonzero(pixels) >= 0.50
            )
            regions.append(replace(region, text_supported=supported))
        refined = replace(refined, regions=regions)

    smoothed_mask = close_paragraph_notches(
        refined.mask,
        refined.regions,
        envelope,
        protected_edges,
        region_label_map=refined.region_label_map,
    )
    return replace(refined, mask=smoothed_mask)



def _estimate_stroke_radius(component: BinaryMask) -> int:
    distance = cv2.distanceTransform(component, cv2.DIST_L2, 3)
    positive = distance[distance > 0]
    if positive.size == 0:
        return 2
    half_stroke = float(np.percentile(positive, 75))
    return min(6, max(2, round(half_stroke)))


def _group_component_rects(
    rects: dict[int, PixelRect],
    radii: dict[int, int],
    image_shape: tuple[int, ...],
    component_balloons: dict[int, int] | None = None,
) -> list[MaskRegion]:
    if not rects:
        return []

    component_ids = sorted(rects)
    median_height = float(np.median([rect.height for rect in rects.values()]))
    mask_height, mask_width = image_shape[:2]
    maximum_gap = min(max(1.0, 1.0 * median_height), 18.0)
    parents = {component_id: component_id for component_id in component_ids}

    def find(component_id: int) -> int:
        while parents[component_id] != component_id:
            parents[component_id] = parents[parents[component_id]]
            component_id = parents[component_id]
        return component_id

    def union(left: int, right: int) -> None:
        left_root = find(left)
        right_root = find(right)
        if left_root != right_root:
            parents[right_root] = left_root

    for index, left_id in enumerate(component_ids):
        for right_id in component_ids[index + 1 :]:
            if component_balloons is not None:
                left_bid = component_balloons.get(left_id, 0)
                right_bid = component_balloons.get(right_id, 0)
                if left_bid != right_bid:
                    continue
                if left_bid > 0:
                    union(left_id, right_id)
                    continue
            left = rects[left_id]
            right = rects[right_id]
            if _rect_distance(left, right) > maximum_gap:
                continue
            union(left_id, right_id)

    groups: dict[int, list[int]] = {}
    for component_id in component_ids:
        groups.setdefault(find(component_id), []).append(component_id)

    regions: list[MaskRegion] = []
    for index, group in enumerate(groups.values(), start=1):
        group_rects = [rects[component_id] for component_id in group]
        left = min(rect.x for rect in group_rects)
        top = min(rect.y for rect in group_rects)
        right = max(rect.x + rect.width for rect in group_rects)
        bottom = max(rect.y + rect.height for rect in group_rects)
        regions.append(
            MaskRegion(
                id=f"region-{index}",
                rect=PixelRect(x=left, y=top, width=right - left, height=bottom - top),
                component_ids=tuple(group),
                stroke_radius=max(radii[component_id] for component_id in group),
                label_id=index,
            ),
        )
    return regions


def _mask_rect(mask: BinaryMask) -> PixelRect:
    points = cv2.findNonZero(mask)
    if points is None:
        raise ValueError("cannot create a region from an empty mask")
    x, y, width, height = cv2.boundingRect(points)
    return PixelRect(x=x, y=y, width=width, height=height)


def _rect_distance(left: PixelRect, right: PixelRect) -> float:
    horizontal = max(
        left.x - (right.x + right.width),
        right.x - (left.x + left.width),
        0,
    )
    vertical = max(
        left.y - (right.y + right.height),
        right.y - (left.y + left.height),
        0,
    )
    return float(np.hypot(horizontal, vertical))
