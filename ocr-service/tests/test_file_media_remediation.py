"""Regression tests for File & Media Management Audit findings FM-F02 and FM-F05."""

from __future__ import annotations

import io
import time
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image

from app.api import create_app
from app.pipeline import PipelineOutput
from app.schemas import CleaningMode
from app.settings import Settings


class _EchoPipeline:
    def run(
        self,
        image_rgb: np.ndarray,
        progress_callback=None,
        cleaning_mode: CleaningMode = CleaningMode.SAFE,
    ) -> PipelineOutput:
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


def _make_exif_rotated_jpeg(raw_w: int = 40, raw_h: int = 20, orientation: int = 6) -> bytes:
    img = Image.new("RGB", (raw_w, raw_h), (235, 195, 175))
    exif = img.getexif()
    exif[274] = orientation
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif.tobytes(), quality=92)
    return buf.getvalue()


def test_fm_f02_exif_orientation_6_transposes_to_browser_visual_dimensions(tmp_path: Path) -> None:
    app = create_app(
        settings=Settings(cache_dir=tmp_path / "cache", model_idle_timeout_seconds=0.0),
        pipeline_factory=_EchoPipeline,
    )
    exif_jpg = _make_exif_rotated_jpeg(40, 20, orientation=6)  # Visual display: 20x40
    with TestClient(app) as client:
        resp = client.post(
            "/v1/jobs",
            files={"image": ("scan_exif6.jpg", exif_jpg, "image/jpeg")},
        )
        assert resp.status_code == 202
        job_id = resp.json()["job_id"]
        deadline = time.monotonic() + 3.0
        while time.monotonic() < deadline:
            snap = client.get(f"/v1/jobs/{job_id}").json()
            if snap["status"] == "succeeded":
                break
            time.sleep(0.02)

        result = client.get(f"/v1/jobs/{job_id}/result").json()
        assert result["width"] == 20
        assert result["height"] == 40

        clean_resp = client.get(f"/v1/jobs/{job_id}/assets/clean.png")
        assert clean_resp.status_code == 200
        with Image.open(io.BytesIO(clean_resp.content)) as out_img:
            assert out_img.size == (20, 40)


def test_fm_f05_storage_report_includes_local_models_and_sqlite_bytes(tmp_path: Path) -> None:
    model_dir = tmp_path / "models"
    model_dir.mkdir(parents=True)
    fake_weight = model_dir / "ctd.onnx"
    fake_weight.write_bytes(b"x" * 2048)

    app = create_app(
        settings=Settings(
            cache_dir=tmp_path / "cache",
            model_dir=model_dir,
            model_idle_timeout_seconds=0.0,
        ),
        pipeline_factory=_EchoPipeline,
    )
    with TestClient(app) as client:
        storage = client.get("/v1/system/storage")
        assert storage.status_code == 200
        body = storage.json()
        assert isinstance(body["sqliteBytes"], int)
        assert body["sqliteBytes"] > 0

        local_models = [m for m in body["models"] if m["name"] == "local-models"]
        assert len(local_models) == 1
        assert local_models[0]["present"] is True
        assert local_models[0]["bytes"] == 2048
