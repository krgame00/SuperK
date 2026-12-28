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

app = modal.App(APP_NAME)
models_volume = modal.Volume.from_name("superk-ocr-models", create_if_missing=True)
cache_volume = modal.Volume.from_name("superk-ocr-cache", create_if_missing=True)

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("libgl1", "libglib2.0-0")
    .pip_install(
        "fastapi>=0.116,<1",
        "uvicorn[standard]>=0.35,<1",
        "python-multipart>=0.0.20,<1",
        "pydantic>=2.11,<3",
        "pydantic-settings>=2.10,<3",
        "numpy>=2.2,<3",
        "opencv-python-headless>=4.11,<5",
        "pillow>=13.0.0,<14",
        "onnxruntime-gpu>=1.20,<2",
        "huggingface-hub>=0.34,<1",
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
    scaledown_window=120,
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

    asgi_app = create_app(
        settings=Settings(
            model_dir=model_dir,
            cache_dir=Path(CACHE_MOUNT),
            max_workers=1,
            model_idle_timeout_seconds=0.0,
            require_cleaner_secret=True,
        )
    )
    store = asgi_app.state.job_store
    original_persist_job = store._persist_job
    original_shutdown = store.shutdown

    def _persist_and_commit(job) -> None:
        original_persist_job(job)
        if job.status.value in ("succeeded", "failed"):
            cache_volume.commit()

    def _shutdown_and_commit() -> None:
        original_shutdown()
        cache_volume.commit()

    store._persist_job = _persist_and_commit
    store.shutdown = _shutdown_and_commit
    return asgi_app
