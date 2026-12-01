"""Export draft ground-truth `<stem>.json` files and annotated preview images for OCR Golden Dataset.

Usage:
    python ocr-service/scripts/export_golden_draft.py --dir ocr-service/tests/golden

Workflow:
    1. Place 5-10 real manga pages in `<dir>`.
    2. Run this script to generate draft `<stem>.json` files (compatible with
       `benchmark_detector.py --dir`) and numbered box previews in `<dir>/_previews/`.
    3. Visually inspect `_previews/<stem>_preview.png`, edit `<stem>.json` to fix
       any missed or false-positive boxes, and change `"status"` from `"draft"` to
       `"reviewed"`.
    4. Run `benchmark_detector.py --dir <dir> --output <dir>/baseline.json` to lock
       the baseline Precision / Recall / F1 and latency.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.detector import DetectionResult, HybridTextDetector

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp"}


@dataclass
class DraftExportRow:
    name: str
    width: int
    height: int
    elapsed_ms: float
    boxes_exported: int
    json_path: str
    preview_path: str
    skipped_existing_json: bool = False


def boxes_from_detection(
    det: DetectionResult,
    *,
    min_conf: float = 0.0,
) -> tuple[list[list[int]], list[float]]:
    """Convert `DetectionResult.blocks` to sorted `[x1, y1, x2, y2]` boxes and confidences."""
    items: list[tuple[int, int, int, int, float]] = []
    for block in det.blocks:
        conf = float(getattr(block, "confidence", 1.0))
        if conf < min_conf:
            continue
        x1 = int(block.rect.x)
        y1 = int(block.rect.y)
        x2 = int(block.rect.x + block.rect.width)
        y2 = int(block.rect.y + block.rect.height)
        items.append((x1, y1, x2, y2, round(conf, 4)))

    # Deterministic top-to-bottom, right-to-left ordering for easier manual review
    items.sort(key=lambda item: (item[1], -item[0], item[3], item[2]))
    boxes = [[x1, y1, x2, y2] for x1, y1, x2, y2, _ in items]
    confidences = [conf for _, _, _, _, conf in items]
    return boxes, confidences


def render_preview_image(
    rgb: np.ndarray,
    boxes: list[list[int]],
    confidences: list[float] | None = None,
) -> np.ndarray:
    """Draw numbered green boxes + confidence tags onto a copy of the RGB page."""
    canvas = rgb.copy()
    h, w = canvas.shape[:2]
    thickness = max(2, min(4, round(max(w, h) / 600)))
    font = cv2.FONT_HERSHEY_SIMPLEX
    font_scale = max(0.45, min(0.85, max(w, h) / 1800.0))

    for idx, box in enumerate(boxes):
        x1, y1, x2, y2 = (int(v) for v in box[:4])
        cv2.rectangle(canvas, (x1, y1), (x2, y2), (24, 196, 72), thickness)
        conf_suffix = f" {confidences[idx]:.2f}" if confidences and idx < len(confidences) else ""
        label = f"#{idx}{conf_suffix}"
        (tw, th), baseline = cv2.getTextSize(label, font, font_scale, 1)
        label_y = y1 - 6 if y1 - th - 8 >= 0 else min(h - 4, y1 + th + 6)
        bg_top = max(0, label_y - th - 3)
        bg_bottom = min(h, label_y + baseline + 2)
        bg_left = max(0, x1)
        bg_right = min(w, x1 + tw + 8)
        cv2.rectangle(canvas, (bg_left, bg_top), (bg_right, bg_bottom), (16, 130, 48), -1)
        cv2.putText(
            canvas,
            label,
            (bg_left + 4, max(th + 2, label_y)),
            font,
            font_scale,
            (255, 255, 255),
            1,
            cv2.LINE_AA,
        )

    return canvas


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


def export_golden_drafts(
    image_dir: Path,
    preview_dir: Path | None = None,
    *,
    detector: Any | None = None,
    enable_paddle: bool = True,
    overwrite: bool = False,
    min_conf: float = 0.0,
) -> list[DraftExportRow]:
    """Run detector on every top-level image in `image_dir`, writing `<stem>.json` + preview PNG."""
    if not image_dir.is_dir():
        raise FileNotFoundError(f"Golden image directory not found: {image_dir}")

    images = sorted(
        p for p in image_dir.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXTS
    )
    if not images:
        raise ValueError(f"No image files found in {image_dir}")

    resolved_preview_dir = preview_dir if preview_dir is not None else image_dir / "_previews"
    resolved_preview_dir.mkdir(parents=True, exist_ok=True)

    owns_detector = detector is None
    active_detector = _build_default_detector(enable_paddle) if owns_detector else detector

    rows: list[DraftExportRow] = []
    try:
        for img_path in images:
            bgr = cv2.imread(str(img_path))
            if bgr is None:
                continue
            rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
            h, w = rgb.shape[:2]

            json_path = img_path.with_suffix(".json")
            preview_path = resolved_preview_dir / f"{img_path.stem}_preview.png"

            if json_path.exists() and not overwrite:
                existing = json.loads(json_path.read_text(encoding="utf-8"))
                raw_boxes = existing.get("boxes", existing) if isinstance(existing, dict) else existing
                existing_boxes = [[int(v) for v in box[:4]] for box in raw_boxes]
                existing_confs = (
                    existing.get("draft_confidences") if isinstance(existing, dict) else None
                )
                preview_rgb = render_preview_image(rgb, existing_boxes, existing_confs)
                cv2.imwrite(str(preview_path), cv2.cvtColor(preview_rgb, cv2.COLOR_RGB2BGR))
                rows.append(
                    DraftExportRow(
                        name=img_path.name,
                        width=w,
                        height=h,
                        elapsed_ms=0.0,
                        boxes_exported=len(existing_boxes),
                        json_path=str(json_path),
                        preview_path=str(preview_path),
                        skipped_existing_json=True,
                    )
                )
                continue

            t0 = time.perf_counter()
            det = active_detector.detect(rgb)
            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

            boxes, confidences = boxes_from_detection(det, min_conf=min_conf)
            payload = {
                "status": "draft",
                "image": img_path.name,
                "width": w,
                "height": h,
                "boxes": boxes,
                "draft_confidences": confidences,
            }
            json_path.write_text(
                json.dumps(payload, indent=2, ensure_ascii=False) + "\n",
                encoding="utf-8",
            )

            preview_rgb = render_preview_image(rgb, boxes, confidences)
            cv2.imwrite(str(preview_path), cv2.cvtColor(preview_rgb, cv2.COLOR_RGB2BGR))

            rows.append(
                DraftExportRow(
                    name=img_path.name,
                    width=w,
                    height=h,
                    elapsed_ms=elapsed_ms,
                    boxes_exported=len(boxes),
                    json_path=str(json_path),
                    preview_path=str(preview_path),
                    skipped_existing_json=False,
                )
            )
    finally:
        if owns_detector and hasattr(active_detector, "unload"):
            active_detector.unload()

    return rows


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Export draft <stem>.json ground-truth boxes and annotated preview PNGs for OCR Golden Dataset"
    )
    parser.add_argument(
        "--dir",
        type=Path,
        required=True,
        help="Directory containing real manga page images",
    )
    parser.add_argument(
        "--preview-dir",
        type=Path,
        default=None,
        help="Optional directory for annotated preview PNGs (default: <dir>/_previews)",
    )
    parser.add_argument(
        "--overwrite",
        action="store_true",
        help="Overwrite existing <stem>.json files (default: preserve existing JSON and refresh preview only)",
    )
    parser.add_argument(
        "--no-paddle",
        action="store_true",
        help="Disable PaddleOCR fallback when running HybridTextDetector",
    )
    parser.add_argument(
        "--min-conf",
        type=float,
        default=0.0,
        help="Minimum block confidence to include in draft boxes (default: 0.0)",
    )
    args = parser.parse_args()

    rows = export_golden_drafts(
        args.dir,
        args.preview_dir,
        enable_paddle=not args.no_paddle,
        overwrite=args.overwrite,
        min_conf=args.min_conf,
    )
    print("| Page | Size | Time (ms) | Boxes | JSON Status | Preview |")
    print("| :--- | :---: | :---: | :---: | :---: | :--- |")
    for r in rows:
        status = "preserved" if r.skipped_existing_json else "draft-written"
        print(
            f"| {r.name} | {r.width}x{r.height} | {r.elapsed_ms:.2f} "
            f"| {r.boxes_exported} | {status} | {Path(r.preview_path).name} |"
        )


if __name__ == "__main__":
    main()
