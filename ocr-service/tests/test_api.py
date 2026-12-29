from __future__ import annotations

import io
import os
import threading
import time
from collections.abc import Iterator
from dataclasses import dataclass

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.api import create_app
from app.pipeline import PipelineOutput
from app.settings import Settings


@pytest.fixture
def png_bytes() -> bytes:
    output = io.BytesIO()
    Image.new("RGB", (8, 8), (240, 240, 240)).save(output, format="PNG")
    return output.getvalue()


@pytest.fixture
def client(tmp_path) -> Iterator[TestClient]:
    app = create_app(
        settings=Settings(cache_dir=tmp_path, max_workers=1),
        pipeline_factory=lambda: _IdentityPipeline(),
    )
    with TestClient(app) as test_client:
        yield test_client


def test_create_job_returns_202(client: TestClient, png_bytes: bytes) -> None:
    response = client.post(
        "/v1/jobs",
        files={"image": ("page.png", png_bytes, "image/png")},
    )
    assert response.status_code == 202
    assert response.json()["status"] == "queued"
    assert response.json()["stage"] == "queued"


def test_legacy_job_mode_defaults_safe(client: TestClient, png_bytes: bytes) -> None:
    response = client.post("/v1/jobs", files={"image": ("page.png", png_bytes, "image/png")})
    job = _wait_for_terminal(client, response.json()["job_id"])
    assert job["cleaning_mode"] == "safe"


def test_upload_rejects_invalid_cleaning_mode(client: TestClient, png_bytes: bytes) -> None:
    response = client.post("/v1/jobs", data={"cleaning_mode": "unsafe"},
                           files={"image": ("page.png", png_bytes, "image/png")})
    assert response.status_code == 422


def test_all_text_api_passes_mode_and_reports_result(tmp_path, png_bytes):
    seen = []

    class ModePipeline(_IdentityPipeline):
        def run(self, image_rgb, progress_callback=None, cleaning_mode="safe"):
            seen.append(cleaning_mode)
            return super().run(image_rgb, progress_callback)

    app = create_app(settings=Settings(cache_dir=tmp_path), pipeline_factory=ModePipeline)
    with TestClient(app) as client:
        response = client.post("/v1/jobs", data={"cleaning_mode": "all-text"},
                               files={"image": ("page.png", png_bytes, "image/png")})
        assert response.status_code == 202
        assert response.json()["cleaning_mode"] == "all-text"
        job_id = response.json()["job_id"]
        job = _wait_for_terminal(client, job_id)
        assert job["status"] == "succeeded"
        assert job["cleaning_mode"] == "all-text"
        assert client.get(f"/v1/jobs/{job_id}/result").json()["cleaning_mode"] == "all-text"
        assert seen == ["all-text"]


def test_upload_rejects_unsupported_media_type(client: TestClient) -> None:
    response = client.post(
        "/v1/jobs",
        files={"image": ("page.txt", b"x", "text/plain")},
    )
    assert response.status_code == 415


def test_upload_accepts_gif_from_supported_frontend_import(client: TestClient) -> None:
    output = io.BytesIO()
    Image.new("RGB", (8, 8), "white").save(output, format="GIF")
    response = client.post(
        "/v1/jobs",
        files={"image": ("page.gif", output.getvalue(), "image/gif")},
    )
    assert response.status_code == 202
    job = _wait_for_terminal(client, response.json()["job_id"])
    assert job["status"] == "succeeded"


@pytest.mark.parametrize(
    ("fmt", "filename", "media_type"),
    [
        ("BMP", "page.bmp", "image/bmp"),
        ("TIFF", "page.tiff", "image/tiff"),
        ("AVIF", "page.avif", "image/avif"),
    ],
)
def test_upload_accepts_extended_formats(
    client: TestClient,
    fmt: str,
    filename: str,
    media_type: str,
) -> None:
    output = io.BytesIO()
    Image.new("RGB", (8, 8), "white").save(output, format=fmt)
    response = client.post(
        "/v1/jobs",
        files={"image": (filename, output.getvalue(), media_type)},
    )
    assert response.status_code == 202
    job = _wait_for_terminal(client, response.json()["job_id"])
    assert job["status"] == "succeeded"


def test_upload_accepts_octet_stream_with_valid_image(
    client: TestClient,
    png_bytes: bytes,
) -> None:
    response = client.post(
        "/v1/jobs",
        files={"image": ("page.png", png_bytes, "application/octet-stream")},
    )
    assert response.status_code == 202


def test_upload_accepts_jpg_alias_with_valid_image(
    client: TestClient,
    png_bytes: bytes,
) -> None:
    response = client.post(
        "/v1/jobs",
        files={"image": ("page.jpg", png_bytes, "image/jpg")},
    )
    assert response.status_code == 202


def test_upload_rejects_octet_stream_with_invalid_bytes(
    client: TestClient,
) -> None:
    response = client.post(
        "/v1/jobs",
        files={"image": ("page.bin", b"not an image", "application/octet-stream")},
    )
    assert response.status_code == 415


def test_upload_rejects_invalid_image_magic(
    client: TestClient,
) -> None:
    response = client.post(
        "/v1/jobs",
        files={"image": ("page.png", b"not a png", "image/png")},
    )
    assert response.status_code == 415


def test_upload_rejects_oversize_body(tmp_path) -> None:
    app = create_app(
        settings=Settings(cache_dir=tmp_path, max_upload_mb=1),
        pipeline_factory=lambda: _IdentityPipeline(),
    )
    with TestClient(app) as client:
        response = client.post(
            "/v1/jobs",
            files={
                "image": (
                    "large.png",
                    b"\x89PNG\r\n\x1a\n" + b"x" * (1024 * 1024),
                    "image/png",
                ),
            },
        )
    assert response.status_code == 413


def test_job_lifecycle_result_and_assets(
    client: TestClient,
    png_bytes: bytes,
) -> None:
    created = client.post(
        "/v1/jobs",
        files={"image": ("page.png", png_bytes, "image/png")},
    ).json()
    job = _wait_for_terminal(client, created["job_id"])
    assert job["status"] == "succeeded"
    assert job["stage"] == "complete"
    assert job["progress"]["elapsed_ms"] >= 0

    result_response = client.get(f"/v1/jobs/{created['job_id']}/result")
    assert result_response.status_code == 200
    result = result_response.json()
    assert result["width"] == 8
    assert result["height"] == 8
    assert result["clean_asset"].endswith("/assets/clean.png")
    assert result["mask_asset"].endswith("/assets/mask.png")
    assert result["review_mask_asset"].endswith("/assets/review-mask.png")
    assert result["protected_mask_asset"].endswith(
        "/assets/protected-mask.png",
    )

    clean = client.get(result["clean_asset"])
    mask = client.get(result["mask_asset"])
    review_mask = client.get(result["review_mask_asset"])
    protected_mask = client.get(result["protected_mask_asset"])
    assert clean.status_code == 200
    assert clean.headers["content-type"] == "image/png"
    assert mask.status_code == 200
    assert review_mask.status_code == 200
    assert protected_mask.status_code == 200
    assert clean.content.startswith(b"\x89PNG")
    assert mask.content.startswith(b"\x89PNG")
    assert client.get(f"/v1/jobs/{created['job_id']}").headers[
        "cache-control"
    ] == "no-store"


def test_result_before_completion_returns_409(
    tmp_path,
    png_bytes: bytes,
) -> None:
    release = threading.Event()
    app = create_app(
        settings=Settings(cache_dir=tmp_path),
        pipeline_factory=lambda: _BlockingPipeline(release),
    )
    with TestClient(app) as client:
        created = client.post(
            "/v1/jobs",
            files={"image": ("page.png", png_bytes, "image/png")},
        ).json()
        response = client.get(f"/v1/jobs/{created['job_id']}/result")
        release.set()
    assert response.status_code == 409


def test_executor_never_runs_two_jobs_at_once(
    tmp_path,
    png_bytes: bytes,
) -> None:
    tracker = _ConcurrencyTracker()
    app = create_app(
        settings=Settings(cache_dir=tmp_path, max_workers=1),
        pipeline_factory=lambda: _TrackedPipeline(tracker),
    )
    with TestClient(app) as client:
        ids = [
            client.post(
                "/v1/jobs",
                files={"image": (f"page-{index}.png", png_bytes, "image/png")},
            ).json()["job_id"]
            for index in range(2)
        ]
        for job_id in ids:
            assert _wait_for_terminal(client, job_id)["status"] == "succeeded"
    assert tracker.max_active == 1


def test_region_retry_creates_derived_job_without_overwriting_parent(
    tmp_path,
    png_bytes: bytes,
) -> None:
    pipeline = _RetryPipeline()
    app = create_app(
        settings=Settings(cache_dir=tmp_path),
        pipeline_factory=lambda: pipeline,
    )
    with TestClient(app) as client:
        parent_id = client.post(
            "/v1/jobs",
            files={"image": ("page.png", png_bytes, "image/png")},
        ).json()["job_id"]
        parent = _wait_for_terminal(client, parent_id)
        assert parent["status"] == "succeeded"
        parent_job_state = app.state.job_store.get(parent_id)
        assert parent_job_state.output is None  # Verify RAM eviction
        assert parent_job_state.source_bytes == b""  # Verify bytes eviction

        source_asset = client.get(f"/v1/jobs/{parent_id}/assets/source.png")
        assert source_asset.status_code == 200

        original_asset = client.get(
            f"/v1/jobs/{parent_id}/assets/clean.png",
        ).content

        response = client.post(
            f"/v1/jobs/{parent_id}/regions/region-1/retry",
            files={"mask": ("mask.png", _mask_png(), "image/png")},
            data={"cleaner": "opencv", "action": "protect"},
        )
        assert response.status_code == 202
        derived_id = response.json()["job_id"]
        assert derived_id != parent_id
        assert _wait_for_terminal(client, derived_id)["status"] == "succeeded"
        assert pipeline.retry_cleaner == "opencv"
        assert pipeline.retry_action == "protect"
        assert (
            client.get(f"/v1/jobs/{parent_id}/assets/clean.png").content
            == original_asset
        )


def test_failure_does_not_expose_filesystem_path(
    tmp_path,
    png_bytes: bytes,
) -> None:
    app = create_app(
        settings=Settings(cache_dir=tmp_path),
        pipeline_factory=lambda: _FailingPipeline(),
    )
    with TestClient(app) as client:
        created = client.post(
            "/v1/jobs",
            files={"image": ("page.png", png_bytes, "image/png")},
        ).json()
        job = _wait_for_terminal(client, created["job_id"])
    assert job["status"] == "failed"
    assert "C:\\" not in job["error"]
    assert "/secret/" not in job["error"]


def _wait_for_terminal(client: TestClient, job_id: str) -> dict[str, object]:
    deadline = time.monotonic() + 3
    while time.monotonic() < deadline:
        response = client.get(f"/v1/jobs/{job_id}")
        assert response.status_code == 200
        job = response.json()
        if job["status"] in {"succeeded", "failed"}:
            return job
        time.sleep(0.01)
    raise AssertionError("job did not finish")


class _IdentityPipeline:
    def run(self, image_rgb, progress_callback=None) -> PipelineOutput:
        if progress_callback is not None:
            from app.schemas import JobStage

            progress_callback(JobStage.CLEANING, 0, 0)
        return PipelineOutput(
            source_image=image_rgb.copy(),
            clean_image=image_rgb.copy(),
            mask=np.zeros(image_rgb.shape[:2], np.uint8),
            review_mask=np.zeros(image_rgb.shape[:2], np.uint8),
            protected_mask=np.zeros(image_rgb.shape[:2], np.uint8),
            regions=[],
            timings_ms={"total": 1},
        )


class _BlockingPipeline(_IdentityPipeline):
    def __init__(self, release: threading.Event) -> None:
        self.release = release

    def run(self, image_rgb, progress_callback=None) -> PipelineOutput:
        self.release.wait(timeout=2)
        return super().run(image_rgb, progress_callback)


@dataclass
class _ConcurrencyTracker:
    active: int = 0
    max_active: int = 0

    def __post_init__(self) -> None:
        self.lock = threading.Lock()


class _TrackedPipeline(_IdentityPipeline):
    def __init__(self, tracker: _ConcurrencyTracker) -> None:
        self.tracker = tracker

    def run(self, image_rgb, progress_callback=None) -> PipelineOutput:
        with self.tracker.lock:
            self.tracker.active += 1
            self.tracker.max_active = max(
                self.tracker.max_active,
                self.tracker.active,
            )
        time.sleep(0.04)
        with self.tracker.lock:
            self.tracker.active -= 1
        return super().run(image_rgb, progress_callback)


class _FailingPipeline:
    def run(self, image_rgb, progress_callback=None) -> PipelineOutput:
        raise RuntimeError("failed at C:\\secret\\model.onnx and /secret/model")


class _RetryPipeline(_IdentityPipeline):
    retry_cleaner: str | None = None
    retry_action: str | None = None

    def run(self, image_rgb, progress_callback=None) -> PipelineOutput:
        from app.schemas import (
            AutomaticAction,
            CleanerRoute,
            PageRole,
            PixelRect,
            RegionRecord,
            RegionStatus,
            TextRole,
        )

        out = super().run(image_rgb, progress_callback)
        return PipelineOutput(
            source_image=out.source_image,
            clean_image=out.clean_image,
            mask=out.mask,
            review_mask=out.review_mask,
            protected_mask=out.protected_mask,
            regions=[
                RegionRecord(
                    id="region-1",
                    rect=PixelRect(x=0, y=0, width=8, height=8),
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
                    text_confirmed=True,
                    mask_approved=False,
                )
            ],
            timings_ms=out.timings_ms,
        )

    def retry_region(
        self,
        output: PipelineOutput,
        region_id: str,
        mask,
        cleaner: str,
        action,
        root_text_mask=None,
    ) -> PipelineOutput:
        self.retry_cleaner = cleaner
        self.retry_action = action.value
        self.retry_root_text_mask = root_text_mask
        clean = output.clean_image.copy()
        clean[mask > 0] = 128
        return PipelineOutput(
            source_image=output.source_image,
            clean_image=clean,
            mask=np.maximum(output.mask, mask),
            review_mask=output.review_mask,
            protected_mask=output.protected_mask,
            regions=output.regions,
            timings_ms={"total": 1},
        )


def _mask_png() -> bytes:
    output = io.BytesIO()
    Image.new("L", (8, 8), 255).save(output, format="PNG")
    return output.getvalue()


def test_api_reports_pipeline_version(
    client: TestClient,
    png_bytes: bytes,
) -> None:
    created = client.post(
        "/v1/jobs",
        files={"image": ("page.png", png_bytes, "image/png")},
    ).json()
    job = _wait_for_terminal(client, created["job_id"])
    assert job["status"] == "succeeded"

    result = client.get(f"/v1/jobs/{created['job_id']}/result").json()
    assert result["pipeline_version"] == "2.3.1-enclosed-backing"


def test_purge_endpoint_removes_completed_jobs(tmp_path, png_bytes: bytes) -> None:
    app = create_app(
        settings=Settings(cache_dir=tmp_path),
        pipeline_factory=lambda: _IdentityPipeline(),
    )
    with TestClient(app) as client:
        ids = [
            client.post(
                "/v1/jobs",
                files={"image": (f"page-{i}.png", png_bytes, "image/png")},
            ).json()["job_id"]
            for i in range(2)
        ]
        for job_id in ids:
            assert _wait_for_terminal(client, job_id)["status"] == "succeeded"

        response = client.post("/v1/jobs/purge")
        assert response.status_code == 200
        assert response.json()["deleted"] >= 2

        for job_id in ids:
            assert client.get(f"/v1/jobs/{job_id}/result").status_code == 404
            assert client.get(f"/v1/jobs/{job_id}").status_code == 404




def test_purge_endpoint_with_days_retention(tmp_path, png_bytes: bytes) -> None:
    app = create_app(
        settings=Settings(cache_dir=tmp_path),
        pipeline_factory=lambda: _IdentityPipeline(),
    )
    with TestClient(app) as client:
        ids = [
            client.post(
                "/v1/jobs",
                files={"image": (f"page-{i}.png", png_bytes, "image/png")},
            ).json()["job_id"]
            for i in range(2)
        ]
        for job_id in ids:
            assert _wait_for_terminal(client, job_id)["status"] == "succeeded"

        # Age the first job to 35 days ago
        old_dir = tmp_path / "jobs" / ids[0]
        stale_time = time.time() - 35 * 86400.0
        os.utime(old_dir, (stale_time, stale_time))
        marker = old_dir / "result.json"
        if marker.exists():
            os.utime(marker, (stale_time, stale_time))

        # Purge older than 30 days
        response = client.post("/v1/jobs/purge?days=30")
        assert response.status_code == 200
        assert response.json()["deleted"] == 1

        # The 35-day-old job is gone, the fresh job remains
        assert client.get(f"/v1/jobs/{ids[0]}/result").status_code == 404
        assert client.get(f"/v1/jobs/{ids[1]}/result").status_code == 200

        # Purge without days deletes all remaining finished jobs
        response = client.post("/v1/jobs/purge")
        assert response.status_code == 200
        assert response.json()["deleted"] == 1
        assert client.get(f"/v1/jobs/{ids[1]}/result").status_code == 404


def test_purge_with_days_never_touches_os_temp_directory(
    monkeypatch, tmp_path, png_bytes: bytes
) -> None:
    os_temp = tmp_path / "external_os_temp"
    os_temp.mkdir()
    os_temp_file = os_temp / "other-app.tmp"
    os_temp_file.write_text("keep-me", encoding="utf-8")
    os_temp_subdir = os_temp / "other-app-dir"
    os_temp_subdir.mkdir()
    os_temp_nested = os_temp_subdir / "nested.txt"
    os_temp_nested.write_text("keep-dir", encoding="utf-8")

    cache_dir = tmp_path / "superk_cache"
    app_temp = cache_dir / "temp"
    app_temp.mkdir(parents=True)
    stale_app_temp_file = app_temp / "stale-superk.tmp"
    stale_app_temp_file.write_text("delete-me", encoding="utf-8")
    fresh_app_temp_file = app_temp / "fresh-superk.tmp"
    fresh_app_temp_file.write_text("keep-fresh", encoding="utf-8")

    stale_time = time.time() - 35 * 86400.0
    for target in (os_temp_file, os_temp_subdir, os_temp_nested, stale_app_temp_file):
        os.utime(target, (stale_time, stale_time))

    monkeypatch.setenv("TEMP", str(os_temp))

    app = create_app(
        settings=Settings(cache_dir=cache_dir),
        pipeline_factory=lambda: _IdentityPipeline(),
    )
    with TestClient(app) as client:
        response = client.post("/v1/jobs/purge?days=30")
        assert response.status_code == 200

    assert os_temp_file.is_file()
    assert os_temp_nested.is_file()
    assert not stale_app_temp_file.exists()
    assert fresh_app_temp_file.is_file()


def test_restore_endpoint_returns_422_on_malformed_regions_json(
    tmp_path, png_bytes: bytes
) -> None:
    app = create_app(
        settings=Settings(cache_dir=tmp_path),
        pipeline_factory=lambda: _IdentityPipeline(),
    )
    with TestClient(app) as client:
        response = client.post(
            "/v1/jobs/restore",
            files={
                "source": ("source.png", png_bytes, "image/png"),
                "clean": ("clean.png", png_bytes, "image/png"),
                "mask": ("mask.png", png_bytes, "image/png"),
                "review_mask": ("review.png", png_bytes, "image/png"),
                "protected_mask": ("protected.png", png_bytes, "image/png"),
            },
            data={"regions": "{not-a-json-array"},
        )
        assert response.status_code == 422

def test_delete_endpoint_removes_single_job(tmp_path, png_bytes: bytes) -> None:
    app = create_app(
        settings=Settings(cache_dir=tmp_path),
        pipeline_factory=lambda: _IdentityPipeline(),
    )
    with TestClient(app) as client:
        keep_id = client.post(
            "/v1/jobs", files={"image": ("keep.png", png_bytes, "image/png")}
        ).json()["job_id"]
        kill_id = client.post(
            "/v1/jobs", files={"image": ("kill.png", png_bytes, "image/png")}
        ).json()["job_id"]
        for job_id in (keep_id, kill_id):
            _wait_for_terminal(client, job_id)

        response = client.delete(f"/v1/jobs/{kill_id}")
        assert response.status_code == 200
        assert response.json()["status"] == "deleted"
        assert client.get(f"/v1/jobs/{kill_id}/result").status_code == 404
        assert client.delete(f"/v1/jobs/{kill_id}").status_code == 404
        # The untouched job survives
        assert client.get(f"/v1/jobs/{keep_id}/result").status_code == 200


def test_upload_rejects_oversize_pixel_dimensions(tmp_path) -> None:
    big = io.BytesIO()
    Image.new("RGB", (1200, 1200), (255, 255, 255)).save(big, format="PNG")
    app = create_app(
        settings=Settings(cache_dir=tmp_path, max_image_megapixels=1),
        pipeline_factory=lambda: _IdentityPipeline(),
    )
    with TestClient(app) as client:
        response = client.post(
            "/v1/jobs",
            files={"image": ("big.png", big.getvalue(), "image/png")},
        )
    assert response.status_code == 413
    assert "dimensions" in response.json()["detail"]


def test_flush_memory_endpoint_returns_ok(client: TestClient) -> None:
    response = client.post("/v1/jobs/flush-memory")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_model_status_and_unload_endpoints(client: TestClient) -> None:
    # 1. Check initial model status
    status_resp = client.get("/v1/models/status")
    assert status_resp.status_code == 200
    status_body = status_resp.json()
    assert status_body["loaded"] is False
    assert isinstance(status_body["gpu_available"], bool)
    assert isinstance(status_body["torch_cuda"], bool)
    assert isinstance(status_body["ort_providers"], list)
    assert len(status_body["ort_providers"]) >= 1
    assert status_body["inpainting_backend"] in {"aot", "lama-large"}
    assert isinstance(status_body["big_lama_available"], bool)
    assert isinstance(status_body["ocr_gate_available"], bool)
    assert isinstance(status_body["artwork_classifier_available"], bool)

    # 2. Unload when already idle
    unload_resp = client.post("/v1/models/unload")
    assert unload_resp.status_code == 200
    assert unload_resp.json()["unloaded"] is True
    assert unload_resp.json()["loaded"] is False


def test_storage_endpoint_reports_disk_usage(client: TestClient) -> None:
    response = client.get("/v1/system/storage")
    assert response.status_code == 200
    body = response.json()
    assert body["cache_dir"].endswith("jobs")
    assert body["retention_hours"] == 24.0

    jobs = body["jobs"]
    assert isinstance(jobs["count"], int)
    assert "bytes" in jobs
    assert "oldestMs" in jobs
    assert "newestMs" in jobs
    assert isinstance(jobs["largest"], list)
    assert isinstance(body["models"], list)
    assert isinstance(body["desktopIniHits"], list)

