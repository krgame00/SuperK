from __future__ import annotations

import io
import json
import os
import sqlite3
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image

from app.api import create_app
from app.mask_refiner import MaskRegion
from app.page_context import PageContext
from app.pipeline import PipelineOutput
from app.protected import _record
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
from app.text_eligibility import EligibilityDecision


def _make_png(width: int = 16, height: int = 16, mode: str = "RGB", color=240) -> bytes:
    buf = io.BytesIO()
    Image.new(mode, (width, height), color).save(buf, format="PNG")
    return buf.getvalue()


def _make_jpeg(width: int = 16, height: int = 16) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (width, height), (200, 200, 200)).save(buf, format="JPEG")
    return buf.getvalue()


class _RecordingCleaner:
    def __init__(self, name: str, log: list[str], store_ref: list) -> None:
        self.name = name
        self.log = log
        self.store_ref = store_ref
        self.active_workers_seen: list[int] = []

    def clean(self, image_rgb: np.ndarray, mask: np.ndarray, region) -> np.ndarray:
        self.log.append(self.name)
        if self.store_ref:
            self.active_workers_seen.append(self.store_ref[0]._active_workers)
        return image_rgb.copy()


class _ContractPipeline:
    def __init__(self, log: list[str], store_ref: list) -> None:
        self.cleaners = {
            "flat": _RecordingCleaner("flat", log, store_ref),
            "gradient": _RecordingCleaner("gradient", log, store_ref),
            "aot": _RecordingCleaner("aot", log, store_ref),
        }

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
                    id="r-known",
                    rect=PixelRect(x=0, y=0, width=w, height=h),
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


def test_v1_health_alias_and_secret_gated_openapi_docs(tmp_path) -> None:
    open_app = create_app(settings=Settings(cache_dir=tmp_path / "open"))
    with TestClient(open_app) as client:
        assert client.get("/health").json() == {"status": "ok"}
        assert client.get("/v1/health").json() == {"status": "ok"}
        spec = client.get("/openapi.json")
        assert spec.status_code == 200
        schemas = spec.json().get("components", {}).get("schemas", {})
        assert "HealthResponse" in schemas
        assert "StorageReportResponse" in schemas
        assert "JobSnapshotResponse" in schemas
        assert "CleaningResult" in schemas

    secret_app = create_app(
        settings=Settings(cache_dir=tmp_path / "secret", cleaner_secret="top-secret-123")
    )
    with TestClient(secret_app) as client:
        assert client.get("/v1/health").status_code == 200
        assert client.get("/docs").status_code == 404
        assert client.get("/redoc").status_code == 404
        assert client.get("/openapi.json").status_code == 404


def test_clean_crop_resolves_opencv_alias_and_tracks_active_workers(tmp_path) -> None:
    log: list[str] = []
    store_ref: list = []
    pipeline = _ContractPipeline(log, store_ref)
    app = create_app(
        settings=Settings(cache_dir=tmp_path),
        pipeline_factory=lambda: pipeline,
    )
    store_ref.append(app.state.job_store)

    with TestClient(app) as client:
        res = client.post(
            "/v1/clean/crop",
            files={
                "image": ("crop.png", _make_png(16, 16), "image/png"),
                "mask": ("mask.png", _make_png(16, 16, mode="L", color=255), "image/png"),
            },
            data={"cleaner": "opencv"},
        )
        assert res.status_code == 200
        assert log == ["gradient"]
        assert pipeline.cleaners["gradient"].active_workers_seen == [1]
        assert app.state.job_store._active_workers == 0


def test_protected_record_starts_with_mask_approved_false() -> None:
    rec = _record(
        MaskRegion("r1", PixelRect(x=0, y=0, width=8, height=8), (1,), 1),
        CleanerRoute.FLAT,
        0.95,
        RegionStatus.READY,
        0.0,
        0.0,
        PageContext(role=PageRole.COMIC, confidence=0.9, features={}),
        EligibilityDecision(
            text_role=TextRole.DIALOGUE,
            action=AutomaticAction.CLEAN,
            confidence=0.95,
            protection_reasons=[],
            features={
                "enclosure_score": 0.9,
                "backing_uniformity": 0.95,
                "rectangular_backing": 0.0,
                "artwork_edge_density": 0.05,
                "stroke_irregularity": 0.1,
                "margin_fraction": 0.0,
            },
        ),
    )
    assert rec.text_confirmed is True
    assert rec.mask_approved is False
    assert rec.approval_revision is None


def test_detect_bubbles_validation_rejects_bad_coords_and_zero_width(tmp_path) -> None:
    app = create_app(settings=Settings(cache_dir=tmp_path))
    with TestClient(app) as client:
        bad_str = client.post(
            "/v1/detect/bubbles",
            files={"image": ("page.png", _make_png(32, 32), "image/png")},
            data={"boxes": json.dumps([["bad", 0, 10, 10]])},
        )
        assert bad_str.status_code == 400

        zero_w = client.post(
            "/v1/detect/bubbles",
            files={"image": ("page.png", _make_png(32, 32), "image/png")},
            data={"boxes": json.dumps([{"x": 1, "y": 1, "width": 0, "w": 10, "height": 10}])},
        )
        assert zero_w.status_code == 400


def test_restore_concurrency_png_masks_dimensions_and_project_id(tmp_path) -> None:
    app = create_app(settings=Settings(cache_dir=tmp_path))
    job_id = "a" * 32
    png_16 = _make_png(16, 16)
    mask_16 = _make_png(16, 16, mode="L", color=255)
    mask_8 = _make_png(8, 8, mode="L", color=255)

    with TestClient(app) as client:
        # Reject JPEG as mask
        bad_mask = client.post(
            "/v1/jobs/restore",
            files={
                "source": ("s.png", png_16, "image/png"),
                "clean": ("c.png", png_16, "image/png"),
                "mask": ("m.jpg", _make_jpeg(16, 16), "image/jpeg"),
                "review_mask": ("r.png", mask_16, "image/png"),
                "protected_mask": ("p.png", mask_16, "image/png"),
            },
            data={"job_id": job_id, "regions": "[]"},
        )
        assert bad_mask.status_code == 415

        # Reject mismatched mask dimensions
        bad_dim = client.post(
            "/v1/jobs/restore",
            files={
                "source": ("s.png", png_16, "image/png"),
                "clean": ("c.png", png_16, "image/png"),
                "mask": ("m.png", mask_8, "image/png"),
                "review_mask": ("r.png", mask_16, "image/png"),
                "protected_mask": ("p.png", mask_16, "image/png"),
            },
            data={"job_id": job_id, "regions": "[]"},
        )
        assert bad_dim.status_code == 422

        # Preserve project_id across concurrent restores on the same job_id (0x 500s)
        first = client.post(
            "/v1/jobs/restore",
            files={
                "source": ("s.png", png_16, "image/png"),
                "clean": ("c.png", png_16, "image/png"),
                "mask": ("m.png", mask_16, "image/png"),
                "review_mask": ("r.png", mask_16, "image/png"),
                "protected_mask": ("p.png", mask_16, "image/png"),
            },
            data={"job_id": job_id, "project_id": "proj-alpha", "regions": "[]"},
        )
        assert first.status_code == 200

        barrier = threading.Barrier(6)

        def _restore_worker(_idx: int) -> int:
            barrier.wait()
            resp = client.post(
                "/v1/jobs/restore",
                files={
                    "source": ("s.png", png_16, "image/png"),
                    "clean": ("c.png", png_16, "image/png"),
                    "mask": ("m.png", mask_16, "image/png"),
                    "review_mask": ("r.png", mask_16, "image/png"),
                    "protected_mask": ("p.png", mask_16, "image/png"),
                },
                data={"job_id": job_id, "regions": "[]"},
            )
            return resp.status_code

        with ThreadPoolExecutor(max_workers=6) as pool:
            statuses = list(pool.map(_restore_worker, range(6)))

        assert statuses == [200] * 6
        assert app.state.job_store.get(job_id).project_id == "proj-alpha"


def test_retry_unknown_region_returns_404_synchronously(tmp_path) -> None:
    app = create_app(
        settings=Settings(cache_dir=tmp_path),
        pipeline_factory=lambda: _ContractPipeline([], []),
    )
    with TestClient(app) as client:
        job_id = client.post(
            "/v1/jobs",
            files={"image": ("page.png", _make_png(16, 16), "image/png")},
        ).json()["job_id"]
        deadline = time.monotonic() + 3.0
        while time.monotonic() < deadline:
            if client.get(f"/v1/jobs/{job_id}").json()["status"] == "succeeded":
                break
            time.sleep(0.01)

        missing = client.post(
            f"/v1/jobs/{job_id}/regions/does-not-exist/retry",
            files={"mask": ("mask.png", _make_png(16, 16, mode="L", color=255), "image/png")},
            data={"cleaner": "flat", "action": "protect"},
        )
        assert missing.status_code == 404


def test_storage_deterministic_tie_breaker_and_sqlite_user_version(tmp_path) -> None:
    app = create_app(settings=Settings(cache_dir=tmp_path))
    jobs_dir = tmp_path / "jobs"
    jobs_dir.mkdir(parents=True, exist_ok=True)
    fixed_mtime = time.time() - 60.0
    ids = [f"{i:032x}" for i in range(7, 0, -1)]
    for jid in ids:
        d = jobs_dir / jid
        d.mkdir()
        f = d / "source.png"
        f.write_bytes(b"x" * 128)
        os.utime(f, (fixed_mtime, fixed_mtime))
        os.utime(d, (fixed_mtime, fixed_mtime))

    with TestClient(app) as client:
        r1 = client.get("/v1/system/storage").json()["jobs"]["largest"]
        r2 = client.get("/v1/system/storage").json()["jobs"]["largest"]
        expected_ids = sorted(ids)[:5]
        assert [item["id"] for item in r1] == expected_ids
        assert [item["id"] for item in r2] == expected_ids

    with sqlite3.connect(str(tmp_path / "jobs.db")) as conn:
        user_version = conn.execute("PRAGMA user_version;").fetchone()[0]
    assert user_version == 3


def test_resolve_manifest_path_falls_back_when_models_volume_is_empty(tmp_path) -> None:
    from app.api_helpers import _resolve_manifest_path

    # Empty mounted /app/models dir + image-level fallback /app/models_manifest.json
    (tmp_path / "models").mkdir()
    fallback = tmp_path / "models_manifest.json"
    fallback.write_text("{}", encoding="utf-8")
    assert _resolve_manifest_path(tmp_path) == fallback

    # When models/manifest.json exists, prefer it
    primary = tmp_path / "models" / "manifest.json"
    primary.write_text("{}", encoding="utf-8")
    assert _resolve_manifest_path(tmp_path) == primary
