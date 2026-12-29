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

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    filename TEXT NOT NULL,
    parent_id TEXT,
    project_id TEXT,
    cleaning_mode TEXT NOT NULL CHECK (cleaning_mode IN ('safe', 'all-text')),
    status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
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
DROP INDEX IF EXISTS idx_jobs_project_id;
DROP INDEX IF EXISTS idx_jobs_created_at;
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
CREATE INDEX IF NOT EXISTS idx_jobs_created_at ON jobs(created_at, id);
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
            conn.executescript(_SCHEMA_SQL)
            conn.execute("PRAGMA user_version = 1;")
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
            )
        with self._lock:
            conn = self._get_conn()
            conn.execute(
                """
                INSERT INTO jobs (
                    id, filename, parent_id, project_id, cleaning_mode,
                    status, stage, completed_regions, total_regions, elapsed_ms,
                    error, asset_dir, result_json, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
                    updated_at = excluded.updated_at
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
