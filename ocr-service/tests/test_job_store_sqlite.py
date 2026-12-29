from __future__ import annotations

import io
import shutil
import time
from pathlib import Path

import numpy as np
from PIL import Image

from app.job_store_io import JobState
from app.job_store_sqlite import JobSqliteStore
from app.jobs import JobStore
from app.pipeline import PipelineOutput
from app.schemas import CleaningMode, JobStage, JobStatus


def _png_bytes(width: int = 32, height: int = 32) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(np.full((height, width, 3), 240, dtype=np.uint8)).save(buf, format="PNG")
    return buf.getvalue()


class _FastPipeline:
    def run(
        self,
        image_rgb: np.ndarray,
        progress_callback=None,
        cleaning_mode: CleaningMode = CleaningMode.SAFE,
    ) -> PipelineOutput:
        h, w = image_rgb.shape[:2]
        if progress_callback is not None:
            progress_callback(JobStage.CLEANING, 1, 1)
        return PipelineOutput(
            source_image=image_rgb.copy(),
            clean_image=image_rgb.copy(),
            mask=np.zeros((h, w), dtype=np.uint8),
            review_mask=np.zeros((h, w), dtype=np.uint8),
            protected_mask=np.zeros((h, w), dtype=np.uint8),
            regions=[],
            timings_ms={"total": 1.0},
            cleaning_mode=cleaning_mode,
        )


class _FailingPipeline:
    def run(
        self,
        image_rgb: np.ndarray,
        progress_callback=None,
        cleaning_mode: CleaningMode = CleaningMode.SAFE,
    ) -> PipelineOutput:
        raise RuntimeError("boom-on-clean")


def _wait_terminal(store: JobStore, job_id: str, timeout: float = 5.0) -> dict[str, object]:
    deadline = time.perf_counter() + timeout
    while time.perf_counter() < deadline:
        snap = store.get_snapshot(job_id)
        if snap and snap["status"] in ("succeeded", "failed"):
            return snap
        time.sleep(0.01)
    raise AssertionError(f"job {job_id} did not reach terminal state")


def test_succeeded_job_survives_restart_from_sqlite(tmp_path: Path) -> None:
    store1 = JobStore(pipeline_factory=_FastPipeline, cache_dir=tmp_path)
    try:
        job_id = store1.submit(_png_bytes(), "p01.png", project_id="proj-a")
        snap = _wait_terminal(store1, job_id)
        assert snap["status"] == "succeeded"
    finally:
        store1.shutdown()

    assert (tmp_path / "jobs.db").is_file()

    # Simulate service restart with a fresh JobStore instance
    store2 = JobStore(pipeline_factory=_FastPipeline, cache_dir=tmp_path)
    try:
        rehydrated = store2.get_snapshot(job_id)
        assert rehydrated is not None
        assert rehydrated["status"] == "succeeded"
        rehydrated_job = store2.get(job_id)
        assert rehydrated_job is not None
        assert rehydrated_job.result is not None
        assert rehydrated_job.result.job_id == job_id
        assert rehydrated_job.asset_dir is not None
        assert (rehydrated_job.asset_dir / "clean.png").is_file()
    finally:
        store2.shutdown()


def test_interrupted_active_jobs_marked_failed_on_restart(tmp_path: Path) -> None:
    db = JobSqliteStore(tmp_path / "jobs.db")
    queued_id = "1" * 32
    running_id = "2" * 32
    db.upsert(
        JobState(
            id=queued_id,
            filename="q.png",
            source_bytes=b"",
            status=JobStatus.QUEUED,
            stage=JobStage.QUEUED,
        )
    )
    db.upsert(
        JobState(
            id=running_id,
            filename="r.png",
            source_bytes=b"",
            status=JobStatus.RUNNING,
            stage=JobStage.CLEANING,
        )
    )

    store = JobStore(pipeline_factory=_FastPipeline, cache_dir=tmp_path)
    try:
        q_snap = store.get_snapshot(queued_id)
        r_snap = store.get_snapshot(running_id)
        assert q_snap is not None and q_snap["status"] == "failed"
        assert r_snap is not None and r_snap["status"] == "failed"
        assert "restart" in str(q_snap["error"]).lower()
        assert "restart" in str(r_snap["error"]).lower()
    finally:
        store.shutdown()


def test_failed_job_persists_across_restart(tmp_path: Path) -> None:
    store1 = JobStore(pipeline_factory=_FailingPipeline, cache_dir=tmp_path)
    try:
        job_id = store1.submit(_png_bytes(), "bad.png")
        snap = _wait_terminal(store1, job_id)
        assert snap["status"] == "failed"
    finally:
        store1.shutdown()

    store2 = JobStore(pipeline_factory=_FastPipeline, cache_dir=tmp_path)
    try:
        snap2 = store2.get_snapshot(job_id)
        assert snap2 is not None
        assert snap2["status"] == "failed"
        assert "boom-on-clean" in str(snap2["error"])
    finally:
        store2.shutdown()


def test_delete_job_and_sweep_remove_sqlite_rows(tmp_path: Path) -> None:
    store1 = JobStore(pipeline_factory=_FastPipeline, cache_dir=tmp_path)
    try:
        job_a = store1.submit(_png_bytes(), "a.png")
        job_b = store1.submit(_png_bytes(), "b.png")
        _wait_terminal(store1, job_a)
        _wait_terminal(store1, job_b)
        assert store1.delete_job(job_a) is True
        store1.sweep_completed(retention_hours=0)
    finally:
        store1.shutdown()

    store2 = JobStore(pipeline_factory=_FastPipeline, cache_dir=tmp_path)
    try:
        assert store2.get_snapshot(job_a) is None
        assert store2.get_snapshot(job_b) is None
        assert store2._sqlite.count() == 0
    finally:
        store2.shutdown()


def test_startup_prunes_succeeded_rows_with_missing_assets(tmp_path: Path) -> None:
    store1 = JobStore(pipeline_factory=_FastPipeline, cache_dir=tmp_path)
    try:
        job_id = store1.submit(_png_bytes(), "gone.png")
        _wait_terminal(store1, job_id)
    finally:
        store1.shutdown()

    shutil.rmtree(tmp_path / "jobs" / job_id)

    store2 = JobStore(pipeline_factory=_FastPipeline, cache_dir=tmp_path)
    try:
        assert store2.get_snapshot(job_id) is None
        assert store2._sqlite.count() == 0
    finally:
        store2.shutdown()


def test_sqlite_wal_mode_and_created_at_index_plan(tmp_path: Path) -> None:
    db = JobSqliteStore(tmp_path / "jobs.db")
    try:
        with db._lock:
            conn = db._get_conn()
            journal_mode = conn.execute("PRAGMA journal_mode;").fetchone()[0]
            synchronous = conn.execute("PRAGMA synchronous;").fetchone()[0]
            indexes = {
                row[0]
                for row in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='jobs'"
                ).fetchall()
            }
            plan_rows = [
                str(row[3])
                for row in conn.execute(
                    "EXPLAIN QUERY PLAN SELECT * FROM jobs ORDER BY created_at ASC"
                ).fetchall()
            ]
        assert str(journal_mode).lower() == "wal"
        assert int(synchronous) == 1  # NORMAL
        assert "idx_jobs_created_at" in indexes
        assert "idx_jobs_active_status" in indexes
        assert "idx_jobs_parent_id" in indexes
        assert "idx_jobs_project_id" not in indexes
        assert all("TEMP B-TREE" not in detail.upper() for detail in plan_rows)
    finally:
        db.close()


def test_sqlite_delete_many_chunks_above_999_bind_limit(tmp_path: Path) -> None:
    db = JobSqliteStore(tmp_path / "jobs.db")
    try:
        ids = [f"{i:032x}" for i in range(1200)]
        for job_id in ids:
            db.upsert(
                JobState(
                    id=job_id,
                    filename=f"{job_id}.png",
                    source_bytes=b"",
                    status=JobStatus.SUCCEEDED,
                    stage=JobStage.COMPLETE,
                )
            )
        assert db.count() == 1200
        db.delete_many(ids)
        assert db.count() == 0
    finally:
        db.close()
