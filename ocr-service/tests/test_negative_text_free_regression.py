"""Deterministic 5-page synthetic text-free negative regression suite (ML-F02)."""

from __future__ import annotations

import numpy as np

from app.detector import DetectionResult, LetterboxTransform
from app.mask_refiner import MaskRegion
from app.page_context import PageContext, PageFeatures
from app.pipeline import CleaningPipeline
from app.protection import ProtectionResult
from app.schemas import AutomaticAction, CleanerRoute, PageRole, PixelRect
from app.text_eligibility import classify_eligibility


class _SubThresholdNoiseDetector:
    def detect(self, image_rgb: np.ndarray) -> DetectionResult:
        h, w = image_rgb.shape[:2]
        return DetectionResult(
            np.full((h, w), 0.05, dtype=np.float32),
            [],
            LetterboxTransform(w, h, max(w, h), 1.0, 0, 0),
        )


class _SentinelCleaner:
    def clean(self, image_rgb: np.ndarray, active_mask: np.ndarray, _region: MaskRegion) -> np.ndarray:
        raise AssertionError("Cleaner must not be invoked on text-free pages")


def _synthetic_text_free_pages() -> list[tuple[str, np.ndarray]]:
    rng = np.random.default_rng(42)
    h, w = 256, 256

    blank = np.full((h, w, 3), 255, dtype=np.uint8)

    yy, xx = np.mgrid[0:h, 0:w]
    screentone = np.where(((xx % 6) < 2) & ((yy % 6) < 2), 140, 245).astype(np.uint8)
    screentone_rgb = np.stack([screentone, screentone, screentone], axis=-1)

    night = np.full((h, w, 3), 20, dtype=np.uint8)
    stars = rng.random((h, w)) > 0.996
    night[stars] = 240

    hatch = np.full((h, w), 235, dtype=np.uint8)
    hatch[((xx + yy) % 10) < 2] = 60
    hatch[((xx - yy) % 14) < 2] = 60
    hatch_rgb = np.stack([hatch, hatch, hatch], axis=-1)

    silhouette = np.full((h, w, 3), 245, dtype=np.uint8)
    silhouette[40:210, 60:190] = 15

    return [
        ("blank_white", blank),
        ("screentone_grid", screentone_rgb),
        ("night_sky_stars", night),
        ("cross_hatch", hatch_rgb),
        ("solid_silhouette", silhouette),
    ]


def test_five_synthetic_text_free_pages_produce_zero_cleanable_false_positives() -> None:
    pages = _synthetic_text_free_pages()
    assert len(pages) == 5

    pipeline = CleaningPipeline(
        detector=_SubThresholdNoiseDetector(),
        cleaners={route: _SentinelCleaner() for route in CleanerRoute},
    )
    for name, image_rgb in pages:
        output = pipeline.run(image_rgb)
        assert output.regions == [], f"Unexpected regions on text-free page '{name}': {output.regions}"
        assert int(np.count_nonzero(output.mask)) == 0, f"Unexpected eligible mask pixels on '{name}'"
        assert np.array_equal(output.clean_image, image_rgb), f"Text-free page '{name}' was modified"


def test_false_alarm_detector_hits_on_artwork_are_not_auto_cleaned() -> None:
    pages = dict(_synthetic_text_free_pages())
    empty_mask = np.zeros((256, 256), dtype=np.uint8)
    page_ctx = PageContext(
        role=PageRole.COMIC,
        confidence=0.95,
        features=PageFeatures(0.1, 0.1, 0.1, 0.1, 0),
    )
    protection = ProtectionResult(
        protected_mask=empty_mask,
        review_mask=empty_mask,
        regions=[],
    )

    hatch_rgb = pages["cross_hatch"]
    hatch_region = MaskRegion(
        id="region-hatch",
        rect=PixelRect(x=20, y=20, width=180, height=180),
        component_ids=(1,),
        stroke_radius=2,
    )
    hatch_mask = np.zeros((256, 256), dtype=np.uint8)
    hatch_dark = hatch_rgb[20:200, 20:200].mean(axis=2) < 180
    hatch_mask[20:200, 20:200] = np.where(hatch_dark, 255, 0).astype(np.uint8)
    hatch_decision = classify_eligibility(
        image_rgb=hatch_rgb,
        region_mask=hatch_mask,
        region=hatch_region,
        page=page_ctx,
        protection=protection,
    )
    assert hatch_decision.action is not AutomaticAction.CLEAN, (
        f"Unexpected CLEAN false positive on cross_hatch: {hatch_decision}"
    )

    pole_rgb = np.full((256, 256, 3), 245, dtype=np.uint8)
    pole_rgb[20:240, 100:155] = 15
    pole_region = MaskRegion(
        id="region-pole",
        rect=PixelRect(x=80, y=90, width=60, height=60),
        component_ids=(1,),
        stroke_radius=2,
    )
    pole_mask = np.zeros((256, 256), dtype=np.uint8)
    pole_mask[90:150, 100:140] = 255
    pole_decision = classify_eligibility(
        image_rgb=pole_rgb,
        region_mask=pole_mask,
        region=pole_region,
        page=page_ctx,
        protection=protection,
    )
    assert pole_decision.action is not AutomaticAction.CLEAN, (
        f"Unexpected CLEAN false positive on connected_silhouette: {pole_decision}"
    )
