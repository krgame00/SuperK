from __future__ import annotations

import hashlib
import io
import json
import logging
import os
import re
import shutil
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from time import perf_counter
from typing import TYPE_CHECKING

import numpy as np
from PIL import Image

from app.pipeline import PipelineOutput
from app.schemas import (
    CleaningMode,
    CleaningResult,
    JobProgress,
    JobStage,
    JobStatus,
    RegionRecord,
)

if TYPE_CHECKING:
    from app.jobs import JobStore

LOGGER = logging.getLogger(__name__)


def _trim_process_memory(aggressive: bool = True) -> None:
    try:
        import gc

        if aggressive:
            gc.collect()
        else:
            gc.collect(1)

        try:
            import torch

            if torch.cuda.is_available():
                torch.cuda.empty_cache()
                if hasattr(torch.cuda, "ipc_collect"):
                    torch.cuda.ipc_collect()
        except Exception:
            pass

        try:
            import ctypes
            from ctypes import wintypes

            # On Windows: EmptyWorkingSet releases idle pages back to the OS memory manager
            if hasattr(ctypes, "windll") and hasattr(ctypes.windll, "psapi") and hasattr(ctypes.windll, "kernel32"):
                get_process = ctypes.windll.kernel32.GetCurrentProcess
                empty_working_set = ctypes.windll.psapi.EmptyWorkingSet
                get_process.restype = wintypes.HANDLE
                empty_working_set.argtypes = [wintypes.HANDLE]
                empty_working_set.restype = wintypes.BOOL
                empty_working_set(get_process())
            # On Linux/glibc: malloc_trim
            elif hasattr(ctypes, "CDLL"):
                try:
                    libc = ctypes.CDLL("libc.so.6")
                    if hasattr(libc, "malloc_trim"):
                        libc.malloc_trim(0)
                except Exception:
                    pass
        except Exception:
            pass
    except Exception:
        pass


@dataclass
class JobState:
    id: str
    filename: str
    source_bytes: bytes
    parent_id: str | None = None
    project_id: str | None = None
    cleaning_mode: CleaningMode = CleaningMode.SAFE
    status: JobStatus = JobStatus.QUEUED
    stage: JobStage = JobStage.QUEUED
    completed_regions: int = 0
    total_regions: int = 0
    elapsed_ms: int = 0
    result: CleaningResult | None = None
    output: PipelineOutput | None = None
    asset_dir: Path | None = None
    error: str | None = None
    submitted_at: float = field(default_factory=perf_counter)
    started_at: float | None = None
    lock: threading.RLock = field(default_factory=threading.RLock)

    def snapshot(self, queue_position: int | None = None) -> dict[str, object]:
        with self.lock:
            elapsed = self._current_elapsed_ms()
            progress = JobProgress(
                stage=self.stage,
                completed_regions=self.completed_regions,
                total_regions=self.total_regions,
                elapsed_ms=elapsed,
                queue_position=queue_position,
            )
            return {
                "job_id": self.id,
                "status": self.status.value,
                "stage": self.stage.value,
                "progress": progress.model_dump(mode="json"),
                "error": self.error,
                "cleaning_mode": self.cleaning_mode.value,
                "queue_position": queue_position,
                "elapsed_ms": elapsed,
            }

    def _current_elapsed_ms(self) -> int:
        if self.started_at is not None and self.status is JobStatus.RUNNING:
            return round((perf_counter() - self.started_at) * 1000)
        if self.status is JobStatus.QUEUED:
            return round((perf_counter() - self.submitted_at) * 1000)
        return self.elapsed_ms


def restore_job_from_disk(self: JobStore, job_id: str) -> JobState | None:
    candidate_dirs = [self.cache_dir]
    for fallback in (
        Path(__file__).resolve().parent.parent / ".cache" / "jobs",
        Path(__file__).resolve().parent.parent.parent / ".cache" / "jobs",
    ):
        if fallback.exists() and fallback not in candidate_dirs:
            candidate_dirs.append(fallback)

    job_dir = None
    for candidate in candidate_dirs:
        target = candidate / job_id
        if (target / "result.json").is_file():
            job_dir = target
            break

    if job_dir is None:
        return None
    result_file = job_dir / "result.json"
    try:
        import json
        result_data = json.loads(result_file.read_text(encoding="utf-8"))
        result = CleaningResult.model_validate(result_data)
        if result.job_id != job_id:
            return None
        for asset in ["source.png", "clean.png", "mask.png", "review-mask.png", "protected-mask.png"]:
            if not (job_dir / asset).is_file():
                return None
        project_tag = job_dir / "project_id.txt"
        project_id = (
            project_tag.read_text(encoding="utf-8").strip()
            if project_tag.is_file()
            else None
        )
        job = JobState(
            id=job_id,
            filename="restored.png",
            source_bytes=b"",
            status=JobStatus.SUCCEEDED,
            stage=JobStage.COMPLETE,
            result=result,
            asset_dir=job_dir,
            project_id=project_id,
            cleaning_mode=result.cleaning_mode,
        )
        self._jobs[job_id] = job
        self._persist_job(job)
        return job
    except Exception:
        return None


def restore_client_job(
    self: JobStore,
    *,
    job_id: str | None,
    source_bytes: bytes,
    clean_bytes: bytes,
    mask_bytes: bytes,
    review_mask_bytes: bytes,
    protected_mask_bytes: bytes,
    regions_json: str,
    cleaning_mode: CleaningMode = CleaningMode.SAFE,
) -> JobState:
    resolved_id = (
        job_id
        if isinstance(job_id, str) and re.fullmatch(r"[0-9a-f]{32}", job_id)
        else uuid.uuid4().hex
    )
    with self._jobs_lock:
        existing = self._jobs.get(resolved_id)
    if existing is not None:
        with existing.lock:
            if existing.status in (JobStatus.QUEUED, JobStatus.RUNNING):
                raise RuntimeError("Job is still active.")
    source_rgb = _decode_rgb(source_bytes)
    height, width = source_rgb.shape[:2]
    try:
        raw_regions = json.loads(regions_json)
        if not isinstance(raw_regions, list):
            raise ValueError("regions must be a JSON array")
        regions = [RegionRecord.model_validate(item) for item in raw_regions]
    except Exception as exc:
        raise ValueError("Invalid regions JSON payload.") from exc

    target = self.cache_dir / resolved_id
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.parent / f".{resolved_id}.{uuid.uuid4().hex}.tmp"
    temporary.mkdir()
    try:
        (temporary / "source.png").write_bytes(source_bytes)
        (temporary / "clean.png").write_bytes(clean_bytes)
        (temporary / "mask.png").write_bytes(mask_bytes)
        (temporary / "review-mask.png").write_bytes(review_mask_bytes)
        (temporary / "protected-mask.png").write_bytes(protected_mask_bytes)
        source_hash = hashlib.sha256(source_bytes).hexdigest()
        result = CleaningResult(
            job_id=resolved_id,
            source_hash=source_hash,
            width=width,
            height=height,
            clean_asset=f"/v1/jobs/{resolved_id}/assets/clean.png",
            mask_asset=f"/v1/jobs/{resolved_id}/assets/mask.png",
            review_mask_asset=f"/v1/jobs/{resolved_id}/assets/review-mask.png",
            protected_mask_asset=f"/v1/jobs/{resolved_id}/assets/protected-mask.png",
            regions=regions,
            timings_ms={"restored": 1},
            awaiting_review=any(
                r.status.value == "needs_review" and r.automatic_action.value == "clean"
                for r in regions
            ),
            cleaning_mode=CleaningMode(cleaning_mode),
        )
        (temporary / "result.json").write_text(result.model_dump_json(), encoding="utf-8")
        if target.exists():
            shutil.rmtree(target, ignore_errors=True)
        try:
            temporary.replace(target)
        except OSError:
            if target.exists():
                shutil.rmtree(target, ignore_errors=True)
            shutil.move(str(temporary), str(target))
    except Exception:
        shutil.rmtree(temporary, ignore_errors=True)
        raise

    job = JobState(
        id=resolved_id,
        filename="restored.png",
        source_bytes=b"",
        status=JobStatus.SUCCEEDED,
        stage=JobStage.COMPLETE,
        result=result,
        asset_dir=target,
        cleaning_mode=CleaningMode(cleaning_mode),
    )
    with self._jobs_lock:
        self._jobs[resolved_id] = job
    self._persist_job(job)
    return job


def sweep_completed(
    self: JobStore,
    *,
    retention_hours: float | None = None,
    days: float | None = None,
    sweep_projects: bool = False,
    sweep_temp: bool = False,
) -> int:
    """Delete finished job asset dirs older than the retention window.

    retention_hours=0 purges every non-active job. If days is provided,
    it takes precedence (hours = days * 24.0).
    sweep_projects=True also removes project-tagged jobs older than cutoff.
    sweep_temp=True also removes stale files older than cutoff in temp directories.
    """
    if days is not None:
        hours = float(days) * 24.0
    else:
        hours = self.retention_hours if retention_hours is None else retention_hours
    if retention_hours is None and days is None and self.retention_hours <= 0.0:
        return 0
    active = self._active_job_ids()
    cutoff = time.time() - max(hours, 0.0) * 3600.0
    removed = 0
    if self.cache_dir.exists():
        for entry in self.cache_dir.iterdir():
            if not entry.is_dir() or entry.name.startswith(".") or entry.name in active:
                continue
            if not sweep_projects and (entry / "project_id.txt").is_file():
                continue
            marker = entry / "result.json"
            try:
                mtime = marker.stat().st_mtime if marker.is_file() else entry.stat().st_mtime
            except OSError:
                continue
            if mtime <= cutoff:
                shutil.rmtree(entry, ignore_errors=True)
                removed += 1

    if sweep_temp:
        _sweep_app_temp_dir(self.cache_dir.parent / "temp", cutoff)

    self._drop_jobs_with_missing_assets()
    return removed


def _sweep_app_temp_dir(temp_dir: Path, cutoff: float) -> None:
    if not (temp_dir.exists() and not temp_dir.is_symlink() and temp_dir.is_dir()):
        return
    try:
        resolved_root = temp_dir.resolve()
        if resolved_root == resolved_root.parent:
            return
        for item in temp_dir.iterdir():
            try:
                if item.is_symlink() or not item.resolve().is_relative_to(resolved_root):
                    continue
                if item.lstat().st_mtime <= cutoff:
                    shutil.rmtree(item, ignore_errors=True) if item.is_dir() else item.unlink(missing_ok=True)
            except OSError:
                continue
    except OSError:
        pass


def drop_jobs_with_missing_assets(self: JobStore) -> None:
    with self._jobs_lock:
        stale = [
            job_id
            for job_id, job in self._jobs.items()
            if job.status is JobStatus.FAILED
            or (
                job.status is JobStatus.SUCCEEDED
                and job.asset_dir is not None
                and not job.asset_dir.exists()
            )
        ]
        for job_id in stale:
            self._jobs.pop(job_id, None)
    if stale:
        self._sqlite.delete_many(stale)


def delete_job(self: JobStore, job_id: str) -> bool:
    """Delete one finished job's assets and registry entry."""
    if not isinstance(job_id, str) or re.fullmatch(r"[0-9a-f]{32}", job_id) is None:
        return False
    with self._jobs_lock:
        job = self._jobs.get(job_id)
    if job is None:
        job_dir = self.cache_dir / job_id
        if job_dir.is_dir():
            shutil.rmtree(job_dir, ignore_errors=True)
            self._sqlite.delete(job_id)
            return True
        self._sqlite.delete(job_id)
        return False
    with job.lock:
        if job.status in (JobStatus.QUEUED, JobStatus.RUNNING):
            raise RuntimeError("job is still active")
        asset_dir = job.asset_dir
        if asset_dir is not None:
            # Remove under the job lock so an in-flight retry job reading
            # the same parent assets cannot race the deletion.
            shutil.rmtree(asset_dir, ignore_errors=True)
    with self._jobs_lock:
        self._jobs.pop(job_id, None)
    self._sqlite.delete(job_id)
    return True


def delete_project(self: JobStore, project_id: str) -> int:
    """Cascading deletion of all jobs and assets for a project."""
    if not project_id:
        return 0
    target_job_ids: set[str] = set()
    with self._jobs_lock:
        for jid, j in self._jobs.items():
            if j.project_id == project_id:
                target_job_ids.add(jid)

    if self.cache_dir.exists():
        for entry in self.cache_dir.iterdir():
            if not entry.is_dir() or entry.name.startswith("."):
                continue
            tag = entry / "project_id.txt"
            if tag.is_file():
                try:
                    if tag.read_text(encoding="utf-8").strip() == project_id:
                        target_job_ids.add(entry.name)
                except OSError:
                    pass

    removed = 0
    for jid in target_job_ids:
        try:
            if self.delete_job(jid):
                removed += 1
        except Exception:
            pass
    return removed


def complete_job(
    self: JobStore,
    job: JobState,
    output: PipelineOutput,
    image_shape: tuple[int, int],
    *,
    parent_asset_dir: Path | None = None,
    parent_output: PipelineOutput | None = None,
) -> None:
    with job.lock:
        if job.status is not JobStatus.RUNNING:
            # The watchdog already failed this job (timeout) — discard
            # the late result entirely. Nothing may be written: a
            # result.json on disk would resurrect the job as SUCCEEDED
            # after a restart.
            LOGGER.warning(
                "job %s completed after failing; discarding result",
                job.id,
            )
            return
    self._update_progress(
        job,
        JobStage.ENCODING,
        len(output.regions),
        len(output.regions),
    )
    asset_dir = self._write_assets(
        job.id,
        output,
        job.project_id,
        parent_asset_dir=parent_asset_dir,
        parent_output=parent_output,
    )
    height, width = image_shape
    with job.lock:
        source_bytes = job.source_bytes
    if source_bytes:
        source_hash = hashlib.sha256(source_bytes).hexdigest()
    elif (
        job.parent_id is not None
        and (parent := self.get(job.parent_id)) is not None
        and parent.result is not None
    ):
        source_hash = parent.result.source_hash
    else:
        source_hash = hashlib.sha256(output.source_image.tobytes()).hexdigest()

    result = CleaningResult(
        job_id=job.id,
        source_hash=source_hash,
        width=width,
        height=height,
        clean_asset=f"/v1/jobs/{job.id}/assets/clean.png",
        mask_asset=f"/v1/jobs/{job.id}/assets/mask.png",
        review_mask_asset=(
            f"/v1/jobs/{job.id}/assets/review-mask.png"
        ),
        protected_mask_asset=(
            f"/v1/jobs/{job.id}/assets/protected-mask.png"
        ),
        regions=output.regions,
        timings_ms=output.timings_ms,
        awaiting_review=output.awaiting_review,
        cleaning_mode=job.cleaning_mode,
    )
    try:
        (asset_dir / "result.json").write_text(result.model_dump_json(), encoding="utf-8")
    except Exception:
        LOGGER.exception("failed to persist result.json for job %s", job.id)

    with job.lock:
        if job.status is not JobStatus.RUNNING:
            # The watchdog fired while assets were being written — remove
            # the partial dir so nothing restorable is left behind.
            LOGGER.warning(
                "job %s failed while completing; removing partial assets",
                job.id,
            )
            shutil.rmtree(asset_dir, ignore_errors=True)
            return
        job.asset_dir = asset_dir
        job.output = None  # Evict full numpy array to free RAM
        job.result = result
        job.source_bytes = b""
        job.status = JobStatus.SUCCEEDED
        job.stage = JobStage.COMPLETE
        job.elapsed_ms = job._current_elapsed_ms()
        job.started_at = None
    with self._jobs_lock:
        if output.source_image.shape[:2] == (height, width):
            self._last_completed_output = (job.id, output)
        elif (
            job.parent_id is not None
            and self._last_completed_output is not None
            and self._last_completed_output[0] == job.parent_id
        ):
            prev_out = self._last_completed_output[1]
            self._last_completed_output = (
                job.id,
                PipelineOutput(
                    source_image=prev_out.source_image,
                    clean_image=prev_out.clean_image,
                    mask=prev_out.mask,
                    review_mask=prev_out.review_mask,
                    protected_mask=prev_out.protected_mask,
                    regions=output.regions,
                    timings_ms=output.timings_ms,
                    awaiting_review=output.awaiting_review,
                    cleaning_mode=output.cleaning_mode,
                ),
            )


def write_job_assets(
    self: JobStore,
    job_id: str,
    output: PipelineOutput,
    project_id: str | None = None,
    *,
    parent_asset_dir: Path | None = None,
    parent_output: PipelineOutput | None = None,
) -> Path:
    target = self.cache_dir / job_id
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.parent / f".{job_id}.{uuid.uuid4().hex}.tmp"
    temporary.mkdir()
    try:
        if project_id:
            (temporary / "project_id.txt").write_text(project_id, encoding="utf-8")
        p_src = parent_output.source_image if parent_output is not None else None
        p_clean = parent_output.clean_image if parent_output is not None else None
        p_mask = parent_output.mask if parent_output is not None else None
        p_rev = parent_output.review_mask if parent_output is not None else None
        p_prot = parent_output.protected_mask if parent_output is not None else None
        asset_pairs = [
            ("source.png", output.source_image, p_src),
            ("clean.png", output.clean_image, p_clean),
            ("mask.png", output.mask, p_mask),
            ("review-mask.png", output.review_mask, p_rev),
            ("protected-mask.png", output.protected_mask, p_prot),
        ]
        for filename, arr, parent_arr in asset_pairs:
            if (
                parent_asset_dir is not None
                and parent_arr is not None
                and arr is parent_arr
                and (parent_asset_dir / filename).is_file()
            ):
                src_asset = parent_asset_dir / filename
                dst_asset = temporary / filename
                try:
                    os.link(src_asset, dst_asset)
                except OSError:
                    shutil.copy2(src_asset, dst_asset)
            else:
                Image.fromarray(arr).save(temporary / filename, compress_level=1)
        if target.exists():
            shutil.rmtree(target, ignore_errors=True)
        try:
            temporary.replace(target)
        except OSError:
            if target.exists():
                shutil.rmtree(target, ignore_errors=True)
            shutil.move(str(temporary), str(target))
    except Exception:
        shutil.rmtree(temporary, ignore_errors=True)
        raise
    return target


def _decode_rgb(source_bytes: bytes) -> np.ndarray:
    with Image.open(io.BytesIO(source_bytes)) as image:
        return np.asarray(image.convert("RGB")).copy()


def _decode_mask(source_bytes: bytes) -> np.ndarray:
    with Image.open(io.BytesIO(source_bytes)) as image:
        return np.asarray(image.convert("L")).copy()
