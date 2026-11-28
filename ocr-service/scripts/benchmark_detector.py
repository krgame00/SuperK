"""Benchmark Harness for SuperK OCR Detector & Mask Refiner.

Two honest modes:
  1. Real Detector Benchmark (`--dir <folder>`):
     Loads the real `HybridTextDetector` from `ModelStore`, runs inference on
     every image in `<folder>`, and computes Precision/Recall/F1 against
     optional `<stem>.json` ground-truth boxes (`{"boxes": [[x1, y1, x2, y2], ...]}`).
  2. Merge & Mask Refinement Smoke Test (`--smoke`):
     Runs without ONNX weights to measure `_merge_adjacent_blocks` and
     `refine_mask` latency and mask coverage only (does NOT report synthetic F1).
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from dataclasses import asdict, dataclass
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.detector import (
    DetectedBlock,
    DetectionResult,
    HybridTextDetector,
    LetterboxTransform,
    _merge_adjacent_blocks,
)
from app.mask_refiner import refine_mask
from app.schemas import PixelRect

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp"}


@dataclass
class SmokeBenchmarkRow:
    name: str
    width: int
    height: int
    elapsed_ms: float
    blocks_in: int
    blocks_merged: int
    mask_coverage_pct: float


@dataclass
class RealDetectorRow:
    name: str
    width: int
    height: int
    elapsed_ms: float
    blocks_detected: int
    mask_coverage_pct: float
    gt_boxes: int | None = None
    precision: float | None = None
    recall: float | None = None
    f1: float | None = None


def _box_iou(a: tuple[int, int, int, int], b: tuple[int, int, int, int]) -> float:
    x1, y1 = max(a[0], b[0]), max(a[1], b[1])
    x2, y2 = min(a[2], b[2]), min(a[3], b[3])
    inter = max(0, x2 - x1) * max(0, y2 - y1)
    if inter <= 0:
        return 0.0
    area_a = max(0, a[2] - a[0]) * max(0, a[3] - a[1])
    area_b = max(0, b[2] - b[0]) * max(0, b[3] - b[1])
    return inter / max(area_a + area_b - inter, 1e-6)


def evaluate_boxes(
    predicted: list[tuple[int, int, int, int]],
    ground_truth: list[tuple[int, int, int, int]],
    iou_threshold: float = 0.4,
) -> tuple[float, float, float]:
    if not ground_truth and not predicted:
        return 1.0, 1.0, 1.0
    if not predicted:
        return 0.0, 0.0, 0.0
    if not ground_truth:
        return 0.0, 1.0, 0.0

    matched_gt: set[int] = set()
    tp = 0
    for pb in predicted:
        best_idx = -1
        best_iou = 0.0
        for idx, gb in enumerate(ground_truth):
            if idx in matched_gt:
                continue
            iou = _box_iou(pb, gb)
            if iou >= iou_threshold and iou > best_iou:
                best_iou = iou
                best_idx = idx
        if best_idx >= 0:
            matched_gt.add(best_idx)
            tp += 1

    precision = tp / len(predicted)
    recall = tp / len(ground_truth)
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
    return round(precision, 4), round(recall, 4), round(f1, 4)


def run_merge_refine_smoke() -> list[SmokeBenchmarkRow]:
    """Measures only `_merge_adjacent_blocks` + `refine_mask` latency and mask coverage."""
    cases: list[tuple[str, np.ndarray, list[tuple[int, int, int, int]]]] = []

    img1 = np.full((600, 420, 3), 240, dtype=np.uint8)
    img1[::4, ::4] = 160
    cv2.ellipse(img1, (210, 160), (90, 60), 0, 0, 360, (255, 255, 255), -1)
    cv2.putText(img1, "HELLO", (150, 170), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (10, 10, 10), 2)
    cases.append(("01_bw_screentone_bubble", img1, [(145, 135, 275, 185)]))

    img2 = np.full((1600, 400, 3), 248, dtype=np.uint8)
    cv2.putText(img2, "TOP", (140, 120), cv2.FONT_HERSHEY_SIMPLEX, 1.1, (15, 15, 15), 2)
    cv2.putText(img2, "BOTTOM", (110, 1480), cv2.FONT_HERSHEY_SIMPLEX, 1.1, (15, 15, 15), 2)
    cases.append(("02_tall_webtoon_strip", img2, [(135, 85, 225, 130), (105, 1445, 280, 1490)]))

    img3 = np.full((500, 400, 3), 255, dtype=np.uint8)
    for y in range(100, 300, 34):
        cv2.rectangle(img3, (140, y), (160, y + 20), (15, 15, 15), -1)
        cv2.rectangle(img3, (175, y), (195, y + 20), (15, 15, 15), -1)
    cases.append(("03_vertical_columns", img3, [(138, 98, 162, 322), (173, 98, 197, 322)]))

    img4 = np.full((480, 360, 3), (235, 195, 175), dtype=np.uint8)
    cv2.circle(img4, (180, 220), 90, (220, 175, 155), -1)
    cases.append(("04_skin_negative_no_text", img4, []))

    rows: list[SmokeBenchmarkRow] = []
    for name, img, seed_boxes in cases:
        t0 = time.perf_counter()
        h, w = img.shape[:2]
        prob = np.zeros((h, w), dtype=np.float32)
        raw_blocks = []
        for x1, y1, x2, y2 in seed_boxes:
            prob[y1:y2, x1:x2] = 0.85
            raw_blocks.append(
                DetectedBlock(rect=PixelRect(x=x1, y=y1, width=x2 - x1, height=y2 - y1), confidence=0.9)
            )
        merged = _merge_adjacent_blocks(raw_blocks, max_gap=40)
        det = DetectionResult(
            mask_probability=prob,
            blocks=merged,
            scale=LetterboxTransform(w, h, 1024, min(1024 / w, 1024 / h), 0, 0),
        )
        refined = refine_mask(img, det)
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        cov = round(float(np.count_nonzero(refined.mask > 0)) / max(h * w, 1) * 100.0, 2)
        rows.append(
            SmokeBenchmarkRow(
                name=name,
                width=w,
                height=h,
                elapsed_ms=elapsed_ms,
                blocks_in=len(raw_blocks),
                blocks_merged=len(merged),
                mask_coverage_pct=cov,
            )
        )
    return rows


def run_real_detector_benchmark(image_dir: Path, enable_paddle: bool = True) -> list[RealDetectorRow]:
    if not image_dir.is_dir():
        raise FileNotFoundError(f"Benchmark image directory not found: {image_dir}")
    images = sorted(p for p in image_dir.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXTS)
    if not images:
        raise ValueError(f"No image files found in {image_dir}")

    from app.model_store import ModelStore
    from app.settings import Settings

    settings = Settings()
    # TextDetector reads ctd-fp16.onnx straight from model_dir; the manifest is
    # only consulted by ModelStore.ensure() as a fallback, so an empty manifest
    # is safe for a weights-on-disk setup.
    store = ModelStore(settings.model_dir, {})
    detector = HybridTextDetector.from_model_store(store, enable_paddle=enable_paddle)

    rows: list[RealDetectorRow] = []
    for img_path in images:
        bgr = cv2.imread(str(img_path))
        if bgr is None:
            continue
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        h, w = rgb.shape[:2]

        t0 = time.perf_counter()
        det = detector.detect(rgb)
        refined = refine_mask(rgb, det)
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        pred_boxes = [(b.rect.x, b.rect.y, b.rect.x + b.rect.width, b.rect.y + b.rect.height) for b in det.blocks]
        cov = round(float(np.count_nonzero(refined.mask > 0)) / max(h * w, 1) * 100.0, 2)

        gt_path = img_path.with_suffix(".json")
        gt_count: int | None = None
        prec = rec = f1 = None
        if gt_path.exists():
            payload = json.loads(gt_path.read_text(encoding="utf-8"))
            raw_gt = payload.get("boxes", payload) if isinstance(payload, dict) else payload
            gt_boxes = [tuple(int(v) for v in box[:4]) for box in raw_gt]
            gt_count = len(gt_boxes)
            prec, rec, f1 = evaluate_boxes(pred_boxes, gt_boxes)

        rows.append(
            RealDetectorRow(
                name=img_path.name,
                width=w,
                height=h,
                elapsed_ms=elapsed_ms,
                blocks_detected=len(pred_boxes),
                mask_coverage_pct=cov,
                gt_boxes=gt_count,
                precision=prec,
                recall=rec,
                f1=f1,
            )
        )
    detector.unload()
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description="SuperK OCR Detector Benchmark & Merge/Refine Smoke Harness")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--dir", type=Path, help="Run REAL HybridTextDetector benchmark on images in this directory")
    group.add_argument("--smoke", action="store_true", help="Run merge/refine smoke test (no ONNX detector)")
    parser.add_argument("--no-paddle", action="store_true", help="Disable PaddleOCR in --dir mode")
    parser.add_argument("--output", type=Path, default=None, help="Optional JSON report output path")
    args = parser.parse_args()

    if args.smoke:
        rows = run_merge_refine_smoke()
        print("| Smoke Case | Size | Time (ms) | Blocks In -> Merged | Mask % |")
        print("| :--- | :---: | :---: | :---: | :---: |")
        for r in rows:
            print(
                f"| {r.name} | {r.width}x{r.height} | {r.elapsed_ms:.2f}"
                f" | {r.blocks_in} -> {r.blocks_merged} | {r.mask_coverage_pct:.2f}% |"
            )
        if args.output:
            args.output.write_text(json.dumps([asdict(r) for r in rows], indent=2), encoding="utf-8")
        return

    rows = run_real_detector_benchmark(args.dir, enable_paddle=not args.no_paddle)
    print("| Page | Size | Time (ms) | Blocks | Mask % | GT | Precision | Recall | F1 |")
    print("| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |")
    for r in rows:
        print(
            f"| {r.name} | {r.width}x{r.height} | {r.elapsed_ms:.2f} | {r.blocks_detected} "
            f"| {r.mask_coverage_pct:.2f}% | {r.gt_boxes if r.gt_boxes is not None else '-'} "
            f"| {r.precision if r.precision is not None else '-'} "
            f"| {r.recall if r.recall is not None else '-'} "
            f"| {r.f1 if r.f1 is not None else '-'} |"
        )
    if args.output:
        args.output.write_text(json.dumps([asdict(r) for r in rows], indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
