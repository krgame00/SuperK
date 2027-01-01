from pathlib import Path

from pydantic import AnyHttpUrl, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="SUPERK_",
        env_file=".env",
        extra="ignore",
    )

    model_dir: Path = Path("models")
    cache_dir: Path = Path(".cache")
    max_workers: int = Field(default=1, ge=1)
    max_queued_jobs: int = Field(default=64, ge=1)
    max_upload_mb: int = Field(default=80, gt=0)
    # Completed job asset dirs older than this are swept on startup/submit/periodic
    # (0 disables time-based sweep; assets are retained for the project lifetime).
    job_retention_hours: float = Field(default=24.0, ge=0)
    # Optional retention window for project-tagged job asset dirs (0 preserves ADR-0002
    # local project-lifetime behavior; set > 0 on stateless cloud deployments like Modal).
    project_retention_hours: float = Field(default=0.0, ge=0)
    # Wall-clock budget for one cleaning job; a watchdog marks the job failed
    # when exceeded (the worker thread itself cannot be interrupted).
    # 0 disables the watchdog.
    job_timeout_minutes: float = Field(default=15.0, ge=0)
    # Pixel ceiling checked before decode — compressed bombs pass the byte
    # limit but would allocate gigabytes of RAM.
    max_image_megapixels: int = Field(default=64, gt=0)
    # Model idle timeout in seconds (default 15s; 0 disables auto-unload)
    model_idle_timeout_seconds: float = Field(default=15.0, ge=0.0)
    service_url: AnyHttpUrl = AnyHttpUrl("http://127.0.0.1:8765")
    # Optional shared secret (SUPERK_CLEANER_SECRET) required on /v1/* in cloud mode.
    cleaner_secret: str = Field(default="")
    # Fail closed at startup when True and cleaner_secret is empty (env SUPERK_REQUIRE_CLEANER_SECRET).
    require_cleaner_secret: bool = Field(default=False)
