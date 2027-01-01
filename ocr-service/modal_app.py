"""Modal serverless GPU entrypoint for SuperK ocr-service.

Deploy with:
    modal secret create superk-cleaner-secret SUPERK_CLEANER_SECRET="replace-with-strong-secret"
    modal deploy ocr-service/modal_app.py
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

import modal

APP_NAME = "superk-ocr-service"
MODELS_MOUNT = "/vol/models"
CACHE_MOUNT = "/vol/cache"
# Configurable idle GPU hold (default 60s, clamped 30..300s) to curb idle T4 billing (COST-F03).
MODAL_SCALEDOWN_SECONDS = max(30, min(300, int(os.environ.get("SUPERK_MODAL_SCALEDOWN_SECONDS", "60"))))

app = modal.App(APP_NAME)
models_volume = modal.Volume.from_name("superk-ocr-models", create_if_missing=True)
cache_volume = modal.Volume.from_name("superk-ocr-cache", create_if_missing=True)

# NOTE: Baseline Modal image runs CTD + AotCleaner (`ctd.onnx` + `aot_folded.onnx`)
# on T4 GPU without PaddleOCR, `text_vs_artwork.onnx`, or PyTorch Big LaMa.
# Versions are pinned to match `ocr-service/requirements-prod.lock` (PR-F01 / INT-F05).
image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("libgl1", "libglib2.0-0")
    .pip_install(
        "fastapi==0.170.8",
        "uvicorn[standard]==0.58.0",
        "python-multipart==0.0.37",
        "pydantic==2.14.4",
        "pydantic-settings==2.16.4",
        "numpy==2.6.0",
        "opencv-python-headless==4.14.0.94",
        "pillow==13.0.0",
        "onnxruntime-gpu==1.24.4",
        "huggingface-hub==0.36.2",
    )
    .add_local_dir(
        local_path=str(Path(__file__).resolve().parent),
        remote_path="/app",
        ignore=[".venv", "__pycache__", ".cache", ".pytest_cache", "tests", "models/*.onnx", "models/*.pt"],
    )
)


def _ensure_baseline_models(model_dir: Path, manifest_path: Path) -> None:
    from app.model_store import ModelStore

    model_dir.mkdir(parents=True, exist_ok=True)
    store = ModelStore.from_manifest(model_dir, manifest_path)
    downloaded = False
    for model_id in ("ctd-onnx", "aot-onnx"):
        spec = store.manifest.get(model_id)
        if spec is None or not (model_dir / spec.filename).exists():
            store.ensure(model_id)
            downloaded = True
    if downloaded:
        models_volume.commit()


@app.function(
    image=image,
    gpu="T4",
    memory=8192,
    timeout=600,
    scaledown_window=MODAL_SCALEDOWN_SECONDS,
    max_containers=1,
    volumes={
        MODELS_MOUNT: models_volume,
        CACHE_MOUNT: cache_volume,
    },
    secrets=[modal.Secret.from_name("superk-cleaner-secret")],
)
@modal.asgi_app()
def fastapi_app():
    if "/app" not in sys.path:
        sys.path.insert(0, "/app")

    os.environ["SUPERK_MODEL_DIR"] = MODELS_MOUNT
    os.environ["SUPERK_CACHE_DIR"] = CACHE_MOUNT

    model_dir = Path(MODELS_MOUNT)
    manifest_path = Path("/app/models/manifest.json")
    _ensure_baseline_models(model_dir, manifest_path)

    from app.api import create_app
    from app.settings import Settings

    if not os.environ.get("SUPERK_CLEANER_SECRET", "").strip():
        raise RuntimeError(
            "SUPERK_CLEANER_SECRET is required for Modal deployment (fail-closed)."
        )

    asgi_app = None

    def _commit_on_terminal_job(job) -> None:
        if job.status.value in ("succeeded", "failed"):
            if asgi_app is not None and hasattr(asgi_app.state, "job_store"):
                asgi_app.state.job_store.sweep_completed()
                asgi_app.state.job_store._sqlite.checkpoint()
            cache_volume.commit()

    def _commit_on_shutdown() -> None:
        if asgi_app is not None and hasattr(asgi_app.state, "job_store"):
            asgi_app.state.job_store.sweep_completed()
        cache_volume.commit()

    project_retention_hours = max(
        0.0, float(os.getenv("SUPERK_MODAL_PROJECT_RETENTION_HOURS", "24"))
    )
    asgi_app = create_app(
        settings=Settings(
            model_dir=model_dir,
            cache_dir=Path(CACHE_MOUNT),
            max_workers=1,
            project_retention_hours=project_retention_hours,
            model_idle_timeout_seconds=0.0,
            require_cleaner_secret=True,
        ),
        on_persist=_commit_on_terminal_job,
        on_shutdown=_commit_on_shutdown,
    )
    return asgi_app
