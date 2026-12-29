from __future__ import annotations

import logging

import cv2
import numpy as np

from app.detector_postprocess import (
    DetectedBlock,
    FloatMask,
    RgbImage,
    _binary_text_seed,
    _detect_skin_tattoos,
    _estimate_candidate_growth_radius,
    _extract_glow_and_chromatic,
    _extract_strokes_from_crop,
    _filter_paddle_only_components,
    _fuse_strokes_with_text_seed,
    _has_glyph_support,
    _overlay_text_evidence,
    _restrict_to_seed_vicinity,
)
from app.schemas import EvidenceSource, PixelRect, TextEvidenceRegion
from app.text_verification_gate import (
    is_valid_uncovered_paddle_detection,
    should_keep_tattoo_block,
)

LOGGER = logging.getLogger(__name__)


def _recover_uncovered_blocks(
    image_rgb: RgbImage,
    prob: FloatMask,
    merged_blocks: list[DetectedBlock],
) -> list[DetectedBlock]:
    """Recover unassigned high-confidence text clusters from segmentation probability."""
    h, w = image_rgb.shape[:2]
    seed_uncovered = (prob >= 0.25).astype(np.uint8) * 255
    for b in merged_blocks:
        seed_uncovered[b.rect.y : b.rect.y + b.rect.height, b.rect.x : b.rect.x + b.rect.width] = 0

    close_k = cv2.getStructuringElement(cv2.MORPH_RECT, (15, 25))
    uncovered_closed = cv2.morphologyEx(seed_uncovered, cv2.MORPH_CLOSE, close_k)
    num_cc, labels, stats, _ = cv2.connectedComponentsWithStats(uncovered_closed, connectivity=8)
    recovered_blocks: list[DetectedBlock] = []
    for i in range(1, num_cc):
        bx, by, bw, bh, area = stats[i]
        if area < 100 or min(bw, bh) < 8:
            continue
        crop = image_rgb[by : by + bh, bx : bx + bw]
        if crop.size == 0:
            continue
        crop_gray = cv2.cvtColor(crop, cv2.COLOR_RGB2GRAY)
        lap_var = float(cv2.Laplacian(crop_gray, cv2.CV_64F).var())
        crop_edges = cv2.Canny(crop_gray, 80, 160)
        edge_density = float(np.count_nonzero(crop_edges)) / max(crop_edges.size, 1)

        # Compute probability on the actual connected component mask rather than whole bounding box
        comp_mask = labels[by : by + bh, bx : bx + bw] == i
        if np.any(comp_mask):
            comp_prob = float(np.mean(prob[by : by + bh, bx : bx + bw][comp_mask]))
        else:
            comp_prob = float(np.mean(prob[by : by + bh, bx : bx + bw]))

        # Guard against face/skin false positives (blush hatching, eyes, lips)
        crop_ycrcb = cv2.cvtColor(crop, cv2.COLOR_RGB2YCrCb)
        crop_cr = crop_ycrcb[:, :, 1]
        crop_cb = crop_ycrcb[:, :, 2]
        crop_skin = (crop_cr >= 135) & (crop_cr <= 170) & (crop_cb >= 85) & (crop_cb <= 125)
        skin_ratio = float(np.count_nonzero(crop_skin)) / max(crop_skin.size, 1)

        is_valid_uncovered = lap_var > 120 and edge_density > 0.02 and comp_prob >= 0.25
        if skin_ratio > 0.25:
            is_valid_uncovered = is_valid_uncovered and lap_var > 2000.0 and edge_density > 0.08
        else:
            is_valid_uncovered = is_valid_uncovered and lap_var > 300.0

        if is_valid_uncovered:
            pad = 6
            rx = max(0, bx - pad)
            ry = max(0, by - pad)
            rw = min(w - rx, bw + pad * 2)
            rh = min(h - ry, bh + pad * 2)
            candidate_block = DetectedBlock(
                rect=PixelRect(x=rx, y=ry, width=rw, height=rh),
                confidence=comp_prob,
            )
            if _has_glyph_support(prob, candidate_block):
                recovered_blocks.append(candidate_block)
    return recovered_blocks


def _stamp_ctd_block_evidence(
    image_rgb: RgbImage,
    ctd_prob: FloatMask,
    merged_blocks: list[DetectedBlock],
    combined_prob: FloatMask,
) -> None:
    """Process CTD blocks with seed-anchored stroke extraction and artwork leak protection."""
    h, w = image_rgb.shape[:2]
    for b in merged_blocks:
        pad = 6
        bx1 = max(0, b.rect.x - pad)
        by1 = max(0, b.rect.y - pad)
        bx2 = min(w, b.rect.x + b.rect.width + pad)
        by2 = min(h, b.rect.y + b.rect.height + pad)
        crop = image_rgb[by1:by2, bx1:bx2]
        if crop.size == 0:
            continue
        local_prob = ctd_prob[by1:by2, bx1:bx2]
        # Tightened from 0.18 -> 0.25 to reduce artwork noise inside blocks
        seed = _binary_text_seed(local_prob, threshold=0.25)

        # Edge-density pre-filter: heavy artwork crops use seed-only mode
        crop_gray = cv2.cvtColor(crop, cv2.COLOR_RGB2GRAY)
        crop_edges = cv2.Canny(crop_gray, 80, 160)
        crop_edge_density = float(np.count_nonzero(crop_edges)) / max(crop_edges.size, 1)

        if crop_edge_density > 0.45:
            # High edge density -> artwork region, use conservative seed-only
            if np.count_nonzero(seed) > 0:
                radius = min(2, _estimate_candidate_growth_radius(seed))
                kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (radius * 2 + 1, radius * 2 + 1))
                grown = cv2.dilate(seed, kernel, iterations=1)
                combined_prob[by1:by2, bx1:bx2] = np.maximum(
                    combined_prob[by1:by2, bx1:bx2],
                    (grown > 0).astype(np.float32) * 0.90,
                )
            continue

        if np.count_nonzero(seed) >= 0.10 * seed.size:
            # CTD already seeds this crop densely; trust its probability
            # instead of stamping extracted strokes over it.
            combined_prob[by1:by2, bx1:bx2] = np.maximum(
                combined_prob[by1:by2, bx1:bx2],
                local_prob,
            )
            continue

        candidate = _extract_strokes_from_crop(crop)

        # Check for bright text core and colored glow (e.g. cyan, magenta, warm gold)
        crop_border = np.concatenate([crop_gray[0, :], crop_gray[-1, :], crop_gray[:, 0], crop_gray[:, -1]])
        ctd_bg_val = float(np.median(crop_border))
        glow_raw = _extract_glow_and_chromatic(crop, ctd_bg_val)

        # Restrict glow candidate to within 8px of seed pixels
        glow_candidate = _restrict_to_seed_vicinity(glow_raw, seed, max_distance=8.0)
        candidate = np.maximum(candidate, glow_candidate)

        fused = _fuse_strokes_with_text_seed(candidate, seed, support_radius=3)

        # SAFETY CHECK: Tightened from 55% -> 40% -- artwork leaks earlier
        if np.count_nonzero(fused) > 0:
            if np.count_nonzero(fused) / fused.size > 0.40:
                # Stroke fusion saturated the crop, so the strokes carry
                # no trustworthy shape; keep the CTD seed plus glow.
                fused = np.maximum(seed, glow_candidate)
                combined_prob[by1:by2, bx1:bx2] = np.maximum(
                    combined_prob[by1:by2, bx1:bx2],
                    local_prob,
                )
                _overlay_text_evidence(
                    combined_prob,
                    by1,
                    by2,
                    bx1,
                    bx2,
                    glow_candidate,
                    local_prob,
                )
            else:
                radius = min(3, _estimate_candidate_growth_radius(fused))
                kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (radius * 2 + 1, radius * 2 + 1))
                grown = cv2.dilate(fused, kernel, iterations=1)
                combined_prob[by1:by2, bx1:bx2] = np.maximum(
                    combined_prob[by1:by2, bx1:bx2],
                    local_prob,
                )
                _overlay_text_evidence(
                    combined_prob,
                    by1,
                    by2,
                    bx1,
                    bx2,
                    grown,
                    local_prob,
                )
        elif np.count_nonzero(seed) > 0:
            combined_prob[by1:by2, bx1:bx2] = np.maximum(
                combined_prob[by1:by2, bx1:bx2],
                local_prob,
            )


def _extract_paddle_rec_text_conf(rec_res: object) -> tuple[str, float]:
    """Unwrap PaddleOCR rec-only output into (text, confidence)."""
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


def _stamp_uncovered_paddle_box(
    image_rgb: RgbImage,
    ctd_prob: FloatMask,
    combined_prob: FloatMask,
    evidence_regions: list[TextEvidenceRegion],
    combined_blocks: list[DetectedBlock],
    pts: np.ndarray,
    bx1: int,
    by1: int,
    bx2: int,
    by2: int,
    text: str,
    conf: float,
) -> None:
    """Stamp stroke/glow evidence and append region/block for an uncovered Paddle box."""
    rect = PixelRect(x=bx1, y=by1, width=bx2 - bx1, height=by2 - by1)
    if not is_valid_uncovered_paddle_detection(image_rgb, ctd_prob, rect, text, conf):
        return
    crop = image_rgb[by1:by2, bx1:bx2]
    if crop.size > 0:
        local_prob = ctd_prob[by1:by2, bx1:bx2]
        seed = _binary_text_seed(local_prob, threshold=0.35)
        candidate = _extract_strokes_from_crop(crop)
        crop_gray = cv2.cvtColor(crop, cv2.COLOR_RGB2GRAY)
        crop_border = np.concatenate(
            [
                crop_gray[0, :],
                crop_gray[-1, :],
                crop_gray[:, 0],
                crop_gray[:, -1],
            ]
        )
        paddle_bg_val = float(np.median(crop_border))
        glow_raw = _extract_glow_and_chromatic(crop, paddle_bg_val)
        candidate = np.maximum(candidate, glow_raw)
        if np.count_nonzero(seed) > 0:
            fused = _fuse_strokes_with_text_seed(candidate, seed, support_radius=3)
            if np.count_nonzero(fused) > 0:
                radius = _estimate_candidate_growth_radius(fused)
                k_size = radius * 2 + 1
                kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k_size, k_size))
                grown = cv2.dilate(fused, kernel, iterations=1)
                combined_prob[by1:by2, bx1:bx2] = np.maximum(
                    combined_prob[by1:by2, bx1:bx2],
                    local_prob,
                )
                _overlay_text_evidence(
                    combined_prob,
                    by1,
                    by2,
                    bx1,
                    bx2,
                    grown,
                    local_prob,
                )
        else:
            filtered = _filter_paddle_only_components(candidate)
            if np.count_nonzero(filtered) >= 3:
                kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
                grown = cv2.dilate(filtered, kernel, iterations=1)
                combined_prob[by1:by2, bx1:bx2] = np.maximum(
                    combined_prob[by1:by2, bx1:bx2],
                    (grown > 0).astype(np.float32) * 0.95,
                )

    poly = [(int(p[0]), int(p[1])) for p in pts] if pts is not None and len(pts) > 0 else None
    if float(conf) >= 0.35:
        evidence_regions.append(
            TextEvidenceRegion(
                id=f"paddle-{len(evidence_regions)}",
                rect=PixelRect(x=bx1, y=by1, width=bx2 - bx1, height=by2 - by1),
                polygon=poly,
                source=EvidenceSource.PADDLE,
                confidence=float(conf),
                text_supported=float(conf) >= 0.85 and any(c.isalnum() for c in str(text)),
            )
        )

    combined_blocks.append(
        DetectedBlock(
            rect=PixelRect(x=bx1, y=by1, width=bx2 - bx1, height=by2 - by1),
            confidence=float(conf),
        )
    )


def _precompute_paddle_page_det(
    paddle_engine: object | None,
    image_rgb: RgbImage,
) -> tuple[object | None, list[PixelRect]]:
    """Run PaddleOCR page-level detection once when split det/rec is supported."""
    if paddle_engine is None:
        return None, []
    if not (hasattr(paddle_engine, "text_detector") and hasattr(paddle_engine, "text_recognizer")):
        return None, []
    try:
        det_res = paddle_engine.ocr(image_rgb, det=True, rec=False, cls=False)  # type: ignore[attr-defined]
    except Exception:
        LOGGER.debug("PaddleOCR page-level pre-detection failed", exc_info=True)
        return None, []
    rects: list[PixelRect] = []
    if det_res and isinstance(det_res, list) and det_res[0]:
        h, w = image_rgb.shape[:2]
        for box in det_res[0]:
            try:
                pts = np.array(box, dtype=np.int32)
                bx, by, bw, bh = cv2.boundingRect(pts)
            except Exception:
                continue
            x1 = max(0, bx)
            y1 = max(0, by)
            x2 = min(w, bx + bw)
            y2 = min(h, by + bh)
            if x2 > x1 and y2 > y1:
                rects.append(PixelRect(x=x1, y=y1, width=x2 - x1, height=y2 - y1))
    return det_res, rects


def _apply_paddle_evidence(
    paddle_engine: object,
    image_rgb: RgbImage,
    ctd_prob: FloatMask,
    combined_prob: FloatMask,
    evidence_regions: list[TextEvidenceRegion],
    combined_blocks: list[DetectedBlock],
    *,
    precomputed_det_res: object | None = None,
) -> None:
    """Apply conservative PaddleOCR multi-angle text line corroboration and stamping."""
    h, w = image_rgb.shape[:2]
    try:
        use_split_det_rec = hasattr(paddle_engine, "text_detector") and hasattr(
            paddle_engine, "text_recognizer"
        )
        if use_split_det_rec:
            det_res = (
                precomputed_det_res
                if precomputed_det_res is not None
                else paddle_engine.ocr(image_rgb, det=True, rec=False, cls=False)  # type: ignore[attr-defined]
            )
            if not (det_res and det_res[0]):
                return
            for box in det_res[0]:
                pts = np.array(box, dtype=np.int32)
                bx, by, bw, bh = cv2.boundingRect(pts)
                pad = 6
                bx1 = max(0, bx - pad)
                by1 = max(0, by - pad)
                bx2 = min(w, bx + bw + pad)
                by2 = min(h, by + bh + pad)

                box_area = max((bx2 - bx1) * (by2 - by1), 1)
                covered = 0
                for ev in evidence_regions:
                    ox1 = max(bx1, ev.rect.x)
                    oy1 = max(by1, ev.rect.y)
                    ox2 = min(bx2, ev.rect.x + ev.rect.width)
                    oy2 = min(by2, ev.rect.y + ev.rect.height)
                    if ox2 > ox1 and oy2 > oy1:
                        ev.source = EvidenceSource.BOTH
                        covered += (ox2 - ox1) * (oy2 - oy1)
                if covered * 2 >= box_area:
                    continue

                rec_crop = image_rgb[by1:by2, bx1:bx2]
                if rec_crop.size == 0:
                    continue
                rec_res = paddle_engine.ocr(rec_crop, det=False, rec=True, cls=False)  # type: ignore[attr-defined]
                _text, conf = _extract_paddle_rec_text_conf(rec_res)
                _stamp_uncovered_paddle_box(
                    image_rgb,
                    ctd_prob,
                    combined_prob,
                    evidence_regions,
                    combined_blocks,
                    pts,
                    bx1,
                    by1,
                    bx2,
                    by2,
                    _text,
                    conf,
                )
            return

        paddle_res = paddle_engine.ocr(image_rgb, cls=True)  # type: ignore[attr-defined]
        if not (paddle_res and paddle_res[0]):
            return
        for line in paddle_res[0]:
            box, (_text, conf) = line
            pts = np.array(box, dtype=np.int32)
            bx, by, bw, bh = cv2.boundingRect(pts)
            pad = 6
            bx1 = max(0, bx - pad)
            by1 = max(0, by - pad)
            bx2 = min(w, bx + bw + pad)
            by2 = min(h, by + bh + pad)

            # Covered boxes only corroborate existing evidence. Stamping and
            # re-blocking them flooded blocks 23->96 with paddle on (2026-11-18
            # page sweep) and flipped a user-repaired region back to review.
            # Uncovered areas keep the additive stamps, regions, and blocks below.
            box_area = max((bx2 - bx1) * (by2 - by1), 1)
            covered = 0
            for ev in evidence_regions:
                ox1 = max(bx1, ev.rect.x)
                oy1 = max(by1, ev.rect.y)
                ox2 = min(bx2, ev.rect.x + ev.rect.width)
                oy2 = min(by2, ev.rect.y + ev.rect.height)
                if ox2 > ox1 and oy2 > oy1:
                    ev.source = EvidenceSource.BOTH
                    ev.confidence = max(ev.confidence, float(conf))
                    covered += (ox2 - ox1) * (oy2 - oy1)
            if covered * 2 >= box_area:
                continue

            _stamp_uncovered_paddle_box(
                image_rgb,
                ctd_prob,
                combined_prob,
                evidence_regions,
                combined_blocks,
                pts,
                bx1,
                by1,
                bx2,
                by2,
                str(_text),
                float(conf),
            )
    except Exception:
        LOGGER.debug("PaddleOCR text detection failed", exc_info=True)


def _apply_corroborated_skin_tattoos(
    image_rgb: RgbImage,
    combined_prob: FloatMask,
    combined_blocks: list[DetectedBlock],
) -> FloatMask:
    """Promote skin-tone marks only when corroborated by nearby CTD/Paddle evidence."""
    tattoo_mask = _detect_skin_tattoos(image_rgb)
    text_evidence = _binary_text_seed(combined_prob, threshold=0.35)
    corroborated_tattoos = _fuse_strokes_with_text_seed(
        tattoo_mask,
        text_evidence,
        support_radius=3,
    )
    if np.count_nonzero(corroborated_tattoos) > 0:
        combined_prob = np.maximum(
            combined_prob,
            (corroborated_tattoos > 0).astype(np.float32) * 0.90,
        )
        num_t, _, t_stats, _ = cv2.connectedComponentsWithStats(
            corroborated_tattoos,
            connectivity=8,
        )
        for t_id in range(1, num_t):
            tx = int(t_stats[t_id, cv2.CC_STAT_LEFT])
            ty = int(t_stats[t_id, cv2.CC_STAT_TOP])
            tw = int(t_stats[t_id, cv2.CC_STAT_WIDTH])
            th = int(t_stats[t_id, cv2.CC_STAT_HEIGHT])
            if t_stats[t_id, cv2.CC_STAT_AREA] >= 30:
                t_rect = PixelRect(x=tx, y=ty, width=tw, height=th)
                if should_keep_tattoo_block(t_rect, combined_blocks):
                    combined_blocks.append(
                        DetectedBlock(
                            rect=t_rect,
                            confidence=0.75,
                        )
                    )
    return combined_prob
