"""CI OpenAPI contract regression guard for ocr-service /v1/* endpoints (PR-F04 / ADR-0022).

Prevents accidental breaking changes to routes, HTTP methods, or response schemas
across independently deployed consumers (Next.js Web UI, Chrome Extension, Modal/Colab).
"""

from __future__ import annotations

from pathlib import Path

from app.api import create_app
from app.settings import Settings

EXPECTED_ENDPOINTS: dict[str, set[str]] = {
    "/health": {"get"},
    "/v1/health": {"get"},
    "/v1/ready": {"get"},
    "/v1/models/status": {"get"},
    "/v1/models/unload": {"post"},
    "/v1/system/storage": {"get"},
    "/v1/jobs": {"post"},
    "/v1/jobs/restore": {"post"},
    "/v1/jobs/purge": {"post"},
    "/v1/jobs/flush-memory": {"post"},
    "/v1/jobs/{job_id}": {"get", "delete"},
    "/v1/jobs/{job_id}/result": {"get"},
    "/v1/jobs/{job_id}/assets/{asset_name}": {"get"},
    "/v1/jobs/{job_id}/regions/{region_id}/retry": {"post"},
    "/v1/projects/{project_id}": {"delete"},
    "/v1/clean/crop": {"post"},
    "/v1/detect/bubbles": {"post"},
    "/v1/detect/textless-pair": {"post"},
}

REQUIRED_SCHEMAS: dict[str, set[str]] = {
    "HealthResponse": {"status"},
    "ReadinessResponse": {
        "ready",
        "sqlite_ok",
        "queue_saturated",
        "active_jobs",
        "max_queued_jobs",
        "gpu_suspended",
    },
    "ModelStatusResponse": {
        "loaded",
        "idle_timeout_seconds",
        "gpu_available",
        "ort_providers",
        "torch_cuda",
        "inpainting_backend",
        "big_lama_available",
        "ocr_gate_available",
        "artwork_classifier_available",
        "active_jobs",
        "max_queued_jobs",
        "neural_breaker_open",
    },
    "StorageReportResponse": {
        "cache_dir",
        "retention_hours",
        "jobs",
        "models",
        "tempBytes",
        "sqliteBytes",
        "desktopIniHits",
    },
    "JobAcceptedResponse": {
        "job_id",
        "status",
        "stage",
        "cleaning_mode",
        "queue_position",
        "elapsed_ms",
    },
    "JobSnapshotResponse": {
        "job_id",
        "status",
        "stage",
        "progress",
        "cleaning_mode",
        "elapsed_ms",
    },
    "CleaningResult": {
        "job_id",
        "clean_asset",
        "mask_asset",
        "review_mask_asset",
        "protected_mask_asset",
        "regions",
    },
    "BubbleProfilesResponse": {"profiles"},
    "TextlessPairResponse": {"is_match", "text_role", "detected_boxes"},
}


def test_openapi_contract_preserves_all_v1_endpoints_and_schemas(tmp_path: Path) -> None:
    app = create_app(settings=Settings(cache_dir=tmp_path / "contract"))
    spec = app.openapi()
    paths = spec.get("paths", {})

    for route_path, expected_methods in EXPECTED_ENDPOINTS.items():
        assert route_path in paths, f"Missing OpenAPI route: {route_path}"
        actual_methods = {m.lower() for m in paths[route_path]}
        missing = expected_methods - actual_methods
        assert not missing, f"Route {route_path} missing HTTP methods: {missing}"

    schemas = spec.get("components", {}).get("schemas", {})
    for schema_name, required_props in REQUIRED_SCHEMAS.items():
        assert schema_name in schemas, f"Missing OpenAPI schema: {schema_name}"
        props = set(schemas[schema_name].get("properties", {}).keys())
        missing_props = required_props - props
        assert not missing_props, f"Schema {schema_name} missing properties: {missing_props}"
