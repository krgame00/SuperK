"""Diagnose where HybridTextDetector blocks originate on real manga pages.

Breaks down final `HybridTextDetector.detect()` block counts into the four
exact production sources without modifying `app/detector.py`:
  1. CTD raw blocks -> merged (max_gap=40)
  2. Segmentation-recovered blocks (detector.py lines 276-330) -> merged + seed filter
  3. PaddleOCR uncovered blocks (detector.py lines 458-558)
  4. Corroborated skin-tattoo connected components (detector.py lines 564-592)

Also reports three diagnostic counters on the final output:
  - `contained_90pct`: boxes >= 90% covered by a strictly larger box
  - `conf_lt_035`: boxes with confidence < 0.35
  - `low_seed_density`: boxes whose local seed ratio (prob >= 0.25) is < 0.05

Usage:
    python ocr-service/scripts/diagnose_detector_sources.py --image ocr-service/tests/golden/page_10.png
    python ocr-service/scripts/diagnose_detector_sources.py --dir ocr-service/tests/golden
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.detector import (
    DetectedBlock,
    HybridTextDetector,
    _binary_text_seed,
    _has_glyph_support,
    _merge_adjacent_blocks,
)
from app.schemas import PixelRect

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp"}


@dataclass
class DetectorSourceBreakdown:
    name: str
    width: int
    height: int
    elapsed_ms: float
    ctd_raw: int
    ctd_merged: int
    seg_recovered: int
    ctd_plus_seg_final: int
    paddle_added: int
    tattoo_cc_added: int
    total_final: int
    contained_90pct: int
    conf_lt_035: int
    low_seed_density: int


def count_contained_boxes(blocks: list[DetectedBlock], threshold: float = 0.90) -> int:
    """Count boxes whose area is >= `threshold` covered by another strictly larger box."""
    rects = [
        (b.rect.x, b.rect.y, b.rect.x + b.rect.width, b.rect.y + b.rect.height)
        for b in blocks
    ]
    areas = [max(1, (x2 - x1) * (y2 - y1)) for x1, y1, x2, y2 in rects]
    contained = 0
    for i, (ax1, ay1, ax2, ay2) in enumerate(rects):
        a_area = areas[i]
        for j, (bx1, by1, bx2, by2) in enumerate(rects):
            if i == j or areas[j] <= a_area:
                continue
            ox1, oy1 = max(ax1, bx1), max(ay1, by1)
            ox2, oy2 = min(ax2, bx2), min(ay2, by2)
            if ox2 > ox1 and oy2 > oy1:
                inter = (ox2 - ox1) * (oy2 - oy1)
                if inter / a_area >= threshold:
                    contained += 1
                    break
    return contained


def count_low_seed_density(
    blocks: list[DetectedBlock],
    mask_probability: np.ndarray,
    *,
    prob_threshold: float = 0.25,
    density_threshold: float = 0.05,
) -> int:
    """Count boxes whose local text seed density is below `density_threshold`."""
    h, w = mask_probability.shape[:2]
    low = 0
    for b in blocks:
        x1 = max(0, b.rect.x)
        y1 = max(0, b.rect.y)
        x2 = min(w, b.rect.x + b.rect.width)
        y2 = min(h, b.rect.y + b.rect.height)
        local_prob = mask_probability[y1:y2, x1:x2]
        if local_prob.size == 0:
            low += 1
            continue
        seed = _binary_text_seed(local_prob, threshold=prob_threshold)
        density = float(np.count_nonzero(seed)) / float(local_prob.size)
        if density < density_threshold:
            low += 1
    return low


def _count_seg_recovery(
    image_rgb: np.ndarray,
    prob: np.ndarray,
    merged_blocks: list[DetectedBlock],
) -> list[DetectedBlock]:
    """Mirror `HybridTextDetector.detect()` lines 276-330 to count seg-recovered blocks."""
    h, w = image_rgb.shape[:2]
    seed_uncovered = (prob >= 0.25).astype(np.uint8) * 255
    for b in merged_blocks:
        seed_uncovered[
            b.rect.y : b.rect.y + b.rect.height,
            b.rect.x : b.rect.x + b.rect.width,
        ] = 0

    close_k = cv2.getStructuringElement(cv2.MORPH_RECT, (15, 25))
    uncovered_closed = cv2.morphologyEx(seed_uncovered, cv2.MORPH_CLOSE, close_k)
    num_cc, labels, stats, _ = cv2.connectedComponentsWithStats(uncovered_closed, connectivity=8)
    recovered: list[DetectedBlock] = []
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

        comp_mask = labels[by : by + bh, bx : bx + bw] == i
        if np.any(comp_mask):
            comp_prob = float(np.mean(prob[by : by + bh, bx : bx + bw][comp_mask]))
        else:
            comp_prob = float(np.mean(prob[by : by + bh, bx : bx + bw]))

        crop_ycrcb = cv2.cvtColor(crop, cv2.COLOR_RGB2YCrCb)
        crop_cr = crop_ycrcb[:, :, 1]
        crop_cb = crop_ycrcb[:, :, 2]
        crop_skin = (crop_cr >= 135) & (crop_cr <= 170) & (crop_cb >= 85) & (crop_cb <= 125)
        skin_ratio = float(np.count_nonzero(crop_skin)) / max(crop_skin.size, 1)

        is_valid = lap_var > 120 and edge_density > 0.02 and comp_prob >= 0.25
        if skin_ratio > 0.25:
            is_valid = is_valid and lap_var > 2000.0 and edge_density > 0.08
        else:
            is_valid = is_valid and lap_var > 300.0

        if is_valid:
            pad = 6
            rx = max(0, bx - pad)
            ry = max(0, by - pad)
            rw = min(w - rx, bw + pad * 2)
            rh = min(h - ry, bh + pad * 2)
            cand = DetectedBlock(rect=PixelRect(x=rx, y=ry, width=rw, height=rh), confidence=comp_prob)
            if _has_glyph_support(prob, cand):
                recovered.append(cand)
    return recovered


def diagnose_image(
    img_path: Path,
    detector: Any,
) -> DetectorSourceBreakdown:
    """Measure per-source block counts on a single image using `detector`."""
    bgr = cv2.imread(str(img_path))
    if bgr is None:
        raise ValueError(f"Could not read image: {img_path}")
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    h, w = rgb.shape[:2]

    t0 = time.perf_counter()
    # 1. CTD stage (mirrors HybridTextDetector lines 268-348)
    ctd_res = detector.ctd_detector.detect(rgb)
    ctd_raw = len(ctd_res.blocks)
    ctd_merged_blocks = _merge_adjacent_blocks(ctd_res.blocks, max_gap=40)
    ctd_merged = len(ctd_merged_blocks)

    seg_blocks = _count_seg_recovery(rgb, ctd_res.mask_probability, ctd_merged_blocks)
    seg_recovered = len(seg_blocks)
    merged_after_seg = (
        _merge_adjacent_blocks(ctd_merged_blocks + seg_blocks, max_gap=30)
        if seg_blocks
        else list(ctd_merged_blocks)
    )

    ctd_plus_seg_filtered: list[DetectedBlock] = []
    for b in merged_after_seg:
        pad = 6
        bx1 = max(0, b.rect.x - pad)
        by1 = max(0, b.rect.y - pad)
        bx2 = min(w, b.rect.x + b.rect.width + pad)
        by2 = min(h, b.rect.y + b.rect.height + pad)
        local_seed = _binary_text_seed(ctd_res.mask_probability[by1:by2, bx1:bx2], threshold=0.25)
        if np.any(local_seed):
            ctd_plus_seg_filtered.append(b)
    ctd_plus_seg_final = len(ctd_plus_seg_filtered)

    # 2. Run actual HybridTextDetector.detect() for exact production total
    full_res = detector.detect(rgb)
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    # 3. Run HybridTextDetector without Paddle to isolate Paddle vs tattoo-CC additions
    saved_paddle = getattr(detector, "paddle_engine", None)
    if saved_paddle is not None:
        detector.paddle_engine = None
        try:
            no_paddle_res = detector.detect(rgb)
        finally:
            detector.paddle_engine = saved_paddle
        tattoo_cc_added = max(0, len(no_paddle_res.blocks) - ctd_plus_seg_final)
        paddle_added = max(0, len(full_res.blocks) - len(no_paddle_res.blocks))
    else:
        paddle_added = 0
        tattoo_cc_added = max(0, len(full_res.blocks) - ctd_plus_seg_final)

    final_blocks = full_res.blocks
    return DetectorSourceBreakdown(
        name=img_path.name,
        width=w,
        height=h,
        elapsed_ms=elapsed_ms,
        ctd_raw=ctd_raw,
        ctd_merged=ctd_merged,
        seg_recovered=seg_recovered,
        ctd_plus_seg_final=ctd_plus_seg_final,
        paddle_added=paddle_added,
        tattoo_cc_added=tattoo_cc_added,
        total_final=len(final_blocks),
        contained_90pct=count_contained_boxes(final_blocks, threshold=0.90),
        conf_lt_035=sum(1 for b in final_blocks if float(b.confidence) < 0.35),
        low_seed_density=count_low_seed_density(final_blocks, ctd_res.mask_probability),
    )


def _build_default_detector(enable_paddle: bool) -> HybridTextDetector:
    from app.model_store import ModelStore
    from app.settings import Settings

    settings = Settings()
    manifest_path = settings.model_dir / "manifest.json"
    store = (
        ModelStore.from_manifest(settings.model_dir, manifest_path)
        if manifest_path.exists()
        else ModelStore(settings.model_dir, {})
    )
    return HybridTextDetector.from_model_store(store, enable_paddle=enable_paddle)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Diagnose per-source block counts in HybridTextDetector (CTD / seg-recovery / Paddle / tattoo-CC)"
    )
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--image", type=Path, help="Single manga page image to diagnose")
    target.add_argument("--dir", type=Path, help="Directory of manga page images to diagnose")
    parser.add_argument("--no-paddle", action="store_true", help="Disable PaddleOCR fallback")
    parser.add_argument("--output", type=Path, default=None, help="Optional JSON report path")
    args = parser.parse_args()

    if args.image is not None:
        if not args.image.is_file():
            raise FileNotFoundError(f"Image not found: {args.image}")
        images = [args.image]
    else:
        if not args.dir.is_dir():
            raise FileNotFoundError(f"Directory not found: {args.dir}")
        images = sorted(
            p for p in args.dir.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXTS
        )
        if not images:
            raise ValueError(f"No images found in {args.dir}")

    detector = _build_default_detector(enable_paddle=not args.no_paddle)
    rows: list[DetectorSourceBreakdown] = []
    try:
        for img_path in images:
            rows.append(diagnose_image(img_path, detector))
    finally:
        detector.unload()

    print(
        "| Page | CTD raw | CTD merged | Seg rec | CTD+Seg final | Paddle+ | TattooCC+ "
        "| Total | Contained>=90% | conf<0.35 | seed<5% |"
    )
    print("| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |")
    for r in rows:
        print(
            f"| {r.name} | {r.ctd_raw} | {r.ctd_merged} | {r.seg_recovered} "
            f"| {r.ctd_plus_seg_final} | {r.paddle_added} | {r.tattoo_cc_added} "
            f"| {r.total_final} | {r.contained_90pct} | {r.conf_lt_035} | {r.low_seed_density} |"
        )

    if args.output is not None:
        args.output.write_text(
            json.dumps([asdict(r) for r in rows], indent=2) + "\n",
            encoding="utf-8",
        )


if __name__ == "__main__":
    main()
