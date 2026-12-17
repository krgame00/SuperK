r"""Measure per-stage scan/clean speed on real golden manga pages.

Usage:
    .\.venv\Scripts\python.exe scripts\benchmark_speed.py --label before-dml-fp32 --limit 5
    .\.venv\Scripts\python.exe scripts\benchmark_speed.py --label after-cuda-fp16 --limit 5
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from time import perf_counter

import numpy as np
from PIL import Image

SERVICE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVICE_ROOT))

from scripts.benchmark import build_pipeline  # noqa: E402


def _golden_images(limit: int) -> list[Path]:
    golden_dir = SERVICE_ROOT / "tests" / "golden"
    images = sorted(
        p for p in golden_dir.iterdir()
        if p.is_file() and p.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}
    )
    return images[:limit] if limit > 0 else images


def main() -> int:
    parser = argparse.ArgumentParser(description="Benchmark SuperK OCR + Cleaning speed per stage.")
    parser.add_argument("--label", default="run", help="Snapshot label saved to benchmark-results/")
    parser.add_argument("--limit", type=int, default=5, help="Number of golden pages to benchmark (0 = all)")
    args = parser.parse_args()

    pages = _golden_images(args.limit)
    if not pages:
        print("No golden images found in tests/golden/", file=sys.stderr)
        return 1

    t_init = perf_counter()
    pipeline = build_pipeline(SERVICE_ROOT, "lama-large")
    init_ms = round((perf_counter() - t_init) * 1000.0, 1)

    det_providers = getattr(getattr(pipeline.detector, "ctd_detector", pipeline.detector), "providers", [])
    lama_cleaner = pipeline.cleaners.get("lama-large")
    lama_providers = getattr(lama_cleaner, "providers", [])
    fp16_active = (SERVICE_ROOT / "models" / "anime-manga-big-lama-fp16.onnx").is_file()

    print(f"=== SuperK Speed Benchmark [{args.label}] ===")
    print(f"Pipeline init:  {init_ms:.1f} ms")
    print(f"CTD providers:  {det_providers}")
    print(f"LaMa providers: {lama_providers} (FP16 model present: {fp16_active})")
    print("-" * 78)
    print(
        f"{'Page':<14} {'Detect':>8} {'Refine':>8} {'Clean':>8} "
        f"{'Verify':>8} {'Total':>9} {'Regions':>8} {'LaMa':>5}"
    )

    rows: list[dict[str, object]] = []
    for idx, page_path in enumerate(pages):
        with Image.open(page_path) as im:
            rgb = np.asarray(im.convert("RGB"))
        out = pipeline.run(rgb)
        t = out.timings_ms
        row = {
            "page": page_path.name,
            "detect_ms": int(t.get("detect", 0)),
            "refine_ms": int(t.get("refine", 0)),
            "clean_ms": int(t.get("clean_ms", t.get("clean", 0))),
            "verify_ms": int(t.get("verification_ms", t.get("verify", 0))),
            "total_ms": int(t.get("total", 0)),
            "regions": len(out.regions),
            "lama_calls": int(t.get("lama_inference_count", 0)),
            "warmup": idx == 0,
        }
        rows.append(row)
        tag = " (warmup)" if idx == 0 else ""
        print(
            f"{row['page']:<14} {row['detect_ms']:>7}ms {row['refine_ms']:>7}ms "
            f"{row['clean_ms']:>7}ms {row['verify_ms']:>7}ms {row['total_ms']:>8}ms "
            f"{row['regions']:>8} {row['lama_calls']:>5}{tag}"
        )

    steady = [r for r in rows if not r["warmup"]] or rows
    avg = {
        k: round(sum(int(r[k]) for r in steady) / len(steady), 1)
        for k in ("detect_ms", "refine_ms", "clean_ms", "verify_ms", "total_ms")
    }
    print("-" * 78)
    print(
        f"{'AVG (steady)':<14} {avg['detect_ms']:>7.0f}ms {avg['refine_ms']:>7.0f}ms "
        f"{avg['clean_ms']:>7.0f}ms {avg['verify_ms']:>7.0f}ms {avg['total_ms']:>8.0f}ms"
    )

    out_dir = SERVICE_ROOT / "benchmark-results"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_file = out_dir / f"speed_{args.label}.json"
    out_file.write_text(
        json.dumps(
            {
                "label": args.label,
                "init_ms": init_ms,
                "ctd_providers": det_providers,
                "lama_providers": lama_providers,
                "fp16_active": fp16_active,
                "steady_avg_ms": avg,
                "pages": rows,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"\nSaved benchmark snapshot: {out_file}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
