from __future__ import annotations

from pydantic import BaseModel, Field

from app.schemas import CleaningMode, JobProgress, JobStage, JobStatus


class HealthResponse(BaseModel):
    status: str


class ReadinessResponse(BaseModel):
    ready: bool
    sqlite_ok: bool
    queue_saturated: bool
    active_jobs: int
    max_queued_jobs: int
    gpu_suspended: bool = False


class ModelStatusResponse(BaseModel):
    loaded: bool
    idle_timeout_seconds: float
    gpu_available: bool
    ort_providers: list[str]
    torch_cuda: bool
    inpainting_backend: str = "aot"
    big_lama_available: bool = False
    ocr_gate_available: bool = False
    artwork_classifier_available: bool = False
    parity_warnings: list[str] = Field(default_factory=list)
    active_jobs: int = 0
    max_queued_jobs: int = 64
    neural_breaker_open: bool = False


class StorageLargestJob(BaseModel):
    id: str
    bytes: int
    ageHours: float


class StorageJobsSummary(BaseModel):
    count: int
    bytes: int
    oldestMs: int | None
    newestMs: int | None
    largest: list[StorageLargestJob]


class StorageModelEntry(BaseModel):
    name: str
    path: str
    bytes: int | None
    present: bool


class StorageReportResponse(BaseModel):
    cache_dir: str
    retention_hours: float
    jobs: StorageJobsSummary
    models: list[StorageModelEntry]
    tempBytes: int | None
    sqliteBytes: int = 0
    desktopIniHits: list[str]


class ModelUnloadResponse(BaseModel):
    unloaded: bool
    loaded: bool


class JobAcceptedResponse(BaseModel):
    job_id: str
    status: JobStatus
    stage: JobStage
    cleaning_mode: CleaningMode
    queue_position: int | None = None
    elapsed_ms: int = 0


class JobSnapshotResponse(BaseModel):
    job_id: str
    status: JobStatus
    stage: JobStage
    progress: JobProgress
    error: str | None = None
    cleaning_mode: CleaningMode
    queue_position: int | None = None
    elapsed_ms: int


class RetryAcceptedResponse(BaseModel):
    job_id: str
    status: JobStatus
    stage: JobStage


class PurgeResponse(BaseModel):
    deleted: int


class FlushMemoryResponse(BaseModel):
    status: str


class DeleteJobResponse(BaseModel):
    job_id: str
    status: str


class DeleteProjectResponse(BaseModel):
    project_id: str
    deleted_jobs: int


class BubbleProfileResponse(BaseModel):
    text_box_id: int
    bbox: list[int]
    polygon: list[list[int]]
    scanline_ratios: list[float]
    category: str
    shape_features: dict[str, object]


class BubbleProfilesResponse(BaseModel):
    profiles: list[BubbleProfileResponse]


class TextlessBoxResponse(BaseModel):
    x: int
    y: int
    width: int
    height: int


class TextlessPairResponse(BaseModel):
    is_match: bool
    text_role: str
    background_variant: str
    needs_resize: bool
    similarity: float
    aspect_diff_ratio: float
    text_blocks_a: int
    text_blocks_b: int
    detected_boxes: list[TextlessBoxResponse]
    scaled_textless_base64: str | None
