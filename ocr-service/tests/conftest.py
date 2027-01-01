"""Shared pytest fixtures and synthetic image helpers for ocr-service tests (QA-F07)."""

from __future__ import annotations

import io
from collections.abc import Callable

import numpy as np
import pytest
from PIL import Image


def build_synthetic_png(
    width: int = 24,
    height: int = 16,
    *,
    mode: str = "RGB",
    color: int | tuple[int, int, int] = 230,
) -> bytes:
    """Return deterministic in-memory PNG bytes without touching disk."""
    buf = io.BytesIO()
    Image.new(mode, (width, height), color).save(buf, format="PNG")
    return buf.getvalue()


@pytest.fixture
def synthetic_png_factory() -> Callable[..., bytes]:
    return build_synthetic_png


@pytest.fixture
def fixed_rng() -> np.random.Generator:
    """Deterministic NumPy RNG seeded identically across local and CI runs."""
    return np.random.default_rng(42)
