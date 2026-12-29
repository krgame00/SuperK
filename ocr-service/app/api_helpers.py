from __future__ import annotations

import asyncio
import io
import logging
import os
from collections.abc import Callable
from pathlib import Path

from fastapi import HTTPException, UploadFile
from PIL import Image, UnidentifiedImageError

from app.cleaners.anime_lama import AnimeLamaCleaner
from app.cleaners.aot import AotCleaner
from app.cleaners.flat import FlatCleaner, GradientCleaner
from app.cleaners.lama_large import LamaLargeCleaner
from app.cleaners.screentone import ScreentoneCleaner
from app.cleaners.tier_router import TieredInpainter
from app.detector import HybridTextDetector
from app.jobs import JobStore, Pipeline
from app.model_store import ChecksumMismatch, ModelStore
from app.pipeline import RETRY_CLEANER_ALIASES, CleaningPipeline
from app.residual_probe import CompositeResidualProbe
from app.schemas import CleanerRoute
from app.settings import Settings

SUPPORTED_MEDIA_TYPES = {
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
    "image/avif",
    "image/bmp",
    "image/x-ms-bmp",
    "image/tiff",
    "image/jfif",
    "image/jpg",
    "image/pjpeg",
    "image/x-png",
    "application/octet-stream",
}
# Common manga scan and web formats; decoded to RGB in jobs.
SUPPORTED_FORMATS = {"PNG", "JPEG", "WEBP", "GIF", "AVIF", "BMP", "TIFF", "MPO"}
RETRY_CLEANERS = {"auto", *RETRY_CLEANER_ALIASES}


def _dir_stats(path: Path) -> dict[str, int]:
    """Recursive byte and file counts; tolerant of missing or unreadable dirs."""
    total_bytes = 0
    file_count = 0
    try:
        with os.scandir(path) as entries:
            for entry in entries:
                try:
                    if entry.is_dir(follow_symlinks=False):
                        sub = _dir_stats(Path(entry.path))
                        total_bytes += sub["bytes"]
                        file_count += sub["fileCount"]
                    else:
                        total_bytes += entry.stat().st_size
                        file_count += 1
                except OSError:
                    continue
    except OSError:
        pass
    return {"bytes": total_bytes, "fileCount": file_count}


async def _validated_upload(
    upload: UploadFile,
    *,
    max_upload_bytes: int,
    allowed_formats: set[str] = SUPPORTED_FORMATS,
    allowed_media_types: set[str] = SUPPORTED_MEDIA_TYPES,
    max_pixels: int | None = None,
) -> bytes:
    if upload.content_type not in allowed_media_types:
        raise HTTPException(status_code=415, detail="Unsupported image type.")
    source_bytes = await upload.read(max_upload_bytes + 1)
    if len(source_bytes) > max_upload_bytes:
        raise HTTPException(status_code=413, detail="Image is too large.")
    # CPU-bound decode runs in a worker thread — on the event loop it would
    # serialize every concurrent upload.
    await asyncio.to_thread(
        _validate_image_bytes,
        source_bytes,
        allowed_formats=allowed_formats,
        max_pixels=max_pixels,
    )
    return source_bytes


def _validate_image_bytes(
    source_bytes: bytes,
    *,
    allowed_formats: set[str],
    max_pixels: int | None,
) -> None:
    try:
        with Image.open(io.BytesIO(source_bytes)) as image:
            # Reject oversized dimensions BEFORE decoding — a compressed
            # bomb passes the byte check but would allocate gigabytes of RAM.
            if max_pixels is not None and image.width * image.height > max_pixels:
                raise HTTPException(
                    status_code=413,
                    detail="Image dimensions are too large.",
                )
            image.load()
            image_format = image.format
    except Image.DecompressionBombError:
        raise HTTPException(
            status_code=413,
            detail="Image dimensions are too large.",
        ) from None
    except (UnidentifiedImageError, OSError, ValueError):
        raise HTTPException(
            status_code=415,
            detail="Invalid image data.",
        ) from None
    if image_format not in allowed_formats:
        raise HTTPException(status_code=415, detail="Unsupported image type.")


def _job_or_404(store: JobStore, job_id: str):
    job = store.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    return job


LOGGER = logging.getLogger(__name__)


def _load_lama_cleaner(model_store: ModelStore):
    """Load Big LaMa cleaner: prefers ONNX (Windows DirectML baseline) unless SUPERK_PREFER_TORCH_LAMA=1,
    falling back to locally present manifest-verified TorchScript anime-manga-big-lama.pt."""
    prefer_torch = os.getenv("SUPERK_PREFER_TORCH_LAMA") == "1"

    def _try_onnx():
        try:
            return LamaLargeCleaner.from_model_store(model_store)
        except Exception:
            return None

    def _try_torch():
        spec = model_store.manifest.get("anime-lama")
        if spec is None:
            return None
        pt_path = model_store.model_dir / spec.filename
        if not pt_path.is_file():
            return None
        try:
            model_store._verify(pt_path, spec)
            return AnimeLamaCleaner.from_model_path(pt_path)
        except ChecksumMismatch as exc:
            LOGGER.warning("Rejecting unverified TorchScript checkpoint %s: %s", pt_path, exc)
            return None
        except Exception:
            return None

    if prefer_torch:
        return _try_torch() or _try_onnx()
    return _try_onnx() or _try_torch()


def _resolve_manifest_path(service_root: Path) -> Path:
    """Resolve models manifest, falling back to image-level copy when /app/models is an empty volume."""
    primary = service_root / "models" / "manifest.json"
    if primary.is_file():
        return primary
    fallback = service_root / "models_manifest.json"
    if fallback.is_file():
        return fallback
    return primary


def _default_pipeline_factory(settings: Settings) -> Callable[[], Pipeline]:
    def build() -> Pipeline:
        service_root = Path(__file__).resolve().parents[1]
        model_dir = (
            settings.model_dir
            if settings.model_dir.is_absolute()
            else (service_root / settings.model_dir)
        )
        model_store = ModelStore.from_manifest(
            model_dir,
            _resolve_manifest_path(service_root),
        )
        detector = HybridTextDetector.from_model_store(model_store)
        lama_large = _load_lama_cleaner(model_store)

        aot = AotCleaner(model_store)
        flat = FlatCleaner()
        gradient = GradientCleaner()
        artwork = lama_large if lama_large is not None else aot
        tiered = TieredInpainter(
            tier1_cleaner=flat,
            tier2_cleaner=gradient,
            tier3_cleaner=artwork,
        )
        screentone = ScreentoneCleaner(fallback_cleaner=artwork)

        force_all_lama = os.getenv("SUPERK_FORCE_ALL_LAMA") == "1"
        if force_all_lama and lama_large is not None:
            cleaners: dict = {
                CleanerRoute.FLAT: lama_large,
                CleanerRoute.GRADIENT: lama_large,
                CleanerRoute.ARTWORK: lama_large,
                "flat": flat,
                "gradient": gradient,
                "hybrid": tiered,
                "tiered": tiered,
                "screentone": screentone,
                "screentone_fast": screentone,
                "lama-large": lama_large,
                "anime-lama": lama_large,
                "aot": aot,
            }
        else:
            cleaners = {
                CleanerRoute.FLAT: flat,
                CleanerRoute.GRADIENT: gradient,
                CleanerRoute.ARTWORK: artwork,
                "flat": flat,
                "gradient": gradient,
                "hybrid": tiered,
                "tiered": tiered,
                "screentone": screentone,
                "screentone_fast": screentone,
                "aot": aot,
            }
            if lama_large is not None:
                cleaners["lama-large"] = lama_large
                cleaners["anime-lama"] = lama_large

        return CleaningPipeline(
            detector=detector,
            cleaners=cleaners,
            residual_probe=CompositeResidualProbe(detector.ctd_detector),
        )

    return build
