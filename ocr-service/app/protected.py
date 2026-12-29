from __future__ import annotations

import os
from collections.abc import Callable
from dataclasses import dataclass
from time import perf_counter

import numpy as np

from app.cleaners.base import Cleaner
from app.detector import RgbImage
from app.mask_refiner import BinaryMask, MaskRegion
from app.page_context import PageContext
from app.schemas import (
    AutomaticAction,
    CleanerRoute,
    CleaningMode,
    JobStage,
    RegionRecord,
    RegionStatus,
    TextRole,
)
from app.text_eligibility import EligibilityDecision

ProgressCallback = Callable[[JobStage, int, int], None]

# Single source of truth for the region-retry cleaner names: the retry API's
# advertised set is derived from this mapping, so a new cleaner cannot be
# accepted by the API without a working cleaner key here.
RETRY_CLEANER_ALIASES: dict[str, str] = {
    "flat": "flat",
    "opencv": "gradient",
    "gradient": "gradient",
    "aot": "aot",
    "anime-lama": "anime-lama",
    "lama-large": "lama-large",
    "hybrid": "lama-large",
}


def _feather_radius_for_route(route: CleanerRoute | str) -> int:
    route_val = route.value if isinstance(route, CleanerRoute) else str(route)
    if route_val == CleanerRoute.FLAT.value:
        return 0
    return 2



@dataclass(frozen=True)
class PipelineOutput:
    source_image: RgbImage
    clean_image: RgbImage
    mask: BinaryMask
    review_mask: BinaryMask
    protected_mask: BinaryMask
    regions: list[RegionRecord]
    timings_ms: dict[str, int | float | str]
    awaiting_review: bool = False
    cleaning_mode: CleaningMode = CleaningMode.SAFE


BatchScore = Callable[
    [RgbImage, list[tuple[MaskRegion, BinaryMask]]],
    dict[str, float],
]


@dataclass(frozen=True)
class _BatchItem:
    region: MaskRegion
    mask: BinaryMask
    route: CleanerRoute
    confidence: float
    cleaner: Cleaner
    support: BinaryMask
    damage_score: float
    damage_accepted: bool
    eligibility: EligibilityDecision


def _region_mask(
    mask: BinaryMask,
    region: MaskRegion,
    region_label_map: np.ndarray | None = None,
) -> BinaryMask:
    output = np.zeros_like(mask)
    rect = region.rect
    ys = slice(rect.y, rect.y + rect.height)
    xs = slice(rect.x, rect.x + rect.width)
    sub_mask = mask[ys, xs]
    if region_label_map is not None and region.label_id is not None:
        sub_labels = region_label_map[ys, xs]
        output[ys, xs] = np.where(
            (sub_labels == 0) | (sub_labels == region.label_id),
            sub_mask,
            np.uint8(0),
        )
    else:
        output[ys, xs] = sub_mask
    return output


def _has_awaiting_review(records: list[RegionRecord]) -> bool:
    return any(
        record.status is RegionStatus.NEEDS_REVIEW
        and record.automatic_action is AutomaticAction.CLEAN
        for record in records
    )


def _peak_rss_mb() -> float | str:
    """Return best-effort process RSS for benchmark diagnostics.

    Linux exposes a true process high-water mark through ``resource``. The
    Windows desktop runtime does not ship that module, so use the native
    process counter as a clearly labelled current-RSS fallback rather than
    inventing a peak value.
    """
    try:
        import resource

        value = float(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)
        if os.name == "nt":
            value /= 1024 * 1024
        else:
            value /= 1024
        return round(value, 2)
    except (ImportError, AttributeError, OSError):
        pass

    if os.name == "nt":
        try:
            import ctypes
            from ctypes import wintypes

            class _Counters(ctypes.Structure):
                _fields_ = [
                    ("cb", wintypes.DWORD),
                    ("page_fault_count", wintypes.DWORD),
                    ("peak_working_set_size", ctypes.c_size_t),
                    ("working_set_size", ctypes.c_size_t),
                    ("quota_peak_paged_pool_usage", ctypes.c_size_t),
                    ("quota_paged_pool_usage", ctypes.c_size_t),
                    ("quota_peak_non_paged_pool_usage", ctypes.c_size_t),
                    ("quota_non_paged_pool_usage", ctypes.c_size_t),
                    ("pagefile_usage", ctypes.c_size_t),
                    ("peak_pagefile_usage", ctypes.c_size_t),
                ]

            counters = _Counters()
            counters.cb = ctypes.sizeof(_Counters)
            get_process = ctypes.windll.kernel32.GetCurrentProcess
            get_process.restype = wintypes.HANDLE
            get_process_memory_info = ctypes.windll.psapi.GetProcessMemoryInfo
            get_process_memory_info.argtypes = [
                wintypes.HANDLE,
                ctypes.POINTER(_Counters),
                wintypes.DWORD,
            ]
            get_process_memory_info.restype = wintypes.BOOL
            if get_process_memory_info(
                get_process(),
                ctypes.byref(counters),
                counters.cb,
            ):
                return round(counters.peak_working_set_size / (1024 * 1024), 2)
        except (AttributeError, OSError, TypeError):
            pass
    return "unavailable"


def _with_safety_metrics(
    timings: dict[str, int | float | str],
    source: RgbImage,
    clean: RgbImage,
    eligible: BinaryMask,
    protected: BinaryMask,
    records: list[RegionRecord],
) -> dict[str, int | float | str]:
    changed = np.any(source != clean, axis=2)
    authorized = eligible > 0
    protected_changed = np.any(source != clean, axis=2) & (protected > 0)
    automatic = [
        record
        for record in records
        if record.automatic_action is AutomaticAction.CLEAN
    ]
    residual_passes = [record for record in automatic if record.residual_score <= 0.18]
    repaired = [record for record in automatic if record.status is RegionStatus.REPAIRED]
    timings.update(
        {
            "changed_pixels_outside_support": int(np.count_nonzero(changed & ~authorized)),
            "protected_mask_changes": int(np.count_nonzero(protected_changed)),
            "no_mask_pixel_identity": int(
                not np.any(eligible) and np.array_equal(source, clean)
            ),
            "residual_pass_rate": round(
                len(residual_passes) / len(automatic), 4,
            ) if automatic else 1.0,
            "automatic_pass_rate": round(
                len(repaired) / len(automatic),
                4,
            ) if automatic else 1.0,
            "peak_rss_mb": _peak_rss_mb(),
        },
    )
    return timings


def protected_pixels_unchanged(
    source: RgbImage,
    candidate: RgbImage,
    protected_mask: BinaryMask,
) -> bool:
    support = protected_mask > 0
    return bool(np.array_equal(source[support], candidate[support]))


def _restore_protected(
    source: RgbImage,
    candidate: RgbImage,
    support: BinaryMask,
    protected_mask: BinaryMask,
) -> None:
    protected = protected_mask > 0
    candidate[protected] = source[protected]
    support[protected] = 0
    if not protected_pixels_unchanged(source, candidate, protected_mask):
        raise RuntimeError("protected pixels changed after restoration")


def _record(
    region: MaskRegion,
    route: CleanerRoute,
    route_confidence: float,
    status: RegionStatus,
    residual_score: float,
    damage_score: float,
    page: PageContext,
    eligibility: EligibilityDecision,
    scanline_ratios: list[float] | None = None,
) -> RegionRecord:
    return RegionRecord(
        id=region.id,
        rect=region.rect,
        route=route,
        confidence=route_confidence,
        status=RegionStatus.NEEDS_REVIEW if eligibility.text_role is TextRole.REVIEW else status,
        residual_score=residual_score,
        damage_score=damage_score,
        page_role=page.role,
        text_role=eligibility.text_role,
        eligibility_confidence=eligibility.confidence,
        automatic_action=eligibility.action,
        protection_reasons=eligibility.protection_reasons,
        text_confirmed=eligibility.action is AutomaticAction.CLEAN and eligibility.text_role is not TextRole.REVIEW,
        # Mask approval requires an explicit approval_revision hash (enforced in
        # region_retry.py and lib/cleaning/client.ts); auto-detected regions start unapproved.
        mask_approved=False,
        scanline_ratios=scanline_ratios,
    )


def _progress(
    callback: ProgressCallback | None,
    stage: JobStage,
    completed: int,
    total: int,
) -> None:
    if callback is not None:
        callback(stage, completed, total)


def _elapsed_ms(started: float) -> int:
    return round((perf_counter() - started) * 1000)
