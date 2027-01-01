from __future__ import annotations

import json
import logging
from time import perf_counter
from typing import TYPE_CHECKING

import numpy as np

from app.job_store_io import JobState, _decode_mask, _decode_rgb, _trim_process_memory
from app.ort_utils import is_gpu_device_error, mark_gpu_device_suspended
from app.pipeline import PipelineOutput
from app.schemas import (
    CleaningMode,
    JobStage,
    JobStatus,
    ManualRegionAction,
)

if TYPE_CHECKING:
    from app.jobs import JobStore

LOGGER = logging.getLogger(__name__)


def run_job_execution(store: JobStore, job: JobState) -> None:
    with job.lock:
        job.status = JobStatus.RUNNING
        job.stage = JobStage.DETECTING
        job.started_at = perf_counter()
    store._persist_job(job)
    store._worker_started()
    worker_active = True
    watchdog = store._start_watchdog(job)
    try:
        image_rgb = _decode_rgb(job.source_bytes)
        # Legacy injected pipelines may still implement the safe-only
        # signature. All-text always requires explicit mode support.
        mode_options = {"cleaning_mode": job.cleaning_mode} if job.cleaning_mode is CleaningMode.ALL_TEXT else {}
        def progress_cb(stage, completed, total):
            return store._update_progress(job, stage, completed, total)
        try:
            output = store._pipeline().run(
                image_rgb,
                progress_cb,
                **mode_options,
            )
        except Exception as run_exc:
            if not is_gpu_device_error(run_exc):
                raise
            mark_gpu_device_suspended(run_exc)
            LOGGER.warning(
                "GPU device error in job %s (%s); rebuilding pipeline on CPU and retrying once.",
                job.id,
                run_exc,
            )
            with store._jobs_lock:
                store._pipeline_instance = None
            output = store._pipeline().run(
                image_rgb,
                progress_cb,
                **mode_options,
            )
        store._worker_finished()
        worker_active = False
        store._update_progress(
            job,
            JobStage.ENCODING,
            len(output.regions),
            len(output.regions),
        )
        store._complete(job, output, (int(image_rgb.shape[0]), int(image_rgb.shape[1])))
    except Exception as exc:
        LOGGER.error(
            json.dumps(
                {
                    "event": "job_failed",
                    "job_id": job.id,
                    "job_kind": "clean",
                    "error_type": type(exc).__name__,
                },
                separators=(",", ":"),
            ),
            exc_info=True,
        )
        store._fail(job, exc)
        store._persist_job(job)
    finally:
        if watchdog is not None:
            watchdog.cancel()
        _trim_process_memory(aggressive=False)
        if worker_active:
            store._worker_finished()
        store._schedule_idle_unload_if_idle()



def run_retry_execution(
    store: JobStore,
    job: JobState,
    parent: JobState,
    region_id: str,
    mask_bytes: bytes,
    cleaner: str,
    action: ManualRegionAction,
) -> None:
    with job.lock:
        job.status = JobStatus.RUNNING
        job.stage = JobStage.CLEANING
        job.started_at = perf_counter()
    store._persist_job(job)
    store._worker_started()
    worker_active = True
    watchdog = store._start_watchdog(job)
    try:
        mask = _decode_mask(mask_bytes)
        root_text_mask = None
        if action is ManualRegionAction.FORCE_CLEAN:
            # A force-clean over a restored (de-authorized) region re-erases
            # the restored text: the root job's text mask joins the user's
            # strokes within a brush-sized neighborhood so glyph fragments
            # between thin strokes disappear with the strokes.
            root_job = store._find_root_job(parent)
            if root_job is not None and root_job.asset_dir is not None:
                root_mask_file = root_job.asset_dir / "mask.png"
                if root_mask_file.is_file():
                    try:
                        root_text_mask = _decode_mask(root_mask_file.read_bytes())
                    except Exception:
                        root_text_mask = None
        pipeline = store._pipeline()
        retry = getattr(pipeline, "retry_region", None)
        if retry is None:
            raise RuntimeError("pipeline does not support region retry")
        with parent.lock:
            if parent.asset_dir is None or not parent.asset_dir.exists():
                raise RuntimeError("parent assets are unavailable")
            parent_asset_dir = parent.asset_dir
            if (
                action is ManualRegionAction.CONFIRM_TEXT
                and type(pipeline).__name__ == "CleaningPipeline"
                and parent.result is not None
                and parent.result.width > 0
                and parent.result.height > 0
            ):
                expected_shape = (parent.result.height, parent.result.width)
                if mask.shape != expected_shape:
                    raise ValueError("retry mask dimensions do not match the image")
                placeholder_rgb = np.empty((1, 1, 3), dtype=np.uint8)
                placeholder_mask = np.empty(expected_shape, dtype=np.uint8)
                parent_output = PipelineOutput(
                    source_image=placeholder_rgb,
                    clean_image=placeholder_rgb,
                    mask=placeholder_mask,
                    review_mask=placeholder_mask,
                    protected_mask=placeholder_mask,
                    regions=parent.result.regions,
                    timings_ms=parent.result.timings_ms,
                    cleaning_mode=parent.cleaning_mode,
                )
            else:
                cached_pair = store._last_completed_output
                if (
                    cached_pair is not None
                    and cached_pair[0] == parent.id
                    and (parent.asset_dir / "result.json").is_file()
                ):
                    cached_out = cached_pair[1]
                    parent_output = PipelineOutput(
                        source_image=cached_out.source_image,
                        clean_image=cached_out.clean_image,
                        mask=cached_out.mask,
                        review_mask=cached_out.review_mask,
                        protected_mask=cached_out.protected_mask,
                        regions=parent.result.regions if parent.result else cached_out.regions,
                        timings_ms=parent.result.timings_ms if parent.result else cached_out.timings_ms,
                        cleaning_mode=parent.cleaning_mode,
                    )
                else:
                    parent_output = PipelineOutput(
                        source_image=_decode_rgb((parent.asset_dir / "source.png").read_bytes()),
                        clean_image=_decode_rgb((parent.asset_dir / "clean.png").read_bytes()),
                        mask=_decode_mask((parent.asset_dir / "mask.png").read_bytes()),
                        review_mask=_decode_mask((parent.asset_dir / "review-mask.png").read_bytes()),
                        protected_mask=_decode_mask((parent.asset_dir / "protected-mask.png").read_bytes()),
                        regions=parent.result.regions if parent.result else [],
                        timings_ms=parent.result.timings_ms if parent.result else {},
                        cleaning_mode=parent.cleaning_mode,
                    )
        if mask.shape != parent_output.mask.shape:
            raise ValueError("retry mask dimensions do not match the image")
        try:
            output = retry(parent_output, region_id, mask, cleaner, action, root_text_mask)
        except Exception as retry_exc:
            if not is_gpu_device_error(retry_exc):
                raise
            mark_gpu_device_suspended(retry_exc)
            LOGGER.warning(
                "GPU device error in retry job %s (%s); rebuilding pipeline on CPU and retrying once.",
                job.id,
                retry_exc,
            )
            with store._jobs_lock:
                store._pipeline_instance = None
            cpu_pipeline = store._pipeline()
            cpu_retry = getattr(cpu_pipeline, "retry_region", None)
            if cpu_retry is None:
                raise
            output = cpu_retry(parent_output, region_id, mask, cleaner, action, root_text_mask)
        store._worker_finished()
        worker_active = False
        store._complete(
            job,
            output,
            (int(mask.shape[0]), int(mask.shape[1])),
            parent_asset_dir=parent_asset_dir,
            parent_output=parent_output,
        )
    except Exception as exc:
        LOGGER.error(
            json.dumps(
                {
                    "event": "job_failed",
                    "job_id": job.id,
                    "job_kind": "retry",
                    "error_type": type(exc).__name__,
                },
                separators=(",", ":"),
            ),
            exc_info=True,
        )
        store._fail(job, exc)
        store._persist_job(job)
    finally:
        if watchdog is not None:
            watchdog.cancel()
        if worker_active:
            store._worker_finished()
        store._schedule_idle_unload_if_idle()

