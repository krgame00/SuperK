from __future__ import annotations

import asyncio
import importlib
import importlib.util
import json
import logging
import os
import secrets
import uuid
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from pathlib import Path
from time import perf_counter, time
from typing import Annotated, TypedDict

from fastapi import FastAPI, File, Form, Header, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse

from app.api_helpers import (
    RETRY_CLEANERS,
    SUPPORTED_FORMATS,
    SUPPORTED_MEDIA_TYPES,
    _default_pipeline_factory,
    _dir_stats,
    _job_or_404,
    _validate_image_bytes,
    _validated_upload,
)
from app.api_schemas import (
    DeleteJobResponse,
    DeleteProjectResponse,
    FlushMemoryResponse,
    HealthResponse,
    JobAcceptedResponse,
    JobSnapshotResponse,
    ModelStatusResponse,
    ModelUnloadResponse,
    PurgeResponse,
    RetryAcceptedResponse,
    StorageReportResponse,
)
from app.api_tools_routes import register_tool_routes
from app.jobs import JobState, JobStore, PipelineFactory, QueueFullError
from app.ort_utils import is_gpu_available, is_gpu_suspended, preferred_providers
from app.schemas import (
    CleaningMode,
    CleaningResult,
    JobStage,
    JobStatus,
    ManualRegionAction,
)
from app.settings import Settings

__all__ = [
    "LOGGER",
    "RETRY_CLEANERS",
    "SUPPORTED_FORMATS",
    "SUPPORTED_MEDIA_TYPES",
    "_default_pipeline_factory",
    "_dir_stats",
    "_job_or_404",
    "_validate_image_bytes",
    "_validated_upload",
    "create_app",
]

LOGGER = logging.getLogger(__name__)


class _JobDiskEntry(TypedDict):
    id: str
    bytes: int
    mtimeMs: float


def create_app(
    *,
    settings: Settings | None = None,
    pipeline_factory: PipelineFactory | None = None,
    on_persist: Callable[[JobState], None] | None = None,
    on_shutdown: Callable[[], None] | None = None,
) -> FastAPI:
    runtime_settings = settings or Settings()
    factory = pipeline_factory or _default_pipeline_factory(runtime_settings)
    store = JobStore(
        pipeline_factory=factory,
        cache_dir=runtime_settings.cache_dir,
        max_workers=runtime_settings.max_workers,
        max_queued_jobs=runtime_settings.max_queued_jobs,
        retention_hours=runtime_settings.job_retention_hours,
        project_retention_hours=runtime_settings.project_retention_hours,
        job_timeout_seconds=runtime_settings.job_timeout_minutes * 60.0,
        model_idle_timeout_seconds=runtime_settings.model_idle_timeout_seconds,
        on_persist=on_persist,
        on_shutdown=on_shutdown,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        try:
            removed = await asyncio.to_thread(store.sweep_completed)
            if removed:
                LOGGER.info("startup sweep removed %d old job(s)", removed)
        except Exception:
            LOGGER.exception("startup retention sweep failed")

        async def _periodic_sweep() -> None:
            while True:
                await asyncio.sleep(3600)
                try:
                    sweep_count = await asyncio.to_thread(store.sweep_completed)
                    if sweep_count:
                        LOGGER.info("periodic retention sweep removed %d old job(s)", sweep_count)
                except asyncio.CancelledError:
                    break
                except Exception:
                    LOGGER.exception("periodic retention sweep failed")

        sweep_task = asyncio.create_task(_periodic_sweep())
        try:
            yield
        finally:
            sweep_task.cancel()
            try:
                await sweep_task
            except asyncio.CancelledError:
                pass
            store.shutdown()

    expected_secret = runtime_settings.cleaner_secret.strip()
    if runtime_settings.require_cleaner_secret and not expected_secret:
        raise RuntimeError(
            "SUPERK_CLEANER_SECRET is required when SUPERK_REQUIRE_CLEANER_SECRET is enabled."
        )
    # Hide interactive OpenAPI/Swagger endpoints whenever secret auth is active.
    docs_enabled = not bool(expected_secret)
    app = FastAPI(
        title="SuperK Cleaner",
        version="0.1.0",
        lifespan=lifespan,
        docs_url="/docs" if docs_enabled else None,
        redoc_url="/redoc" if docs_enabled else None,
        openapi_url="/openapi.json" if docs_enabled else None,
    )

    if expected_secret:

        @app.middleware("http")
        async def verify_cleaner_secret(request: Request, call_next):
            if request.url.path.startswith("/v1/") and request.url.path not in ("/v1/health", "/v1/ready"):
                provided = request.headers.get("x-superk-cleaner-secret", "")
                if not secrets.compare_digest(provided, expected_secret):
                    return JSONResponse(
                        status_code=401,
                        content={"detail": "Unauthorized: invalid cleaner secret."},
                        headers={"cache-control": "no-store"},
                    )
            return await call_next(request)
    @app.middleware("http")
    async def attach_request_id(request: Request, call_next):
        raw_req_id = request.headers.get("x-request-id", "").strip()
        request_id = raw_req_id[:64] if raw_req_id else uuid.uuid4().hex[:16]
        request.state.request_id = request_id
        started = perf_counter()
        response = await call_next(request)
        elapsed_ms = round((perf_counter() - started) * 1000.0, 2)
        response.headers["x-request-id"] = request_id
        if request.url.path not in ("/health", "/v1/health"):
            LOGGER.info(
                json.dumps(
                    {
                        "event": "http_request",
                        "request_id": request_id,
                        "method": request.method,
                        "path": request.url.path,
                        "status": response.status_code,
                        "elapsed_ms": elapsed_ms,
                    },
                    separators=(",", ":"),
                )
            )
        return response

    app.state.job_store = store

    @app.get("/health", response_model=HealthResponse)
    @app.get("/v1/health", response_model=HealthResponse)
    def health() -> dict[str, str]:
        return {"status": "ok"}

    def _is_torch_cuda_available() -> bool:
        if os.environ.get("SUPERK_FORCE_CPU") == "1":
            return False
        if importlib.util.find_spec("torch") is None:
            return False
        try:
            torch = importlib.import_module("torch")
            cuda = getattr(torch, "cuda", None)
            is_available = getattr(cuda, "is_available", None)
            return bool(callable(is_available) and is_available())
        except Exception:
            return False

    @app.get("/v1/models/status", response_model=ModelStatusResponse)
    def model_status() -> dict[str, object]:
        """Return model loading, idle timeout, and GPU/cleaner runtime capability status."""
        ort_providers = preferred_providers()
        torch_cuda = _is_torch_cuda_available()
        service_root = Path(__file__).resolve().parents[1]
        model_dir = (
            runtime_settings.model_dir
            if runtime_settings.model_dir.is_absolute()
            else (service_root / runtime_settings.model_dir)
        )
        has_lama_onnx = (model_dir / "anime-manga-big-lama.onnx").is_file()
        has_lama_pt = (
            (model_dir / "anime-manga-big-lama.pt").is_file()
            and importlib.util.find_spec("torch") is not None
        )
        big_lama_available = bool(has_lama_onnx or has_lama_pt)
        ocr_gate_available = importlib.util.find_spec("paddleocr") is not None
        artwork_classifier_available = (model_dir / "text_vs_artwork.onnx").is_file()
        parity_warnings: list[str] = []
        if not ocr_gate_available:
            parity_warnings.append(
                "PaddleOCR verification gate unavailable; "
                "artwork false positives may increase compared to local desktop."
            )
        if not artwork_classifier_available:
            parity_warnings.append(
                "text_vs_artwork.onnx classifier unavailable; optional artwork pre-filter disabled."
            )
        return {
            "loaded": store.is_model_loaded(),
            "idle_timeout_seconds": store.model_idle_timeout_seconds,
            "gpu_available": bool(is_gpu_available() or torch_cuda),
            "ort_providers": ort_providers,
            "torch_cuda": torch_cuda,
            "inpainting_backend": "lama-large" if big_lama_available else "aot",
            "big_lama_available": big_lama_available,
            "ocr_gate_available": ocr_gate_available,
            "artwork_classifier_available": artwork_classifier_available,
            "parity_warnings": parity_warnings,
            "active_jobs": store.active_job_count(),
            "max_queued_jobs": store.max_queued_jobs,
            "neural_breaker_open": is_gpu_suspended(),
        }

    @app.get("/v1/system/storage", response_model=StorageReportResponse)
    def system_storage() -> dict[str, object]:
        """Read-only disk usage report for job cache, models and temp dirs."""
        now_ms = time() * 1000.0
        cache_root = (
            runtime_settings.cache_dir.parent
            if runtime_settings.cache_dir.name == "jobs"
            else runtime_settings.cache_dir
        )

        job_entries: list[_JobDiskEntry] = []
        desktop_ini_hits: list[str] = []
        try:
            with os.scandir(store.cache_dir) as entries:
                for entry in entries:
                    if entry.name.lower() == "desktop.ini":
                        desktop_ini_hits.append(entry.path)
                        continue
                    if not entry.is_dir():
                        continue
                    job_ini = Path(entry.path) / "desktop.ini"
                    if job_ini.is_file():
                        desktop_ini_hits.append(str(job_ini))
                    job_entries.append(
                        {
                            "id": entry.name,
                            "bytes": _dir_stats(Path(entry.path))["bytes"],
                            "mtimeMs": entry.stat().st_mtime * 1000.0,
                        }
                    )
        except OSError:
            pass
        job_entries.sort(
            key=lambda item: (
                -item["bytes"],
                -item["mtimeMs"],
                item["id"],
            )
        )
        mtimes = [item["mtimeMs"] for item in job_entries]
        largest = [
            {
                "id": item["id"],
                "bytes": item["bytes"],
                "ageHours": round((now_ms - item["mtimeMs"]) / 3_600_000.0, 2),
            }
            for item in job_entries[:5]
        ]

        service_root = Path(__file__).resolve().parents[1]
        local_model_dir = (
            runtime_settings.model_dir
            if runtime_settings.model_dir.is_absolute()
            else (service_root / runtime_settings.model_dir)
        )
        models: list[dict[str, object]] = []
        for name, model_path in (
            ("local-models", local_model_dir),
            ("paddle", Path(os.environ["PADDLE_HOME"]) if os.environ.get("PADDLE_HOME") else cache_root / "paddle"),
            ("torch", Path(os.environ["TORCH_HOME"]) if os.environ.get("TORCH_HOME") else cache_root / "torch"),
            (
                "huggingface",
                Path(os.environ["HF_HOME"]) if os.environ.get("HF_HOME") else cache_root / "huggingface",
            ),
        ):
            present = model_path.is_dir()
            models.append(
                {
                    "name": name,
                    "path": str(model_path),
                    "bytes": _dir_stats(model_path)["bytes"] if present else None,
                    "present": present,
                }
            )

        temp_dir = cache_root / "temp"
        temp_bytes: int | None = (
            _dir_stats(temp_dir)["bytes"] if temp_dir.is_dir() else None
        )
        sqlite_bytes = 0
        for db_suffix in ("jobs.db", "jobs.db-wal", "jobs.db-shm"):
            db_file = cache_root / db_suffix
            try:
                if db_file.is_file():
                    sqlite_bytes += db_file.stat().st_size
            except OSError:
                pass

        return {
            "cache_dir": str(store.cache_dir),
            "retention_hours": runtime_settings.job_retention_hours,
            "jobs": {
                "count": len(job_entries),
                "bytes": sum(item["bytes"] for item in job_entries),
                "oldestMs": round(min(mtimes)) if mtimes else None,
                "newestMs": round(max(mtimes)) if mtimes else None,
                "largest": largest,
            },
            "models": models,
            "tempBytes": temp_bytes,
            "sqliteBytes": sqlite_bytes,
            "desktopIniHits": desktop_ini_hits,
        }

    @app.post("/v1/models/unload", response_model=ModelUnloadResponse)
    def unload_models() -> dict[str, object]:
        """Manually release heavy model memory if no jobs are active."""
        unloaded = store.unload_models(force=False)
        return {"unloaded": unloaded, "loaded": store.is_model_loaded()}

    @app.post("/v1/jobs", status_code=202, response_model=JobAcceptedResponse)
    async def create_job(
        image: Annotated[UploadFile, File()],
        project_id: Annotated[str | None, Form()] = None,
        cleaning_mode: Annotated[CleaningMode, Form()] = CleaningMode.SAFE,
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    ) -> dict[str, object]:
        source_bytes = await _validated_upload(
            image,
            max_upload_bytes=runtime_settings.max_upload_mb * 1024 * 1024,
            max_pixels=runtime_settings.max_image_megapixels * 1_000_000,
        )
        # submit() may run the (disk-I/O heavy) retention sweep — keep it off
        # the event loop like the upload decode.
        try:
            job_id = await asyncio.to_thread(
                store.submit,
                source_bytes,
                image.filename or "page",
                project_id,
                cleaning_mode,
                idempotency_key,
            )
        except QueueFullError as exc:
            raise HTTPException(
                status_code=429,
                detail=str(exc),
                headers={"Retry-After": "5"},
            ) from exc
        snap = store.get_snapshot(job_id)
        queue_pos = snap.get("queue_position") if snap else 1
        elapsed = snap.get("elapsed_ms") if snap else 0
        return {
            "job_id": job_id,
            "status": JobStatus.QUEUED.value,
            "stage": JobStage.QUEUED.value,
            "cleaning_mode": cleaning_mode.value,
            "queue_position": queue_pos,
            "elapsed_ms": elapsed,
        }

    @app.post("/v1/jobs/restore", status_code=200, response_model=JobSnapshotResponse)
    async def restore_job(
        source: Annotated[UploadFile, File()],
        clean: Annotated[UploadFile, File()],
        mask: Annotated[UploadFile, File()],
        review_mask: Annotated[UploadFile, File()],
        protected_mask: Annotated[UploadFile, File()],
        regions: Annotated[str, Form()],
        job_id: Annotated[str | None, Form()] = None,
        project_id: Annotated[str | None, Form()] = None,
        cleaning_mode: Annotated[CleaningMode, Form()] = CleaningMode.SAFE,
    ) -> dict[str, object]:
        max_bytes = runtime_settings.max_upload_mb * 1024 * 1024
        max_px = runtime_settings.max_image_megapixels * 1_000_000
        png_types = {"image/png", "application/octet-stream"}
        source_bytes = await _validated_upload(source, max_upload_bytes=max_bytes, max_pixels=max_px)
        clean_bytes = await _validated_upload(clean, max_upload_bytes=max_bytes, max_pixels=max_px)
        mask_bytes = await _validated_upload(
            mask,
            max_upload_bytes=max_bytes,
            allowed_formats={"PNG"},
            allowed_media_types=png_types,
            max_pixels=max_px,
        )
        review_bytes = await _validated_upload(
            review_mask,
            max_upload_bytes=max_bytes,
            allowed_formats={"PNG"},
            allowed_media_types=png_types,
            max_pixels=max_px,
        )
        protected_bytes = await _validated_upload(
            protected_mask,
            max_upload_bytes=max_bytes,
            allowed_formats={"PNG"},
            allowed_media_types=png_types,
            max_pixels=max_px,
        )
        try:
            restored = await asyncio.to_thread(
                store.restore_client_job,
                job_id=job_id,
                source_bytes=source_bytes,
                clean_bytes=clean_bytes,
                mask_bytes=mask_bytes,
                review_mask_bytes=review_bytes,
                protected_mask_bytes=protected_bytes,
                regions_json=regions,
                cleaning_mode=cleaning_mode,
                project_id=project_id,
            )
        except RuntimeError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from None
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from None
        return restored.snapshot()

    @app.delete("/v1/projects/{project_id}", response_model=DeleteProjectResponse)
    def delete_project(project_id: str) -> dict[str, object]:
        """Cascading deletion of all cleaner jobs and assets associated with a project."""
        removed = store.delete_project(project_id)
        return {"project_id": project_id, "deleted_jobs": removed}

    @app.post("/v1/jobs/purge", response_model=PurgeResponse)
    def purge_jobs(days: int | None = None) -> dict[str, int]:
        """Manually sweep finished job assets (retention window = 0 by default, or older than `days`)."""
        if days is not None and days > 0:
            removed = store.sweep_completed(
                days=float(days),
                sweep_projects=bool(days >= 30),
                sweep_temp=True,
            )
        else:
            removed = store.sweep_completed(retention_hours=0.0)
        return {"deleted": removed}

    @app.post("/v1/jobs/flush-memory", response_model=FlushMemoryResponse)
    def flush_memory() -> dict[str, str]:
        """Manually trigger model release, garbage collection and OS working set trim."""
        store.unload_models(force=False)
        store.trim_memory()
        return {"status": "ok"}

    @app.delete("/v1/jobs/{job_id}", response_model=DeleteJobResponse)
    def delete_job(job_id: str) -> dict[str, str]:
        _job_or_404(store, job_id)
        try:
            store.delete_job(job_id)
        except RuntimeError:
            raise HTTPException(
                status_code=409,
                detail="Job is still active.",
            ) from None
        return {"job_id": job_id, "status": "deleted"}

    @app.get("/v1/jobs/{job_id}", response_model=JobSnapshotResponse)
    def get_job(job_id: str, response: Response) -> dict[str, object]:
        response.headers["Cache-Control"] = "no-store"
        snap = store.get_snapshot(job_id)
        if snap is None:
            raise HTTPException(status_code=404, detail="Job not found.")
        return snap

    @app.get("/v1/jobs/{job_id}/result", response_model=CleaningResult)
    def get_result(job_id: str, response: Response) -> dict[str, object]:
        response.headers["Cache-Control"] = "no-store"
        job = _job_or_404(store, job_id)
        with job.lock:
            if job.status is not JobStatus.SUCCEEDED or job.result is None:
                raise HTTPException(status_code=409, detail="Job is not complete.")
            return job.result.model_dump(mode="json")

    @app.get("/v1/jobs/{job_id}/assets/{asset_name}")
    def get_asset(job_id: str, asset_name: str) -> FileResponse:
        if asset_name not in {
            "source.png",
            "clean.png",
            "mask.png",
            "review-mask.png",
            "protected-mask.png",
        }:
            raise HTTPException(status_code=404, detail="Asset not found.")
        job = _job_or_404(store, job_id)
        with job.lock:
            if job.status is not JobStatus.SUCCEEDED or job.asset_dir is None:
                raise HTTPException(status_code=409, detail="Job is not complete.")
            asset_path = job.asset_dir / asset_name
        if not asset_path.is_file():
            raise HTTPException(status_code=404, detail="Asset not found.")
        return FileResponse(
            asset_path,
            media_type="image/png",
            headers={"Cache-Control": "no-store"},
        )

    @app.post(
        "/v1/jobs/{job_id}/regions/{region_id}/retry",
        status_code=202,
        response_model=RetryAcceptedResponse,
    )
    async def retry_region(
        job_id: str,
        region_id: str,
        mask: Annotated[UploadFile, File()],
        cleaner: Annotated[str, Form()] = "auto",
        action: Annotated[ManualRegionAction, Form()] = (
            ManualRegionAction.AUTOMATIC
        ),
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    ) -> dict[str, str]:
        _job_or_404(store, job_id)
        if cleaner not in RETRY_CLEANERS:
            raise HTTPException(status_code=422, detail="Unknown cleaner.")
        mask_bytes = await _validated_upload(
            mask,
            max_upload_bytes=runtime_settings.max_upload_mb * 1024 * 1024,
            allowed_formats={"PNG"},
            allowed_media_types={"image/png"},
            max_pixels=runtime_settings.max_image_megapixels * 1_000_000,
        )
        parent = _job_or_404(store, job_id)
        with parent.lock:
            if parent.status is not JobStatus.SUCCEEDED or parent.result is None:
                raise HTTPException(status_code=409, detail="Job is not complete.")
            if not any(region.id == region_id for region in parent.result.regions):
                raise HTTPException(status_code=404, detail=f"Region not found: {region_id}")
        try:
            derived_id = store.submit_retry(
                job_id,
                region_id,
                mask_bytes,
                cleaner,
                action,
                idempotency_key=idempotency_key,
            )
        except KeyError:
            raise HTTPException(status_code=404, detail="Job not found.") from None
        except RuntimeError:
            raise HTTPException(status_code=409, detail="Job is not complete.") from None
        return {
            "job_id": derived_id,
            "status": JobStatus.QUEUED.value,
            "stage": JobStage.QUEUED.value,
        }


    register_tool_routes(app, store=store, runtime_settings=runtime_settings)

    return app


app = create_app()
