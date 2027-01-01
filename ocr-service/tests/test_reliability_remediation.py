"""Regression tests for Reliability & Observability Audit findings REL-F01..REL-F06."""

from __future__ import annotations

import io
import json
import logging
import sys
import threading
import time
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.api import create_app
from app.job_store_io import _trim_process_memory
from app.pipeline import PipelineOutput
from app.schemas import CleaningMode
from app.settings import Settings


def _make_png(w: int = 24, h: int = 16) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (w, h), 235).save(buf, format="PNG")
    return buf.getvalue()


class _SlowFirstPipeline:
    def __init__(self, gate: threading.Event, fail_all: bool = False) -> None:
        self.calls = 0
        self.gate = gate
        self.fail_all = fail_all

    def run(
        self,
        image_rgb: np.ndarray,
        progress_callback=None,
        cleaning_mode: CleaningMode = CleaningMode.SAFE,
    ) -> PipelineOutput:
        self.calls += 1
        if self.fail_all:
            raise RuntimeError("synthetic worker failure")
        if self.calls == 1:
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


def test_rel_f01_trim_process_memory_does_not_import_torch_and_recovery_retry_runs_fast(
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    # Verify _trim_process_memory never imports torch if not already loaded
    was_loaded = "torch" in sys.modules
    _trim_process_memory(aggressive=False)
    if not was_loaded:
        assert "torch" not in sys.modules

    gate = threading.Event()
    pipe = _SlowFirstPipeline(gate=gate)
    app = create_app(
        settings=Settings(
            cache_dir=tmp_path / "cache",
            job_timeout_minutes=0.003,  # ~0.18s timeout
            model_idle_timeout_seconds=0.0,
        ),
        pipeline_factory=lambda: pipe,
    )
    png = _make_png()
    with caplog.at_level(logging.INFO, logger="app"), TestClient(app) as client:
        r1 = client.post(
            "/v1/jobs",
            headers={"Idempotency-Key": "rel-retry-op-1"},
            files={"image": ("slow.png", png, "image/png")},
        )
        assert r1.status_code == 202
        jid1 = r1.json()["job_id"]

        deadline = time.monotonic() + 3.0
        while time.monotonic() < deadline:
            if client.get(f"/v1/jobs/{jid1}").json()["status"] == "failed":
                break
            time.sleep(0.02)

        # Release stalled attempt 1 and immediately submit recovery retry with same Idempotency-Key
        gate.set()
        t0 = time.perf_counter()
        r2 = client.post(
            "/v1/jobs",
            headers={"Idempotency-Key": "rel-retry-op-1"},
            files={"image": ("slow.png", png, "image/png")},
        )
        assert r2.status_code == 202
        jid2 = r2.json()["job_id"]
        assert jid2 != jid1

        snap2: dict[str, object] = {}
        deadline2 = time.monotonic() + 2.0
        while time.monotonic() < deadline2:
            snap2 = client.get(f"/v1/jobs/{jid2}").json()
            if snap2.get("status") == "succeeded":
                break
            time.sleep(0.02)
        recovery_elapsed = time.perf_counter() - t0
        assert snap2.get("status") == "succeeded", f"Recovery job stalled: {snap2}"
        assert recovery_elapsed < 1.5
        assert pipe.calls == 2

    # REL-F03: verify structured JSON events emitted for job_timeout and job_late_discard
    events = []
    for rec in caplog.records:
        try:
            payload = json.loads(rec.getMessage())
            if isinstance(payload, dict) and "event" in payload:
                events.append(payload)
        except ValueError:
            continue
    assert any(e.get("event") == "job_timeout" and e.get("job_id") == jid1 for e in events)
    assert any(e.get("event") == "job_late_discard" and e.get("job_id") == jid1 for e in events)


def test_rel_f02_f06_readiness_returns_503_when_queue_saturated_and_model_status_exposes_signals(
    tmp_path: Path,
) -> None:
    gate = threading.Event()
    pipe = _SlowFirstPipeline(gate=gate)
    app = create_app(
        settings=Settings(
            cache_dir=tmp_path / "cache",
            max_queued_jobs=1,
            model_idle_timeout_seconds=0.0,
        ),
        pipeline_factory=lambda: pipe,
    )
    png = _make_png()
    try:
        with TestClient(app) as client:
            ready_ok = client.get("/v1/ready")
            assert ready_ok.status_code == 200
            body_ok = ready_ok.json()
            assert body_ok["ready"] is True
            assert body_ok["sqlite_ok"] is True
            assert body_ok["queue_saturated"] is False
            assert body_ok["active_jobs"] == 0
            assert body_ok["max_queued_jobs"] == 1

            status_ok = client.get("/v1/models/status").json()
            assert status_ok["active_jobs"] == 0
            assert status_ok["max_queued_jobs"] == 1
            assert isinstance(status_ok["neural_breaker_open"], bool)

            # Saturate the single-slot queue
            r1 = client.post("/v1/jobs", files={"image": ("p1.png", png, "image/png")})
            assert r1.status_code == 202

            ready_busy = client.get("/v1/ready")
            assert ready_busy.status_code == 503
            assert ready_busy.headers.get("retry-after") == "5"
            body_busy = ready_busy.json()
            assert body_busy["ready"] is False
            assert body_busy["queue_saturated"] is True
            assert body_busy["active_jobs"] == 1

            status_busy = client.get("/v1/models/status").json()
            assert status_busy["active_jobs"] == 1
    finally:
        gate.set()
