"""Regression tests for AI-Features Audit OCR remediations (ML-F10, ML-F11)."""

from __future__ import annotations

import json
import os
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api import create_app
from app.cleaners.lama_large import CleanerUnavailable, LamaLargeCleaner
from app.model_store import ChecksumMismatch, ModelSpec, ModelStore
from app.settings import Settings
from app.text_artwork_classifier import TextArtworkClassifier


def test_project_retention_hours_sweeps_expired_project_tagged_jobs_only_when_enabled(
    tmp_path: Path,
) -> None:
    cache_dir = tmp_path / "cache"
    old_job = cache_dir / "jobs" / "job-old"
    old_job.mkdir(parents=True)
    (old_job / "project_id.txt").write_text("proj-1", encoding="utf-8")
    marker = old_job / "result.json"
    marker.write_text("{}", encoding="utf-8")
    old_mtime = time.time() - (25 * 3600)
    os.utime(marker, (old_mtime, old_mtime))

    fresh_job = cache_dir / "jobs" / "job-fresh"
    fresh_job.mkdir(parents=True)
    (fresh_job / "project_id.txt").write_text("proj-1", encoding="utf-8")
    (fresh_job / "result.json").write_text("{}", encoding="utf-8")

    app_local = create_app(
        settings=Settings(cache_dir=cache_dir, job_retention_hours=24.0, project_retention_hours=0.0)
    )
    assert app_local.state.job_store.sweep_completed() == 0
    assert old_job.exists()

    app_cloud = create_app(
        settings=Settings(cache_dir=cache_dir, job_retention_hours=24.0, project_retention_hours=24.0)
    )
    assert app_cloud.state.job_store.sweep_completed() == 1
    assert not old_job.exists()
    assert fresh_job.exists()


def test_manifest_includes_onnx_models_and_verify_local_rejects_bad_hash(tmp_path: Path) -> None:
    manifest_path = Path(__file__).resolve().parents[1] / "models" / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    assert "anime-lama-onnx" in manifest
    assert "text-vs-artwork-onnx" in manifest

    bad_lama = tmp_path / "anime-manga-big-lama.onnx"
    bad_lama.write_bytes(b"0" * 2048)
    store = ModelStore(
        model_dir=tmp_path,
        manifest={
            "anime-lama-onnx": ModelSpec(
                id="anime-lama-onnx",
                url="",
                sha256="deadbeef" * 8,
                license="MIT",
                filename="anime-manga-big-lama.onnx",
            ),
            "text-vs-artwork-onnx": ModelSpec(
                id="text-vs-artwork-onnx",
                url="",
                sha256="cafebabe" * 8,
                license="MIT",
                filename="text_vs_artwork.onnx",
            ),
        },
    )
    with pytest.raises(ChecksumMismatch):
        store.verify_local("anime-lama-onnx")

    with pytest.raises(CleanerUnavailable):
        LamaLargeCleaner.from_model_store(store)

    bad_cls = tmp_path / "text_vs_artwork.onnx"
    bad_cls.write_bytes(b"1" * 2048)
    assert TextArtworkClassifier.from_model_dir(tmp_path, model_store=store) is None


def test_models_status_exposes_parity_warnings_when_classifier_missing(tmp_path: Path) -> None:
    app = create_app(
        settings=Settings(model_dir=tmp_path / "empty-models", cache_dir=tmp_path / "cache")
    )
    client = TestClient(app)
    resp = client.get("/v1/models/status")
    assert resp.status_code == 200
    body = resp.json()
    assert isinstance(body["parity_warnings"], list)
    assert any("text_vs_artwork.onnx" in w for w in body["parity_warnings"])
