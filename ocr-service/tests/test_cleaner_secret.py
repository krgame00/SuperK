from __future__ import annotations

from fastapi.testclient import TestClient

from app.api import create_app
from app.settings import Settings


def test_cleaner_secret_protects_v1_routes_and_keeps_health_open(tmp_path) -> None:
    app = create_app(
        settings=Settings(
            model_dir=tmp_path / "models",
            cache_dir=tmp_path / "cache",
            cleaner_secret="super-secret-token",
        )
    )
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200
        assert client.get("/v1/health").status_code == 200
        assert client.get("/v1/ready").status_code == 200
        assert client.get("/v1/models/status").status_code == 401
        assert (
            client.get(
                "/v1/models/status",
                headers={"x-superk-cleaner-secret": "wrong"},
            ).status_code
            == 401
        )
        ok = client.get(
            "/v1/models/status",
            headers={"x-superk-cleaner-secret": "super-secret-token"},
        )
        assert ok.status_code == 200


def test_require_cleaner_secret_fails_closed_when_empty(tmp_path) -> None:
    import pytest

    with pytest.raises(RuntimeError, match="SUPERK_CLEANER_SECRET is required"):
        create_app(
            settings=Settings(
                model_dir=tmp_path / "models",
                cache_dir=tmp_path / "cache",
                cleaner_secret="",
                require_cleaner_secret=True,
            )
        )
