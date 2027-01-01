from __future__ import annotations

import hashlib
import json
import logging
import re
import shutil
import uuid
from pathlib import Path
from typing import TYPE_CHECKING

from app.schemas import (
    CleaningMode,
    CleaningResult,
    JobStage,
    JobStatus,
    RegionRecord,
)

if TYPE_CHECKING:
    from app.job_store_io import JobState
    from app.jobs import JobStore

LOGGER = logging.getLogger(__name__)


def hydrate_jobs_from_sqlite(store: JobStore) -> None:
    from app.job_store_io import JobState

    try:
        interrupted = store._sqlite.mark_interrupted_active_jobs(
            "Interrupted by service restart"
        )
        if interrupted > 0:
            LOGGER.warning(
                "marked %d interrupted active job(s) as failed after restart",
                interrupted,
            )
        stale_ids: list[str] = []
        for row in store._sqlite.load_all():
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

            raw_idem = row.get("idempotency_key")
            idem_key = (
                str(raw_idem).strip()[:128]
                if isinstance(raw_idem, str) and raw_idem.strip()
                else None
            )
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
                idempotency_key=idem_key,
            )
            store._jobs[job_id] = job
            if idem_key is not None and status is not JobStatus.FAILED:
                store._idempotency_keys[idem_key] = job_id
        if stale_ids:
            store._sqlite.delete_many(stale_ids)
    except Exception:
        LOGGER.warning("failed to hydrate jobs from sqlite", exc_info=True)


def restore_client_job(
    store: JobStore,
    *,
    job_id: str | None,
    source_bytes: bytes,
    clean_bytes: bytes,
    mask_bytes: bytes,
    review_mask_bytes: bytes,
    protected_mask_bytes: bytes,
    regions_json: str,
    cleaning_mode: CleaningMode = CleaningMode.SAFE,
    project_id: str | None = None,
) -> JobState:
    from app.job_store_io import JobState, _decode_mask, _decode_rgb

    resolved_id = (
        job_id
        if isinstance(job_id, str) and re.fullmatch(r"[0-9a-f]{32}", job_id)
        else uuid.uuid4().hex
    )

    try:
        raw_regions = json.loads(regions_json)
        if not isinstance(raw_regions, list):
            raise ValueError("regions must be a JSON array")
        regions = [RegionRecord.model_validate(item) for item in raw_regions]
    except Exception as exc:
        raise ValueError("Invalid regions JSON payload.") from exc

    source_rgb = _decode_rgb(source_bytes)
    height, width = source_rgb.shape[:2]
    clean_rgb = _decode_rgb(clean_bytes)
    if clean_rgb.shape[:2] != (height, width):
        raise ValueError("Restored clean image dimensions do not match source image.")
    for label, raw_mask in (
        ("mask", mask_bytes),
        ("review_mask", review_mask_bytes),
        ("protected_mask", protected_mask_bytes),
    ):
        decoded_mask = _decode_mask(raw_mask)
        if decoded_mask.shape[:2] != (height, width):
            raise ValueError(f"Restored {label} dimensions do not match source image.")

    restore_lock = store._get_restore_lock(resolved_id)
    with restore_lock:
        with store._jobs_lock:
            existing = store._jobs.get(resolved_id)
        if existing is not None:
            with existing.lock:
                if existing.status in (JobStatus.QUEUED, JobStatus.RUNNING):
                    raise RuntimeError("Job is still active.")

        target = store.cache_dir / resolved_id
        resolved_project_id = project_id
        if resolved_project_id is None:
            if existing is not None and existing.project_id:
                resolved_project_id = existing.project_id
            elif (target / "project_id.txt").is_file():
                try:
                    resolved_project_id = (
                        (target / "project_id.txt").read_text(encoding="utf-8").strip() or None
                    )
                except OSError:
                    resolved_project_id = None

        target.parent.mkdir(parents=True, exist_ok=True)
        temporary = target.parent / f".{resolved_id}.{uuid.uuid4().hex}.tmp"
        temporary.mkdir()
        try:
            if resolved_project_id:
                (temporary / "project_id.txt").write_text(resolved_project_id, encoding="utf-8")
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
            project_id=resolved_project_id,
            cleaning_mode=CleaningMode(cleaning_mode),
        )
        with store._jobs_lock:
            store._jobs[resolved_id] = job
        store._persist_job(job)
        return job
