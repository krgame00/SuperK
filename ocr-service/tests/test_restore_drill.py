"""Automated Restore Drill for SQLite jobs.db corruption & client job recovery (PR-F02 / PR-C19)."""

from __future__ import annotations

import io
import json
import sqlite3
import time
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image

from app.api import create_app
from app.pipeline import PipelineOutput
from app.schemas import (
    AutomaticAction,
    CleanerRoute,
    PageRole,
    PixelRect,
    RegionRecord,
    RegionStatus,
    TextRole,
)
from app.settings import Settings


def _make_png(width: int = 16, height: int = 16, mode: str = "RGB", color=240) -> bytes:
    buf = io.BytesIO()
    Image.new(mode, (width, height), color).save(buf, format="PNG")
    return buf.getvalue()


class _MinimalPipeline:
    def run(self, image_rgb: np.ndarray, progress_callback=None, cleaning_mode="safe") -> PipelineOutput:
        h, w = image_rgb.shape[:2]
        return PipelineOutput(
            source_image=image_rgb.copy(),
            clean_image=image_rgb.copy(),
            mask=np.zeros((h, w), np.uint8),
            review_mask=np.zeros((h, w), np.uint8),
            protected_mask=np.zeros((h, w), np.uint8),
            regions=[
                RegionRecord(
                    id="region-1",
                    rect=PixelRect(x=2, y=2, width=10, height=10),
                    route=CleanerRoute.FLAT,
                    confidence=0.95,
                    status=RegionStatus.READY,
                    residual_score=0.0,
                    damage_score=0.0,
                    page_role=PageRole.COMIC,
                    text_role=TextRole.DIALOGUE,
                    eligibility_confidence=0.95,
                    automatic_action=AutomaticAction.CLEAN,
                    protection_reasons=[],
                )
            ],
            timings_ms={"total": 1},
        )


def test_sqlite_corruption_quarantine_and_client_restore_drill(tmp_path: Path) -> None:
    cache_dir = tmp_path / "cache"
    app1 = create_app(
        settings=Settings(cache_dir=cache_dir),
        pipeline_factory=lambda: _MinimalPipeline(),
    )

    with TestClient(app1) as client1:
        res = client1.post(
            "/v1/jobs",
            files={"image": ("page.png", _make_png(), "image/png")},
        )
        assert res.status_code == 202
        job_id = res.json()["job_id"]
        for _ in range(50):
            snap = client1.get(f"/v1/jobs/{job_id}").json()
            if snap["status"] == "succeeded":
                break
            time.sleep(0.02)
        assert snap["status"] == "succeeded"

        # Capture client-side durable assets before disaster
        source_bytes = client1.get(f"/v1/jobs/{job_id}/assets/source.png").content
        clean_bytes = client1.get(f"/v1/jobs/{job_id}/assets/clean.png").content
        mask_bytes = client1.get(f"/v1/jobs/{job_id}/assets/mask.png").content
        review_bytes = client1.get(f"/v1/jobs/{job_id}/assets/review-mask.png").content
        protected_bytes = client1.get(f"/v1/jobs/{job_id}/assets/protected-mask.png").content
        result_payload = client1.get(f"/v1/jobs/{job_id}/result").json()

    # Simulate catastrophic SQLite corruption on disk
    db_path = cache_dir / "jobs.db"
    assert db_path.exists()
    db_path.write_bytes(b"NOT A VALID SQLITE DATABASE FILE" * 64)

    # Restart service -> must quarantine corrupt DB, re-init schema v1, and restore job
    app2 = create_app(
        settings=Settings(cache_dir=cache_dir),
        pipeline_factory=lambda: _MinimalPipeline(),
    )
    quarantined = list(cache_dir.glob("jobs.db.corrupt-*"))
    assert len(quarantined) == 1

    conn = sqlite3.connect(str(db_path))
    try:
        user_version = conn.execute("PRAGMA user_version;").fetchone()[0]
        journal_mode = conn.execute("PRAGMA journal_mode;").fetchone()[0]
    finally:
        conn.close()
    assert user_version == 2
    assert str(journal_mode).lower() == "wal"

    with TestClient(app2) as client2:
        restore_resp = client2.post(
            "/v1/jobs/restore",
            files={
                "source": ("source.png", source_bytes, "image/png"),
                "clean": ("clean.png", clean_bytes, "image/png"),
                "mask": ("mask.png", mask_bytes, "image/png"),
                "review_mask": ("review-mask.png", review_bytes, "image/png"),
                "protected_mask": ("protected-mask.png", protected_bytes, "image/png"),
            },
            data={
                "job_id": job_id,
                "regions": json.dumps(result_payload["regions"]),
            },
        )
        assert restore_resp.status_code == 200
        restored_result = client2.get(f"/v1/jobs/{job_id}/result")
        assert restored_result.status_code == 200
        assert restored_result.json()["regions"][0]["id"] == "region-1"
