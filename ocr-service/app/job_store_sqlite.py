"""SQLite metadata persistence layer for `JobStore`.

Stores lightweight job lifecycle records (`jobs.db` beside `cache_dir/jobs/`)
using Python's stdlib `sqlite3` while keeping binary PNG assets on disk.
Uses a persistent WAL-mode connection guarded by a reentrant lock for fast
writes and clean shutdown/checkpointing on Windows and Modal Volumes.
"""

from __future__ import annotations

import contextlib
import json
import sqlite3
import threading
import time
from collections.abc import Iterable
from pathlib import Path
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from app.job_store_io import JobState

_DELETE_CHUNK_SIZE = 500
SCHEMA_VERSION = 3

_JOBS_TABLE_COLUMNS_SQL = """(
    id TEXT PRIMARY KEY,
    filename TEXT NOT NULL,
    parent_id TEXT REFERENCES jobs(id) ON DELETE SET NULL,
    project_id TEXT,
    cleaning_mode TEXT NOT NULL CHECK (cleaning_mode IN ('safe', 'all-text')),
    status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
    stage TEXT NOT NULL CHECK (
        stage IN ('queued', 'detecting', 'refining', 'cleaning', 'verifying', 'encoding', 'complete')
    ),
    completed_regions INTEGER NOT NULL DEFAULT 0,
    total_regions INTEGER NOT NULL DEFAULT 0,
    elapsed_ms INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    asset_dir TEXT,
    result_json TEXT,
    created_at REAL NOT NULL, -- Unix UTC seconds
    updated_at REAL NOT NULL, -- Unix UTC seconds
    idempotency_key TEXT
)"""

_FRESH_SCHEMA_SQL = f"""
CREATE TABLE IF NOT EXISTS jobs {_JOBS_TABLE_COLUMNS_SQL};
CREATE INDEX IF NOT EXISTS idx_jobs_active_status
    ON jobs(status) WHERE status IN ('queued', 'running');
CREATE INDEX IF NOT EXISTS idx_jobs_created_at
    ON jobs(created_at, id);
CREATE INDEX IF NOT EXISTS idx_jobs_parent_id
    ON jobs(parent_id) WHERE parent_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_idempotency_key
    ON jobs(idempotency_key) WHERE idempotency_key IS NOT NULL AND status != 'failed';
"""

_ENSURE_INDEXES_SQL = """
CREATE INDEX IF NOT EXISTS idx_jobs_active_status
    ON jobs(status) WHERE status IN ('queued', 'running');
CREATE INDEX IF NOT EXISTS idx_jobs_created_at
    ON jobs(created_at, id);
CREATE INDEX IF NOT EXISTS idx_jobs_parent_id
    ON jobs(parent_id) WHERE parent_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_idempotency_key
    ON jobs(idempotency_key) WHERE idempotency_key IS NOT NULL AND status != 'failed';
"""

_MIGRATE_V1_TO_V3_SQL = f"""
CREATE TABLE jobs_v3 {_JOBS_TABLE_COLUMNS_SQL};
INSERT INTO jobs_v3 (
    id, filename, parent_id, project_id, cleaning_mode,
    status, stage, completed_regions, total_regions, elapsed_ms,
    error, asset_dir, result_json, created_at, updated_at, idempotency_key
)
SELECT
    id,
    filename,
    CASE
        WHEN parent_id IS NOT NULL
             AND parent_id != id
             AND parent_id IN (SELECT id FROM jobs)
        THEN parent_id
        ELSE NULL
    END,
    project_id,
    CASE WHEN cleaning_mode IN ('safe', 'all-text') THEN cleaning_mode ELSE 'safe' END,
    CASE WHEN status IN ('queued', 'running', 'succeeded', 'failed') THEN status ELSE 'failed' END,
    CASE
        WHEN stage IN ('queued', 'detecting', 'refining', 'cleaning', 'verifying', 'encoding', 'complete')
        THEN stage
        ELSE 'queued'
    END,
    completed_regions,
    total_regions,
    elapsed_ms,
    error,
    asset_dir,
    result_json,
    created_at,
    updated_at,
    NULL
FROM jobs;
DROP TABLE jobs;
ALTER TABLE jobs_v3 RENAME TO jobs;
CREATE INDEX IF NOT EXISTS idx_jobs_active_status
    ON jobs(status) WHERE status IN ('queued', 'running');
CREATE INDEX IF NOT EXISTS idx_jobs_created_at
    ON jobs(created_at, id);
CREATE INDEX IF NOT EXISTS idx_jobs_parent_id
    ON jobs(parent_id) WHERE parent_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_idempotency_key
    ON jobs(idempotency_key) WHERE idempotency_key IS NOT NULL AND status != 'failed';
"""


class JobSqliteStore:
    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path
        self._lock = threading.RLock()
        self._conn: sqlite3.Connection | None = None
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        try:
            self._init_schema()
        except sqlite3.Error:
            # A corrupt jobs.db must never brick service startup: move it
            # aside and start fresh (disk asset restore still covers
            # completed jobs).
            self.close()
            stamp = int(time.time())
            for suffix in ("", "-wal", "-shm"):
                src = self.db_path.with_name(f"{self.db_path.name}{suffix}")
                dst = self.db_path.with_name(f"{self.db_path.name}{suffix}.corrupt-{stamp}")
                with contextlib.suppress(OSError):
                    if src.exists():
                        src.rename(dst)
            self._init_schema()

    def _get_conn(self) -> sqlite3.Connection:
        if self._conn is None:
            conn = sqlite3.connect(
                str(self.db_path),
                timeout=5.0,
                check_same_thread=False,
            )
            try:
                conn.row_factory = sqlite3.Row
                conn.execute("PRAGMA journal_mode=WAL;")
                conn.execute("PRAGMA synchronous=NORMAL;")
                conn.execute("PRAGMA busy_timeout=5000;")
                conn.execute("PRAGMA foreign_keys=ON;")
            except Exception:
                with contextlib.suppress(sqlite3.Error):
                    conn.close()
                raise
            self._conn = conn
        return self._conn

    def _init_schema(self) -> None:
        with self._lock:
            conn = self._get_conn()
            current_version = int(conn.execute("PRAGMA user_version;").fetchone()[0])
            table_exists = (
                conn.execute(
                    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='jobs'"
                ).fetchone()
                is not None
            )
            if not table_exists:
                conn.executescript(_FRESH_SCHEMA_SQL)
                conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION};")
                conn.commit()
            elif current_version < 2:
                # 12-step SQLite table rebuild: disable foreign keys outside tx,
                # rebuild atomically, then re-enable foreign keys.
                conn.commit()
                conn.execute("PRAGMA foreign_keys=OFF;")
                try:
                    conn.execute("BEGIN IMMEDIATE;")
                    for stmt in _MIGRATE_V1_TO_V3_SQL.strip().split(";"):
                        s = stmt.strip()
                        if s:
                            conn.execute(s)
                    conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION};")
                    conn.commit()
                except Exception:
                    with contextlib.suppress(sqlite3.Error):
                        conn.rollback()
                    raise
                finally:
                    conn.execute("PRAGMA foreign_keys=ON;")
            elif current_version < SCHEMA_VERSION:
                # Additive v2 -> v3 migration: persist durable Idempotency-Key (INT-F01).
                existing_cols = {
                    str(r[1]) for r in conn.execute("PRAGMA table_info(jobs);").fetchall()
                }
                conn.commit()
                try:
                    conn.execute("BEGIN IMMEDIATE;")
                    if "idempotency_key" not in existing_cols:
                        conn.execute("ALTER TABLE jobs ADD COLUMN idempotency_key TEXT;")
                    for stmt in _ENSURE_INDEXES_SQL.strip().split(";"):
                        s = stmt.strip()
                        if s:
                            conn.execute(s)
                    conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION};")
                    conn.commit()
                except Exception:
                    with contextlib.suppress(sqlite3.Error):
                        conn.rollback()
                    raise
            else:
                conn.executescript(_ENSURE_INDEXES_SQL)
                conn.commit()

    def checkpoint(self) -> None:
        """Flush WAL frames into the main DB file (important before Modal volume commit)."""
        with self._lock:
            if self._conn is not None:
                with contextlib.suppress(sqlite3.Error):
                    self._conn.execute("PRAGMA wal_checkpoint(PASSIVE);")

    def close(self) -> None:
        """Checkpoint and close the persistent SQLite connection cleanly."""
        with self._lock:
            if self._conn is not None:
                with contextlib.suppress(sqlite3.Error):
                    self._conn.execute("PRAGMA wal_checkpoint(TRUNCATE);")
                with contextlib.suppress(sqlite3.Error):
                    self._conn.close()
                self._conn = None

    def __del__(self) -> None:
        with contextlib.suppress(Exception):
            self.close()

    def upsert(self, job: JobState) -> None:
        with job.lock:
            now = time.time()
            result_json = (
                json.dumps(job.result.model_dump(mode="json"), ensure_ascii=False)
                if job.result is not None
                else None
            )
            row = (
                job.id,
                job.filename,
                job.parent_id,
                job.project_id,
                job.cleaning_mode.value,
                job.status.value,
                job.stage.value,
                int(job.completed_regions),
                int(job.total_regions),
                int(job.elapsed_ms),
                job.error,
                str(job.asset_dir) if job.asset_dir is not None else None,
                result_json,
                now,
                now,
                job.idempotency_key,
            )
        with self._lock:
            conn = self._get_conn()
            conn.execute(
                """
                INSERT INTO jobs (
                    id, filename, parent_id, project_id, cleaning_mode,
                    status, stage, completed_regions, total_regions, elapsed_ms,
                    error, asset_dir, result_json, created_at, updated_at, idempotency_key
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    filename = excluded.filename,
                    parent_id = excluded.parent_id,
                    project_id = excluded.project_id,
                    cleaning_mode = excluded.cleaning_mode,
                    status = excluded.status,
                    stage = excluded.stage,
                    completed_regions = excluded.completed_regions,
                    total_regions = excluded.total_regions,
                    elapsed_ms = excluded.elapsed_ms,
                    error = excluded.error,
                    asset_dir = excluded.asset_dir,
                    result_json = excluded.result_json,
                    updated_at = excluded.updated_at,
                    idempotency_key = excluded.idempotency_key
                """,
                row,
            )
            conn.commit()

    def delete(self, job_id: str) -> None:
        with self._lock:
            conn = self._get_conn()
            conn.execute("DELETE FROM jobs WHERE id = ?", (job_id,))
            conn.commit()

    def delete_many(self, job_ids: Iterable[str]) -> None:
        ids = [jid for jid in job_ids if jid]
        if not ids:
            return
        with self._lock:
            conn = self._get_conn()
            for start in range(0, len(ids), _DELETE_CHUNK_SIZE):
                chunk = ids[start : start + _DELETE_CHUNK_SIZE]
                placeholders = ",".join("?" for _ in chunk)
                conn.execute(f"DELETE FROM jobs WHERE id IN ({placeholders})", chunk)
            conn.commit()

    def mark_interrupted_active_jobs(
        self,
        reason: str = "Interrupted by service restart",
    ) -> int:
        now = time.time()
        with self._lock:
            conn = self._get_conn()
            cursor = conn.execute(
                """
                UPDATE jobs
                SET status = 'failed',
                    error = ?,
                    updated_at = ?
                WHERE status IN ('queued', 'running')
                """,
                (reason, now),
            )
            conn.commit()
            return int(cursor.rowcount)

    def load_all(self) -> list[dict[str, Any]]:
        with self._lock:
            conn = self._get_conn()
            rows = conn.execute(
                "SELECT * FROM jobs ORDER BY created_at ASC, id ASC"
            ).fetchall()
            return [dict(row) for row in rows]

    def count(self) -> int:
        with self._lock:
            conn = self._get_conn()
            row = conn.execute("SELECT COUNT(*) FROM jobs").fetchone()
            return int(row[0]) if row is not None else 0

    def ping(self) -> bool:
        """Lightweight readiness check confirming SQLite accepts reads (REL-F02)."""
        try:
            with self._lock:
                conn = self._get_conn()
                row = conn.execute("SELECT 1").fetchone()
                return row is not None and int(row[0]) == 1
        except sqlite3.Error:
            return False
