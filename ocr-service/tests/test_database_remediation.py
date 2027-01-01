"""Regression tests for Database Audit findings DB-F01, DB-F02, DB-F03, DB-F06, DB-F07."""

from __future__ import annotations

import sqlite3
from pathlib import Path

import numpy as np
import pytest

from app.job_store_io import JobState
from app.job_store_sqlite import SCHEMA_VERSION, JobSqliteStore
from app.jobs import JobStore
from app.pipeline import PipelineOutput
from app.schemas import CleaningMode, JobStage, JobStatus

_LEGACY_V1_DDL = """
CREATE TABLE jobs (
    id TEXT PRIMARY KEY,
    filename TEXT NOT NULL,
    parent_id TEXT,
    project_id TEXT,
    cleaning_mode TEXT NOT NULL,
    status TEXT NOT NULL,
    stage TEXT NOT NULL,
    completed_regions INTEGER NOT NULL DEFAULT 0,
    total_regions INTEGER NOT NULL DEFAULT 0,
    elapsed_ms INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    asset_dir TEXT,
    result_json TEXT,
    created_at REAL NOT NULL,
    updated_at REAL NOT NULL
);
CREATE INDEX idx_jobs_status ON jobs(status);
CREATE INDEX idx_jobs_created_at ON jobs(created_at);
PRAGMA user_version = 1;
"""


class _MinimalPipeline:
    def run(
        self,
        image_rgb: np.ndarray,
        progress_callback=None,
        cleaning_mode: CleaningMode = CleaningMode.SAFE,
    ) -> PipelineOutput:
        h, w = image_rgb.shape[:2]
        return PipelineOutput(
            source_image=image_rgb.copy(),
            clean_image=image_rgb.copy(),
            mask=np.zeros((h, w), np.uint8),
            review_mask=np.zeros((h, w), np.uint8),
            protected_mask=np.zeros((h, w), np.uint8),
            regions=[],
            timings_ms={"total": 1},
            cleaning_mode=cleaning_mode,
        )


def test_db_f01_f06_fresh_and_upgraded_v1_to_v2_schemas_match_and_enforce_checks(
    tmp_path: Path,
) -> None:
    fresh = JobSqliteStore(tmp_path / "fresh" / "jobs.db")
    try:
        fc = fresh._get_conn()
        fresh_ddl = fc.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='jobs'"
        ).fetchone()[0]
        fresh_idxs = sorted(
            (r[0], r[1])
            for r in fc.execute(
                "SELECT name, sql FROM sqlite_master WHERE type='index' AND tbl_name='jobs'"
            ).fetchall()
        )
        assert fc.execute("PRAGMA user_version;").fetchone()[0] == SCHEMA_VERSION
    finally:
        fresh.close()

    upg_path = tmp_path / "upgraded" / "jobs.db"
    upg_path.parent.mkdir(parents=True, exist_ok=True)
    seed = sqlite3.connect(str(upg_path))
    seed.executescript(_LEGACY_V1_DDL)
    # Seed 1 valid Thai row + 1 row with dangling parent_id + 1 row with bogus legacy status/stage
    seed.execute(
        "INSERT INTO jobs VALUES ('" + "a" * 32 + "','มังงะ_หน้า1.png',NULL,'proj-th','safe',"
        "'succeeded','complete',1,1,10,NULL,NULL,NULL,100.0,100.0)"
    )
    seed.execute(
        "INSERT INTO jobs VALUES ('" + "b" * 32 + "','child.png','" + "f" * 32 + "','proj-th','invalid-mode',"
        "'bogus_status','bogus_stage',0,0,0,NULL,NULL,NULL,200.0,200.0)"
    )
    seed.commit()
    seed.close()

    upgraded = JobSqliteStore(upg_path)
    try:
        uc = upgraded._get_conn()
        upg_ddl = uc.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='jobs'"
        ).fetchone()[0]
        upg_idxs = sorted(
            (r[0], r[1])
            for r in uc.execute(
                "SELECT name, sql FROM sqlite_master WHERE type='index' AND tbl_name='jobs'"
            ).fetchall()
        )
        assert uc.execute("PRAGMA user_version;").fetchone()[0] == SCHEMA_VERSION
        # SQLite quotes table identifiers after ALTER TABLE RENAME TO jobs
        assert upg_ddl.replace('CREATE TABLE "jobs"', "CREATE TABLE jobs", 1) == fresh_ddl
        assert upg_idxs == fresh_idxs

        rows = {r["id"]: r for r in upgraded.load_all()}
        assert rows["a" * 32]["filename"] == "มังงะ_หน้า1.png"
        assert rows["b" * 32]["parent_id"] is None
        assert rows["b" * 32]["cleaning_mode"] == "safe"
        assert rows["b" * 32]["status"] == "failed"
        assert rows["b" * 32]["stage"] == "queued"

        # Upgraded DB must enforce CHECK constraints identically to fresh DB
        for col_sql in (
            "('00000000000000000000000000000001','x.png',NULL,NULL,'safe','bogus','queued',0,0,0,NULL,NULL,NULL,1,1,NULL)",
            "('00000000000000000000000000000002','x.png',NULL,NULL,'safe','queued','badstage',0,0,0,NULL,NULL,NULL,1,1,NULL)",
            "('00000000000000000000000000000003','x.png',NULL,NULL,'badmode','queued','queued',0,0,0,NULL,NULL,NULL,1,1,NULL)",
        ):
            with pytest.raises(sqlite3.IntegrityError):
                uc.execute(f"INSERT INTO jobs VALUES {col_sql}")
    finally:
        upgraded.close()


def test_db_f03_deleting_parent_sets_child_parent_id_null(tmp_path: Path) -> None:
    store = JobStore(
        pipeline_factory=_MinimalPipeline,
        cache_dir=tmp_path,
        model_idle_timeout_seconds=0.0,
    )
    try:
        parent_id = "1" * 32
        child_id = "2" * 32
        p_dir = tmp_path / "jobs" / parent_id
        c_dir = tmp_path / "jobs" / child_id
        p_dir.mkdir(parents=True, exist_ok=True)
        c_dir.mkdir(parents=True, exist_ok=True)

        parent = JobState(
            id=parent_id,
            filename="parent.png",
            source_bytes=b"",
            status=JobStatus.SUCCEEDED,
            stage=JobStage.COMPLETE,
            asset_dir=p_dir,
        )
        child = JobState(
            id=child_id,
            filename="child.png",
            source_bytes=b"",
            parent_id=parent_id,
            status=JobStatus.SUCCEEDED,
            stage=JobStage.COMPLETE,
            asset_dir=c_dir,
        )
        store._jobs[parent_id] = parent
        store._jobs[child_id] = child
        store._sqlite.upsert(parent)
        store._sqlite.upsert(child)

        assert store.delete_job(parent_id) is True
        assert store._jobs[child_id].parent_id is None
        rows = {r["id"]: r for r in store._sqlite.load_all()}
        assert parent_id not in rows
        assert rows[child_id]["parent_id"] is None
    finally:
        store.shutdown()


def test_db_f02_f07_partial_active_status_index_survives_analyze_and_no_drop_on_reopen(
    tmp_path: Path,
) -> None:
    db_path = tmp_path / "jobs.db"
    db = JobSqliteStore(db_path)
    try:
        conn = db._get_conn()
        conn.executemany(
            "INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            [
                (
                    f"{i:032x}",
                    f"p{i}.png",
                    None,
                    None,
                    "safe",
                    "queued" if i < 2 else "succeeded",
                    "queued" if i < 2 else "complete",
                    0,
                    0,
                    0,
                    None,
                    None,
                    None,
                    1000.0 + i,
                    1000.0 + i,
                    None,
                )
                for i in range(600)
            ],
        )
        conn.commit()
        conn.execute("ANALYZE;")
        conn.commit()

        active_plan = [
            str(r[3])
            for r in conn.execute(
                "EXPLAIN QUERY PLAN SELECT id FROM jobs WHERE status IN ('queued','running')"
            ).fetchall()
        ]
        assert any("idx_jobs_active_status" in step for step in active_plan), f"Plan: {active_plan}"

        load_plan = [
            str(r[3])
            for r in conn.execute(
                "EXPLAIN QUERY PLAN SELECT * FROM jobs ORDER BY created_at ASC, id ASC"
            ).fetchall()
        ]
        assert all("TEMP B-TREE" not in step.upper() for step in load_plan), f"Plan: {load_plan}"
    finally:
        db.close()

    # Re-opening at v2 must preserve sqlite_stat1 (proving indexes were NOT dropped/rebuilt)
    db2 = JobSqliteStore(db_path)
    try:
        conn2 = db2._get_conn()
        stat_rows = conn2.execute(
            "SELECT idx FROM sqlite_stat1 WHERE tbl='jobs' AND idx='idx_jobs_created_at'"
        ).fetchall()
        assert len(stat_rows) >= 1
    finally:
        db2.close()
