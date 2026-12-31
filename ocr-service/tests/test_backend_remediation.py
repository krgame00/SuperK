"""Regression tests for Backend Audit findings BE-F01..BE-F10."""

from __future__ import annotations

import io
import sqlite3
import threading
import time
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.api import create_app
from app.circuit_breaker import NeuralCircuitBreaker
from app.job_store_sqlite import JobSqliteStore
from app.pipeline import PipelineOutput
from app.schemas import CleaningMode
from app.settings import Settings


def _make_png(w: int = 16, h: int = 16, mode: str = "RGB") -> bytes:
    buf = io.BytesIO()
    Image.new(mode, (w, h), 230).save(buf, format="PNG")
    return buf.getvalue()


class _CountingPipeline:
    def __init__(self, gate: threading.Event | None = None) -> None:
        self.calls = 0
        self.gate = gate

    def run(self, image_rgb: np.ndarray, progress_callback=None, cleaning_mode=CleaningMode.SAFE) -> PipelineOutput:
        self.calls += 1
        if self.gate is not None:
            self.gate.wait(timeout=2.0)
        h, w = image_rgb.shape[:2]
        return PipelineOutput(
            source_image=image_rgb.copy(),
            clean_image=image_rgb.copy(),
            mask=np.zeros((h, w), np.uint8),
            review_mask=np.zeros((h, w), np.uint8),
            protected_mask=np.zeros((h, w), np.uint8),
            regions=[],
            timings_ms={"total": 1},
            cleaning_mode=cleaning_mode,
        )


def test_be_f01_idempotency_key_deduplicates_job_submission(tmp_path: Path) -> None:
    pipeline = _CountingPipeline()
    app = create_app(settings=Settings(cache_dir=tmp_path), pipeline_factory=lambda: pipeline)
    png = _make_png()
    with TestClient(app) as client:
        r1 = client.post(
            "/v1/jobs",
            headers={"Idempotency-Key": "req-thai-001"},
            files={"image": ("หน้า_1.png", png, "image/png")},
        )
        r2 = client.post(
            "/v1/jobs",
            headers={"Idempotency-Key": "req-thai-001"},
            files={"image": ("หน้า_1.png", png, "image/png")},
        )
        assert r1.status_code == 202
        assert r2.status_code == 202
        job_id = r1.json()["job_id"]
        assert r2.json()["job_id"] == job_id

        for _ in range(50):
            if client.get(f"/v1/jobs/{job_id}").json()["status"] == "succeeded":
                break
            time.sleep(0.02)

        assert pipeline.calls == 1
        assert app.state.job_store._sqlite.count() == 1
        assert (tmp_path / "jobs" / job_id / "result.json").is_file()


def test_be_f02_circuit_breaker_recovers_after_cooldown_and_timeout_label_uses_seconds(tmp_path: Path) -> None:
    now = [100.0]
    cb = NeuralCircuitBreaker(failure_threshold=2, cooldown_seconds=0.05, clock=lambda: now[0])
    cb.record_failure(RuntimeError("e1"))
    cb.record_failure(RuntimeError("e2"))
    assert cb.is_open is True
    assert cb.can_execute() is False

    now[0] += 0.06
    assert cb.can_execute() is True
    cb.record_success()
    assert cb.is_open is False
    assert cb.consecutive_failures == 0

    gate = threading.Event()
    app = create_app(
        settings=Settings(cache_dir=tmp_path, job_timeout_minutes=0.004, model_idle_timeout_seconds=0.0),
        pipeline_factory=lambda: _CountingPipeline(gate=gate),
    )
    try:
        with TestClient(app) as client:
            res = client.post("/v1/jobs", files={"image": ("slow.png", _make_png(), "image/png")})
            jid = res.json()["job_id"]
            snap = {}
            deadline = time.monotonic() + 3.0
            while time.monotonic() < deadline:
                snap = client.get(f"/v1/jobs/{jid}").json()
                if snap.get("status") == "failed":
                    break
                time.sleep(0.02)
            assert snap.get("status") == "failed"
            assert "0 min" not in str(snap.get("error"))
            assert "s." in str(snap.get("error"))
    finally:
        gate.set()


def test_be_f05_max_queued_jobs_backpressure_and_restore_lock_cleanup(tmp_path: Path) -> None:
    gate = threading.Event()
    app = create_app(
        settings=Settings(cache_dir=tmp_path, max_queued_jobs=1, model_idle_timeout_seconds=0.0),
        pipeline_factory=lambda: _CountingPipeline(gate=gate),
    )
    png = _make_png()
    mask = _make_png(mode="L")
    try:
        with TestClient(app) as client:
            r1 = client.post("/v1/jobs", files={"image": ("p1.png", png, "image/png")})
            assert r1.status_code == 202
            r2 = client.post("/v1/jobs", files={"image": ("p2.png", png, "image/png")})
            assert r2.status_code == 429
            assert r2.headers.get("retry-after") == "5"
            gate.set()

            jid = "c" * 32
            rr = client.post(
                "/v1/jobs/restore",
                files={
                    "source": ("s.png", png, "image/png"),
                    "clean": ("c.png", png, "image/png"),
                    "mask": ("m.png", mask, "image/png"),
                    "review_mask": ("r.png", mask, "image/png"),
                    "protected_mask": ("p.png", mask, "image/png"),
                },
                data={"job_id": jid, "regions": "[]"},
            )
            assert rr.status_code == 200
            assert jid in app.state.job_store._restore_locks
            dr = client.delete(f"/v1/jobs/{jid}")
            assert dr.status_code == 200
            assert jid not in app.state.job_store._restore_locks
    finally:
        gate.set()


def test_be_f07_sqlite_composite_index_eliminates_temp_btree_and_enforces_check(tmp_path: Path) -> None:
    db = JobSqliteStore(tmp_path / "jobs.db")
    try:
        conn = db._get_conn()
        plan = [
            str(r[3])
            for r in conn.execute(
                "EXPLAIN QUERY PLAN SELECT * FROM jobs ORDER BY created_at ASC, id ASC"
            ).fetchall()
        ]
        assert all("TEMP B-TREE" not in step.upper() for step in plan), f"Unexpected temp sort: {plan}"

        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                """INSERT INTO jobs
                   (id, filename, cleaning_mode, status, stage, created_at, updated_at)
                   VALUES ('badid', 'a.png', 'safe', 'bogus_status', 'queued', 1.0, 1.0)"""
            )
    finally:
        db.close()


def test_be_f08_request_id_propagated_and_generated(tmp_path: Path, caplog: pytest.LogCaptureFixture) -> None:
    import json
    import logging

    app = create_app(settings=Settings(cache_dir=tmp_path))
    with caplog.at_level(logging.INFO, logger="app.api"), TestClient(app) as client:
        r_echo = client.get("/health", headers={"x-request-id": "trace-abc-123"})
        assert r_echo.status_code == 200
        assert r_echo.headers.get("x-request-id") == "trace-abc-123"

        r_gen = client.get("/v1/health")
        assert r_gen.status_code == 200
        assert len(r_gen.headers.get("x-request-id", "")) >= 8

        r_status = client.get("/v1/models/status", headers={"x-request-id": "trace-json-99"})
        assert r_status.status_code == 200
        assert r_status.headers.get("x-request-id") == "trace-json-99"

    parsed_logs = []
    for rec in caplog.records:
        try:
            parsed_logs.append(json.loads(rec.getMessage()))
        except ValueError:
            continue
    matched = [entry for entry in parsed_logs if entry.get("request_id") == "trace-json-99"]
    assert len(matched) == 1
    assert matched[0]["event"] == "http_request"
    assert matched[0]["path"] == "/v1/models/status"
    assert matched[0]["status"] == 200
    assert isinstance(matched[0]["elapsed_ms"], (int, float))
