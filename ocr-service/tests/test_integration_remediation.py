"""Regression tests for Integration Audit findings INT-F01 and INT-F05."""

from __future__ import annotations

import io
import re
import sqlite3
import time
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image

from app.api import create_app
from app.job_store_sqlite import SCHEMA_VERSION, JobSqliteStore
from app.pipeline import PipelineOutput
from app.schemas import (
    AutomaticAction,
    CleanerRoute,
    CleaningMode,
    ManualRegionAction,
    PageRole,
    PixelRect,
    RegionRecord,
    RegionStatus,
    TextRole,
)
from app.settings import Settings


def _make_png(w: int = 24, h: int = 16, mode: str = "RGB") -> bytes:
    buf = io.BytesIO()
    Image.new(mode, (w, h), 230).save(buf, format="PNG")
    return buf.getvalue()


class _CountingRetryPipeline:
    def __init__(self) -> None:
        self.run_calls = 0
        self.retry_calls = 0

    def run(
        self,
        image_rgb: np.ndarray,
        progress_callback=None,
        cleaning_mode: CleaningMode = CleaningMode.SAFE,
    ) -> PipelineOutput:
        self.run_calls += 1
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
                    rect=PixelRect(x=2, y=2, width=8, height=8),
                    route=CleanerRoute.FLAT,
                    confidence=0.95,
                    status=list(RegionStatus)[0],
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
            cleaning_mode=cleaning_mode,
        )

    def retry_region(
        self,
        output: PipelineOutput,
        region_id: str,
        mask: np.ndarray,
        cleaner: str,
        action: ManualRegionAction,
        root_text_mask: np.ndarray | None = None,
    ) -> PipelineOutput:
        self.retry_calls += 1
        return output


def _wait_done(client: TestClient, job_id: str) -> dict[str, object]:
    deadline = time.monotonic() + 3.0
    snap: dict[str, object] = {}
    while time.monotonic() < deadline:
        snap = client.get(f"/v1/jobs/{job_id}").json()
        if snap.get("status") in ("succeeded", "failed"):
            return snap
        time.sleep(0.02)
    return snap


def test_int_f01_idempotency_key_persists_across_restart_and_deduplicates_region_retry(
    tmp_path: Path,
) -> None:
    cache_dir = tmp_path / "cache"
    png = _make_png()
    mask_png = _make_png(mode="L")

    pipe1 = _CountingRetryPipeline()
    app1 = create_app(
        settings=Settings(cache_dir=cache_dir, model_idle_timeout_seconds=0.0),
        pipeline_factory=lambda: pipe1,
    )
    with TestClient(app1) as c1:
        r1 = c1.post(
            "/v1/jobs",
            headers={"Idempotency-Key": "op-durable-001"},
            files={"image": ("p1.png", png, "image/png")},
            data={"project_id": "proj-int"},
        )
        assert r1.status_code == 202
        jid1 = r1.json()["job_id"]
        assert _wait_done(c1, jid1)["status"] == "succeeded"

        # Region retry deduplication with identical Idempotency-Key
        rr1 = c1.post(
            f"/v1/jobs/{jid1}/regions/region-1/retry",
            headers={"Idempotency-Key": "retry-key-1"},
            files={"mask": ("mask.png", mask_png, "image/png")},
            data={"cleaner": "flat", "action": "force-clean"},
        )
        rr2 = c1.post(
            f"/v1/jobs/{jid1}/regions/region-1/retry",
            headers={"Idempotency-Key": "retry-key-1"},
            files={"mask": ("mask.png", mask_png, "image/png")},
            data={"cleaner": "flat", "action": "force-clean"},
        )
        assert rr1.status_code == 202
        assert rr2.status_code == 202
        assert rr1.json()["job_id"] == rr2.json()["job_id"]
        assert _wait_done(c1, rr1.json()["job_id"])["status"] == "succeeded"
        assert pipe1.run_calls == 1
        assert pipe1.retry_calls == 1

    # Fresh process reading the same SQLite DB & disk cache (simulates restart / Modal cold start)
    pipe2 = _CountingRetryPipeline()
    app2 = create_app(
        settings=Settings(cache_dir=cache_dir, model_idle_timeout_seconds=0.0),
        pipeline_factory=lambda: pipe2,
    )
    with TestClient(app2) as c2:
        r_after = c2.post(
            "/v1/jobs",
            headers={"Idempotency-Key": "op-durable-001"},
            files={"image": ("p1.png", png, "image/png")},
            data={"project_id": "proj-int"},
        )
        assert r_after.status_code == 202
        assert r_after.json()["job_id"] == jid1
        assert pipe2.run_calls == 0


def test_int_f01_sqlite_v2_to_v3_migration_adds_idempotency_key_preserving_rows(
    tmp_path: Path,
) -> None:
    db_path = tmp_path / "v2.db"
    conn = sqlite3.connect(str(db_path))
    conn.executescript(
        """
        CREATE TABLE jobs (
            id TEXT PRIMARY KEY,
            filename TEXT NOT NULL,
            parent_id TEXT REFERENCES jobs(id) ON DELETE SET NULL,
            project_id TEXT,
            cleaning_mode TEXT NOT NULL CHECK (cleaning_mode IN ('safe', 'all-text')),
            status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
            stage TEXT NOT NULL CHECK (
                stage IN ('queued', 'detecting', 'refining', 'cleaning', 'verifying', 'encoding', 'complete')
            ),
            completed_regions INTEGER NOT NULL DEFAULT 0,
            total_regions INTEGER NOT NULL DEFAULT 0,
            elapsed_ms INTEGER NOT NULL DEFAULT 0,
            error TEXT,
            asset_dir TEXT,
            result_json TEXT,
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );
        INSERT INTO jobs VALUES (
            'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'page1.png', NULL, 'proj-v2',
            'safe', 'succeeded', 'complete', 1, 1, 12, NULL, NULL, NULL, 100.0, 100.0
        );
        PRAGMA user_version = 2;
        """
    )
    conn.commit()
    conn.close()

    store = JobSqliteStore(db_path)
    try:
        c = store._get_conn()
        assert c.execute("PRAGMA user_version;").fetchone()[0] == SCHEMA_VERSION
        cols = {str(r[1]) for r in c.execute("PRAGMA table_info(jobs);").fetchall()}
        assert "idempotency_key" in cols
        rows = store.load_all()
        assert len(rows) == 1
        assert rows[0]["filename"] == "page1.png"
        assert rows[0]["idempotency_key"] is None
    finally:
        store.close()


def test_int_f05_modal_app_package_versions_match_requirements_prod_lock() -> None:
    service_root = Path(__file__).resolve().parents[1]
    modal_src = (service_root / "modal_app.py").read_text(encoding="utf-8")
    prod_lock = (service_root / "requirements-prod.lock").read_text(encoding="utf-8")

    locked: dict[str, str] = {}
    for line in prod_lock.splitlines():
        m = re.match(r"^([a-zA-Z0-9_.-]+)==([^\s\\]+)", line.strip())
        if m:
            locked[m.group(1).lower()] = m.group(2)

    modal_pins = re.findall(r'"([a-zA-Z0-9_.-]+)(?:\[[^\]]+\])?==([^"]+)"', modal_src)
    assert len(modal_pins) >= 8
    mismatches: list[str] = []
    for pkg, ver in modal_pins:
        key = pkg.lower()
        if key == "onnxruntime-gpu":
            # Modal uses GPU wheel while Linux CPU prod lock pins onnxruntime; skip exact match.
            continue
        if locked.get(key) != ver:
            mismatches.append(f"{key}: modal_app={ver} vs requirements-prod.lock={locked.get(key)}")
    assert mismatches == [], f"Modal package drift detected: {mismatches}"
