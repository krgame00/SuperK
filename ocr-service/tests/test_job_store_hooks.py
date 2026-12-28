from __future__ import annotations

from pathlib import Path

from app.api import create_app
from app.jobs import JobState
from app.schemas import JobStage, JobStatus
from app.settings import Settings


def test_job_store_lifecycle_hooks_called_without_monkey_patching(tmp_path: Path) -> None:
    persisted: list[tuple[str, str]] = []
    shutdown_calls: list[bool] = []

    app = create_app(
        settings=Settings(
            model_dir=tmp_path / "models",
            cache_dir=tmp_path / "cache",
            max_workers=1,
            model_idle_timeout_seconds=0.0,
            require_cleaner_secret=False,
        ),
        on_persist=lambda job: persisted.append((job.id, job.status.value)),
        on_shutdown=lambda: shutdown_calls.append(True),
    )

    store = app.state.job_store
    sample_job = JobState(
        id="hook-test-job",
        filename="page.png",
        source_bytes=b"png",
        status=JobStatus.SUCCEEDED,
        stage=JobStage.COMPLETE,
    )
    store._persist_job(sample_job)
    store.shutdown()

    assert persisted == [("hook-test-job", "succeeded")]
    assert shutdown_calls == [True]
