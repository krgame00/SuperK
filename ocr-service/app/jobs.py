from __future__ import annotations

import json
import logging
import re
import shutil
import threading
import time
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Protocol

import numpy as np

from app.job_store_io import (
    JobState,
    _decode_mask,
    _decode_rgb,
    _trim_process_memory,
    complete_job,
    delete_job,
    delete_project,
    drop_jobs_with_missing_assets,
    restore_client_job,
    restore_job_from_disk,
    sweep_completed,
    write_job_assets,
)
from app.job_store_sqlite import JobSqliteStore
from app.job_worker import run_job_execution, run_retry_execution
from app.pipeline import PipelineOutput, ProgressCallback
from app.schemas import (
    CleaningMode,
    CleaningResult,
    JobStage,
    JobStatus,
    ManualRegionAction,
)

__all__ = [
    "JobState",
    "JobStore",
    "LOGGER",
    "Pipeline",
    "PipelineFactory",
    "RetryablePipeline",
    "_decode_mask",
    "_decode_rgb",
    "_trim_process_memory",
]

LOGGER = logging.getLogger(__name__)


class Pipeline(Protocol):
    def run(
        self,
        image_rgb: np.ndarray,
        progress_callback: ProgressCallback | None = None,
        cleaning_mode: CleaningMode = CleaningMode.SAFE,
    ) -> PipelineOutput: ...


class RetryablePipeline(Pipeline, Protocol):
    def retry_region(
        self,
        output: PipelineOutput,
        region_id: str,
        mask: np.ndarray,
        cleaner: str,
        action: ManualRegionAction,
    ) -> PipelineOutput: ...


class PipelineFactory(Protocol):
    def __call__(self) -> Pipeline: ...


class JobStore:
    def __init__(
        self,
        *,
        pipeline_factory: PipelineFactory,
        cache_dir: Path,
        max_workers: int = 1,
        retention_hours: float = 24.0,
        job_timeout_seconds: float = 900.0,
        model_idle_timeout_seconds: float = 15.0,
        on_persist: Callable[[JobState], None] | None = None,
        on_shutdown: Callable[[], None] | None = None,
    ) -> None:
        self.pipeline_factory = pipeline_factory
        self.cache_dir = cache_dir / "jobs"
        self.retention_hours = retention_hours
        self.job_timeout_seconds = job_timeout_seconds
        self.model_idle_timeout_seconds = model_idle_timeout_seconds
        self._on_persist = on_persist
        self._on_shutdown = on_shutdown
        self.executor = ThreadPoolExecutor(
            max_workers=max_workers,
            thread_name_prefix="superk-cleaner",
        )
        self._jobs: dict[str, JobState] = {}
        self._jobs_lock = threading.RLock()
        self._pipeline_instance: Pipeline | None = None
        self._last_completed_output: tuple[str, PipelineOutput] | None = None
        self._active_workers = 0
        self._idle_timer: threading.Timer | None = None
        self._last_sweep_at = 0.0
        if self.cache_dir.exists():
            for tmp in self.cache_dir.glob(".*.tmp"):
                shutil.rmtree(tmp, ignore_errors=True)
        self._sqlite = JobSqliteStore(cache_dir / "jobs.db")
        self._hydrate_from_sqlite()

    def _persist_job(self, job: JobState) -> None:
        try:
            self._sqlite.upsert(job)
        except Exception:
            LOGGER.warning("failed to persist job %s to sqlite", job.id, exc_info=True)
        if self._on_persist is not None:
            self._on_persist(job)

    def _forget_job(self, job_id: str) -> None:
        try:
            self._sqlite.delete(job_id)
        except Exception:
            LOGGER.warning("failed to remove job %s from sqlite", job_id, exc_info=True)

    def _hydrate_from_sqlite(self) -> None:
        try:
            interrupted = self._sqlite.mark_interrupted_active_jobs(
                "Interrupted by service restart"
            )
            if interrupted > 0:
                LOGGER.warning(
                    "marked %d interrupted active job(s) as failed after restart",
                    interrupted,
                )
            stale_ids: list[str] = []
            for row in self._sqlite.load_all():
                job_id = str(row["id"])
                try:
                    status = JobStatus(row["status"])
                    stage = JobStage(row["stage"])
                    cleaning_mode = CleaningMode(row["cleaning_mode"])
                except ValueError:
                    stale_ids.append(job_id)
                    continue

                asset_dir = Path(row["asset_dir"]) if row.get("asset_dir") else None
                result: CleaningResult | None = None
                if status is JobStatus.SUCCEEDED:
                    if asset_dir is None or not asset_dir.is_dir() or not row.get("result_json"):
                        stale_ids.append(job_id)
                        continue
                    try:
                        result = CleaningResult.model_validate(json.loads(row["result_json"]))
                    except Exception:
                        stale_ids.append(job_id)
                        continue

                job = JobState(
                    id=job_id,
                    filename=str(row["filename"]),
                    source_bytes=b"",
                    parent_id=row.get("parent_id"),
                    project_id=row.get("project_id"),
                    cleaning_mode=cleaning_mode,
                    status=status,
                    stage=stage,
                    completed_regions=int(row.get("completed_regions") or 0),
                    total_regions=int(row.get("total_regions") or 0),
                    elapsed_ms=int(row.get("elapsed_ms") or 0),
                    result=result,
                    asset_dir=asset_dir,
                    error=row.get("error"),
                )
                self._jobs[job_id] = job
            if stale_ids:
                self._sqlite.delete_many(stale_ids)
        except Exception:
            LOGGER.warning("failed to hydrate jobs from sqlite", exc_info=True)

    def submit(
        self,
        source_bytes: bytes,
        filename: str,
        project_id: str | None = None,
        cleaning_mode: CleaningMode = CleaningMode.SAFE,
    ) -> str:
        self._maybe_sweep()
        job_id = uuid.uuid4().hex
        job = JobState(
            id=job_id,
            filename=filename,
            source_bytes=source_bytes,
            project_id=project_id,
            cleaning_mode=CleaningMode(cleaning_mode),
        )
        with self._jobs_lock:
            if self._idle_timer is not None:
                self._idle_timer.cancel()
                self._idle_timer = None
            self._jobs[job_id] = job
        self._persist_job(job)
        self.executor.submit(self._run, job)
        return job_id

    def submit_retry(
        self,
        parent_id: str,
        region_id: str,
        mask_bytes: bytes,
        cleaner: str,
        action: ManualRegionAction,
    ) -> str:
        parent = self.get(parent_id)
        if parent is None:
            raise KeyError(parent_id)
        with parent.lock:
            if parent.status is not JobStatus.SUCCEEDED or parent.asset_dir is None:
                raise RuntimeError("parent job is not complete")
            filename = parent.filename
        job_id = uuid.uuid4().hex
        job = JobState(
            id=job_id,
            filename=filename,
            source_bytes=b"",
            parent_id=parent_id,
            project_id=parent.project_id,
            cleaning_mode=parent.cleaning_mode,
        )
        with self._jobs_lock:
            if self._idle_timer is not None:
                self._idle_timer.cancel()
                self._idle_timer = None
            self._jobs[job_id] = job
        self._persist_job(job)
        self.executor.submit(
            self._run_retry,
            job,
            parent,
            region_id,
            mask_bytes,
            cleaner,
            action,
        )
        return job_id

    def get(self, job_id: str) -> JobState | None:
        if not isinstance(job_id, str) or re.fullmatch(r"[0-9a-f]{32}", job_id) is None:
            return None
        with self._jobs_lock:
            job = self._jobs.get(job_id)
            if job is not None:
                return job
            return self._restore_job_from_disk(job_id)

    def get_snapshot(self, job_id: str) -> dict[str, object] | None:
        if not isinstance(job_id, str) or re.fullmatch(r"[0-9a-f]{32}", job_id) is None:
            return None
        with self._jobs_lock:
            job = self._jobs.get(job_id)
            if job is None:
                job = self._restore_job_from_disk(job_id)
            if job is None:
                return None
            queue_position = None
            if job.status is JobStatus.QUEUED:
                pos = 1
                for other_id, other_job in self._jobs.items():
                    if other_id == job_id:
                        break
                    if other_job.status in (JobStatus.QUEUED, JobStatus.RUNNING):
                        pos += 1
                queue_position = pos
            return job.snapshot(queue_position=queue_position)

    def _restore_job_from_disk(self, job_id: str) -> JobState | None:
        return restore_job_from_disk(self, job_id)

    def restore_client_job(
        self,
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
        return restore_client_job(
            self,
            job_id=job_id,
            source_bytes=source_bytes,
            clean_bytes=clean_bytes,
            mask_bytes=mask_bytes,
            review_mask_bytes=review_mask_bytes,
            protected_mask_bytes=protected_mask_bytes,
            regions_json=regions_json,
            cleaning_mode=cleaning_mode,
        )

    def shutdown(self) -> None:
        with self._jobs_lock:
            if self._idle_timer is not None:
                self._idle_timer.cancel()
                self._idle_timer = None
        self.executor.shutdown(wait=True, cancel_futures=False)
        self.unload_models(force=True)
        self._sqlite.close()
        if self._on_shutdown is not None:
            self._on_shutdown()

    # -- Retention / cleanup -------------------------------------------------

    def _active_job_ids(self) -> set[str]:
        with self._jobs_lock:
            return {
                job_id
                for job_id, job in self._jobs.items()
                if job.status in (JobStatus.QUEUED, JobStatus.RUNNING)
            }

    def sweep_completed(
        self,
        *,
        retention_hours: float | None = None,
        days: float | None = None,
        sweep_projects: bool = False,
        sweep_temp: bool = False,
    ) -> int:
        return sweep_completed(
            self,
            retention_hours=retention_hours,
            days=days,
            sweep_projects=sweep_projects,
            sweep_temp=sweep_temp,
        )

    def _drop_jobs_with_missing_assets(self) -> None:
        drop_jobs_with_missing_assets(self)

    def _maybe_sweep(self) -> None:
        now = time.time()
        if now - self._last_sweep_at < 3600.0:
            return
        self._last_sweep_at = now
        try:
            removed = self.sweep_completed()
            if removed:
                LOGGER.info("retention sweep removed %d old job(s)", removed)
        except Exception:
            LOGGER.exception("retention sweep failed")

    def delete_job(self, job_id: str) -> bool:
        return delete_job(self, job_id)

    def delete_project(self, project_id: str) -> int:
        return delete_project(self, project_id)

    def is_model_loaded(self) -> bool:
        with self._jobs_lock:
            return self._pipeline_instance is not None

    def unload_models(self, force: bool = False, *, trim_working_set: bool = True) -> bool:
        """Unload heavy pipeline models if no jobs are actively running (or if force=True)."""
        with self._jobs_lock:
            if self._idle_timer is not None:
                self._idle_timer.cancel()
                self._idle_timer = None
            if (self._active_job_ids() or self._active_workers > 0) and not force:
                LOGGER.info("Cannot unload models: active jobs are running")
                return False
            self._last_completed_output = None
            if self._pipeline_instance is None:
                if trim_working_set:
                    self.trim_memory()
                else:
                    _trim_process_memory(aggressive=False)
                return True
            LOGGER.info("Unloading heavy models from memory...")
            pipeline = self._pipeline_instance
            self._pipeline_instance = None

            unload_fn = getattr(pipeline, "unload", None) or getattr(pipeline, "close", None)
            if callable(unload_fn):
                try:
                    unload_fn()
                except Exception:
                    LOGGER.exception("Error during pipeline.unload()")

            cleaners = getattr(pipeline, "cleaners", {})
            if isinstance(cleaners, dict):
                for cleaner in cleaners.values():
                    c_unload = getattr(cleaner, "unload", None)
                    if callable(c_unload):
                        try:
                            c_unload()
                        except Exception:
                            pass
            detector = getattr(pipeline, "detector", None)
            if detector is not None:
                d_unload = getattr(detector, "unload", None)
                if callable(d_unload):
                    try:
                        d_unload()
                    except Exception:
                        pass

            del pipeline
            if trim_working_set:
                self.trim_memory()
            else:
                _trim_process_memory(aggressive=True)
            return True

    def _schedule_idle_unload_if_idle(self) -> None:
        with self._jobs_lock:
            if self._idle_timer is not None:
                self._idle_timer.cancel()
                self._idle_timer = None
            if self.model_idle_timeout_seconds <= 0:
                return
            if self._pipeline_instance is None:
                return
            if not self._active_job_ids():
                self._idle_timer = threading.Timer(
                    self.model_idle_timeout_seconds,
                    self._on_idle_timeout,
                )
                self._idle_timer.daemon = True
                self._idle_timer.start()

    def _on_idle_timeout(self) -> None:
        with self._jobs_lock:
            self._idle_timer = None
            if self._active_job_ids():
                return
            LOGGER.info(
                "Idle timeout reached (%s s); releasing heavy models",
                self.model_idle_timeout_seconds,
            )
            self.unload_models(trim_working_set=False)

    def trim_memory(self) -> None:
        """Purge unreferenced objects and trim the OS working set."""
        _trim_process_memory()

    def _pipeline(self) -> Pipeline:
        with self._jobs_lock:
            if self._pipeline_instance is None:
                self._pipeline_instance = self.pipeline_factory()
            return self._pipeline_instance

    def _worker_started(self) -> None:
        with self._jobs_lock:
            self._active_workers += 1

    def _worker_finished(self) -> None:
        with self._jobs_lock:
            self._active_workers = max(0, self._active_workers - 1)

    def _start_watchdog(self, job: JobState) -> threading.Timer | None:
        if self.job_timeout_seconds <= 0:
            return None
        timer = threading.Timer(
            self.job_timeout_seconds,
            self._fail_on_timeout,
            args=(job,),
        )
        timer.daemon = True
        timer.start()
        return timer

    def _fail_on_timeout(self, job: JobState) -> None:
        # The worker thread cannot be interrupted, but the job stops claiming
        # to be running and its result is discarded when it does finish.
        with job.lock:
            if job.status is not JobStatus.RUNNING:
                return
            job.output = None
            job.source_bytes = b""
            job.status = JobStatus.FAILED
            job.error = (
                "Image cleaning timed out after "
                f"{self.job_timeout_seconds / 60:.0f} min."
            )
            job.elapsed_ms = job._current_elapsed_ms()
            job.started_at = None
        # A timed-out job is discarded entirely (no assets, no result) — a
        # persisted row would resurrect it after a restart.
        self._forget_job(job.id)
        LOGGER.error("cleaning job %s timed out", job.id)

    def _run(self, job: JobState) -> None:
        run_job_execution(self, job)

    def _find_root_job(self, job: JobState) -> JobState | None:
        seen = {job.id}
        current = job
        while current.parent_id:
            parent = self.get(current.parent_id)
            if parent is None or parent.id in seen:
                return None
            seen.add(parent.id)
            current = parent
        return current

    def _run_retry(
        self,
        job: JobState,
        parent: JobState,
        region_id: str,
        mask_bytes: bytes,
        cleaner: str,
        action: ManualRegionAction,
    ) -> None:
        run_retry_execution(self, job, parent, region_id, mask_bytes, cleaner, action)

    def _complete(
        self,
        job: JobState,
        output: PipelineOutput,
        image_shape: tuple[int, int],
        *,
        parent_asset_dir: Path | None = None,
        parent_output: PipelineOutput | None = None,
    ) -> None:
        complete_job(
            self,
            job,
            output,
            image_shape,
            parent_asset_dir=parent_asset_dir,
            parent_output=parent_output,
        )
        with job.lock:
            succeeded = job.status is JobStatus.SUCCEEDED
        if succeeded:
            self._persist_job(job)
        else:
            # complete_job discarded the late result (watchdog timeout) —
            # remove the row so the job leaves no trace after a restart.
            self._forget_job(job.id)

    @staticmethod
    def _fail(job: JobState, exc: Exception | str | None = None) -> None:
        with job.lock:
            job.output = None  # Evict full numpy array to free RAM
            job.source_bytes = b""  # Evict raw input bytes to free RAM
            job.status = JobStatus.FAILED
            if exc:
                raw_msg = str(exc).strip()
                import re
                cleaned = re.sub(r'[A-Za-z]:\\[^\s"\'<>|]+', '[path]', raw_msg)
                cleaned = re.sub(r'/[^\s"\'<>|]+/[^\s"\'<>|]*', '[path]', cleaned)
                job.error = f"Image cleaning failed: {cleaned}" if cleaned else "Image cleaning failed."
            else:
                job.error = "Image cleaning failed. Check the input and local models."
            job.elapsed_ms = job._current_elapsed_ms()
            job.started_at = None

    @staticmethod
    def _update_progress(
        job: JobState,
        stage: JobStage,
        completed: int,
        total: int,
    ) -> None:
        with job.lock:
            job.stage = stage
            job.completed_regions = completed
            job.total_regions = total

    def _write_assets(
        self,
        job_id: str,
        output: PipelineOutput,
        project_id: str | None = None,
        *,
        parent_asset_dir: Path | None = None,
        parent_output: PipelineOutput | None = None,
    ) -> Path:
        return write_job_assets(
            self,
            job_id,
            output,
            project_id=project_id,
            parent_asset_dir=parent_asset_dir,
            parent_output=parent_output,
        )
