from __future__ import annotations

import logging
import os  # noqa: F401 -- Kept as monkeypatch target for tests ("app.pipeline.os.name").
from collections.abc import Callable, Mapping
from dataclasses import replace
from time import perf_counter
from typing import Protocol

import numpy as np

from app.circuit_breaker import (
    NeuralCircuitBreaker,
    StageTimeoutError,
    _ZeroResidualProbe,
)
from app.cleaners.base import Cleaner
from app.compositor import compose
from app.detector import DetectionResult, RgbImage
from app.mask_refiner import (
    BinaryMask,
    MaskRegion,
    RefinedMask,
    constrained_dilate,
    refine_mask,
)
from app.page_context import PageContext, classify_page
from app.protected import (
    RETRY_CLEANER_ALIASES,
    BatchScore,
    PipelineOutput,
    ProgressCallback,
    _BatchItem,
    _elapsed_ms,
    _feather_radius_for_route,
    _has_awaiting_review,
    _peak_rss_mb,
    _progress,
    _record,
    _region_mask,
    _restore_protected,
    _with_safety_metrics,
    protected_pixels_unchanged,
)
from app.protection import ProtectionResult, detect_protection
from app.region_router import route_region
from app.schemas import (
    AutomaticAction,
    CleanerRoute,
    CleaningMode,
    JobStage,
    ManualRegionAction,
    RegionRecord,
    RegionStatus,
    StageTimeouts,
    TextRole,
)
from app.solid_symbols import peel_solid_symbols
from app.stages.batched_cleaner import run_batched_cleaning
from app.stages.region_retry import retry_cleaned_region
from app.text_eligibility import EligibilityDecision, classify_eligibility
from app.verifier import ResidualProbe, verify_region

__all__ = [
    "BatchScore",
    "CleaningPipeline",
    "Detector",
    "EligibilityClassifier",
    "LOGGER",
    "NeuralCircuitBreaker",
    "PageClassifier",
    "PipelineOutput",
    "ProgressCallback",
    "ProtectionDetector",
    "RETRY_CLEANER_ALIASES",
    "Refiner",
    "StageTimeoutError",
    "StageTimeouts",
    "_BatchItem",
    "_ZeroResidualProbe",
    "_elapsed_ms",
    "_feather_radius_for_route",
    "_has_awaiting_review",
    "_peak_rss_mb",
    "_progress",
    "_record",
    "_region_mask",
    "_restore_protected",
    "_with_safety_metrics",
    "protected_pixels_unchanged",
]


class Detector(Protocol):
    def detect(self, image_rgb: RgbImage) -> DetectionResult: ...


Refiner = Callable[[RgbImage, DetectionResult], RefinedMask]
PageClassifier = Callable[[RgbImage, list[MaskRegion]], PageContext]
ProtectionDetector = Callable[
    [RgbImage, PageContext, list[MaskRegion]],
    ProtectionResult,
]
EligibilityClassifier = Callable[
    [RgbImage, BinaryMask, MaskRegion, PageContext, ProtectionResult],
    EligibilityDecision,
]

LOGGER = logging.getLogger(__name__)


class CleaningPipeline:
    def __init__(
        self,
        *,
        detector: Detector,
        cleaners: Mapping[str | CleanerRoute, Cleaner],
        refiner: Refiner = refine_mask,
        residual_probe: ResidualProbe | None = None,
        page_classifier: PageClassifier = classify_page,
        protection_detector: ProtectionDetector = detect_protection,
        eligibility_classifier: EligibilityClassifier = classify_eligibility,
        stage_timeouts: StageTimeouts | None = None,
    ) -> None:
        self.detector = detector
        self.refiner = refiner
        self.cleaners = {
            key.value if isinstance(key, CleanerRoute) else key: value
            for key, value in cleaners.items()
        }
        self.residual_probe = residual_probe or _ZeroResidualProbe()
        self.page_classifier = page_classifier
        self.protection_detector = protection_detector
        self.eligibility_classifier = eligibility_classifier
        self.stage_timeouts = stage_timeouts or StageTimeouts()

    def unload(self) -> None:
        """Release all model sessions and underlying execution provider allocations."""
        if hasattr(self.detector, "unload"):
            try:
                self.detector.unload()
            except Exception:
                pass
        for cleaner in self.cleaners.values():
            if hasattr(cleaner, "unload"):
                try:
                    cleaner.unload()
                except Exception:
                    pass

    def run(
        self,
        image_rgb: RgbImage,
        progress_callback: ProgressCallback | None = None,
        cleaning_mode: CleaningMode = CleaningMode.SAFE,
    ) -> PipelineOutput:
        cleaning_mode = CleaningMode(cleaning_mode)
        started = perf_counter()
        stage_started = started
        detection = self.detector.detect(image_rgb)
        detect_ms = _elapsed_ms(stage_started)
        if detect_ms > self.stage_timeouts.detect_seconds * 1000:
            raise StageTimeoutError("detect", self.stage_timeouts.detect_seconds, detect_ms / 1000)
        _progress(progress_callback, JobStage.REFINING, 0, 0)

        stage_started = perf_counter()
        refined = self.refiner(image_rgb, detection)
        refine_ms = _elapsed_ms(stage_started)
        if refine_ms > self.stage_timeouts.refine_seconds * 1000:
            raise StageTimeoutError("refine", self.stage_timeouts.refine_seconds, refine_ms / 1000)
        page = self.page_classifier(image_rgb, refined.regions)
        protection = self.protection_detector(
            image_rgb,
            page,
            refined.regions,
        )
        eligible, review, decisions, solid_symbols = self._build_eligibility(
            image_rgb,
            refined,
            page,
            protection,
            cleaning_mode,
        )
        if np.any(solid_symbols):
            protection = replace(
                protection,
                protected_mask=np.maximum(protection.protected_mask, solid_symbols),
            )
        if cleaning_mode is CleaningMode.ALL_TEXT:
            # Automatic protection is advisory for detected text in this mode.
            # Keep protection over other artwork and use only glyph-mask pixels.
            protected = protection.protected_mask.copy()
            protected[eligible > 0] = 0
            protection = replace(protection, protected_mask=protected)
        if not refined.regions:
            return PipelineOutput(
                source_image=image_rgb.copy(),
                clean_image=image_rgb.copy(),
                mask=eligible,
                review_mask=review,
                protected_mask=protection.protected_mask.copy(),
                regions=[],
                cleaning_mode=cleaning_mode,
                timings_ms=_with_safety_metrics(
                    {
                    "detect": detect_ms,
                    "refine": refine_ms,
                    "clean": 0,
                    "verify": 0,
                    "clean_ms": 0,
                    "verification_ms": 0,
                    "adaptive_route": "none",
                    "roi_cluster_count": 0,
                    "lama_inference_count": 0,
                    "escalation_attempts": 0,
                    "total": _elapsed_ms(started),
                    },
                    image_rgb,
                    image_rgb,
                    eligible,
                    protection.protected_mask,
                    [],
                ),
            )

        profiles_by_region_id: dict[str, list[float]] = {}
        if refined.regions:
            try:
                from app.bubble_contour import extract_bubble_profiles

                boxes = [(r.rect.x, r.rect.y, r.rect.width, r.rect.height) for r in refined.regions]
                profiles = extract_bubble_profiles(image_rgb, boxes, num_slices=20, color_order="rgb")
                for prof in profiles:
                    if 0 <= prof.text_box_id < len(refined.regions):
                        rid = refined.regions[prof.text_box_id].id
                        profiles_by_region_id[rid] = prof.scanline_ratios
            except Exception as err:
                LOGGER.warning("extract_bubble_profiles failed during pipeline: %s", err)

        score_many = getattr(self.residual_probe, "score_many", None)
        if callable(score_many):
            return self._run_batched(
                image_rgb,
                refined,
                eligible,
                review,
                protection,
                page,
                decisions,
                detect_ms,
                refine_ms,
                started,
                progress_callback,
                score_many,
                cleaning_mode,
                profiles_by_region_id,
            )

        clean_ms = 0
        verify_ms = 0
        clean_image = image_rgb.copy()
        records: list[RegionRecord] = []
        total = len(refined.regions)
        for index, region in enumerate(refined.regions):
            _progress(progress_callback, JobStage.CLEANING, index, total)
            refined_region_mask = _region_mask(
                refined.mask,
                region,
                region_label_map=refined.region_label_map,
            )
            region_mask = _region_mask(
                eligible,
                region,
                region_label_map=refined.region_label_map,
            )
            route = route_region(image_rgb, refined_region_mask, region, self.cleaners)
            eligibility = decisions[region.id]
            if (
                eligibility.action is AutomaticAction.PRESERVE
                or not np.any(region_mask)
            ):
                records.append(
                    _record(
                        region,
                        route.route,
                        route.confidence,
                        RegionStatus.PRESERVED,
                        0,
                        0,
                        page,
                        eligibility,
                        profiles_by_region_id.get(region.id),
                    ),
                )
                continue
            cleaner = self.cleaners.get(route.route.value)
            if route.preferred_cleaner and route.preferred_cleaner in self.cleaners:
                cleaner = self.cleaners[route.preferred_cleaner]
            if cleaner is None:
                raise RuntimeError(f"no cleaner configured for {route.route.value}")

            before = clean_image.copy()
            stage_started = perf_counter()
            repaired = cleaner.clean(before, region_mask, region)
            feather = 0 if cleaning_mode is CleaningMode.ALL_TEXT else _feather_radius_for_route(route.route)
            candidate, support = compose(before, repaired, region_mask, feather_radius=feather)
            _restore_protected(
                image_rgb,
                candidate,
                support,
                protection.protected_mask,
            )
            clean_ms += _elapsed_ms(stage_started)
            stage_started = perf_counter()
            report = verify_region(
                before,
                candidate,
                region_mask,
                support,
                region,
                self.residual_probe,
                evidence_envelope=refined.envelope,
                protected_edges=refined.protected_edges,
            )
            verify_ms += _elapsed_ms(stage_started)
            if not report.accepted and report.retry_mask_radius is not None:
                stage_started = perf_counter()
                retry_mask = region_mask.copy()
                if report.residual_mask is not None and np.any(report.residual_mask > 0):
                    retry_mask = np.maximum(retry_mask, report.residual_mask)
                elif report.retry_mask_radius:
                    retry_mask = constrained_dilate(retry_mask, protection.protected_mask, 1)
                retry_mask[protection.protected_mask > 0] = 0
                if refined.envelope is not None:
                    retry_mask[refined.envelope == 0] = 0
                retry_mask[region_mask == 0] = 0
                # Use LAMA Large for second pass if available (ensemble effect)
                fallback_cleaner = self.cleaners.get("lama-large") or cleaner
                retry_repaired = fallback_cleaner.clean(before, retry_mask, region)
                candidate, support = compose(before, retry_repaired, retry_mask, feather_radius=feather)
                _restore_protected(
                    image_rgb,
                    candidate,
                    support,
                    protection.protected_mask,
                )
                clean_ms += _elapsed_ms(stage_started)
                stage_started = perf_counter()
                report = verify_region(
                    before,
                    candidate,
                    retry_mask,
                    support,
                    region,
                    self.residual_probe,
                    evidence_envelope=refined.envelope,
                    protected_edges=refined.protected_edges,
                )
                verify_ms += _elapsed_ms(stage_started)

            if report.accepted:
                clean_image = candidate
                status = RegionStatus.REPAIRED
            else:
                clean_image = candidate if cleaning_mode is CleaningMode.ALL_TEXT else before
                status = RegionStatus.NEEDS_REVIEW
            records.append(
                _record(
                    region,
                    route.route,
                    route.confidence,
                    status,
                    report.residual_score,
                    report.damage_score,
                    page,
                    eligibility,
                    profiles_by_region_id.get(region.id),
                ),
            )
        _progress(progress_callback, JobStage.COMPLETE, total, total)
        return PipelineOutput(
            source_image=image_rgb.copy(),
            clean_image=clean_image,
            mask=eligible,
            review_mask=review,
            protected_mask=protection.protected_mask.copy(),
            regions=records,
            timings_ms=_with_safety_metrics(
                {
                "detect": detect_ms,
                "refine": refine_ms,
                "clean": clean_ms,
                "verify": verify_ms,
                "clean_ms": clean_ms,
                "verification_ms": verify_ms,
                "adaptive_route": "legacy-region",
                "roi_cluster_count": 0,
                "lama_inference_count": 0,
                "escalation_attempts": 0,
                "total": _elapsed_ms(started),
                },
                image_rgb,
                clean_image,
                eligible,
                protection.protected_mask,
                records,
            ),
            awaiting_review=_has_awaiting_review(records),
            cleaning_mode=cleaning_mode,
        )

    def _build_eligibility(
        self,
        image_rgb: RgbImage,
        refined: RefinedMask,
        page: PageContext,
        protection: ProtectionResult,
        cleaning_mode: CleaningMode = CleaningMode.SAFE,
    ) -> tuple[BinaryMask, BinaryMask, dict[str, EligibilityDecision], BinaryMask]:
        eligible = np.zeros_like(refined.mask)
        review = protection.review_mask.copy()
        decisions: dict[str, EligibilityDecision] = {}
        solid_symbols = np.zeros_like(refined.mask)
        for region in refined.regions:
            region_mask = _region_mask(
                refined.mask,
                region,
                region_label_map=refined.region_label_map,
            )
            decision = self.eligibility_classifier(
                image_rgb,
                region_mask,
                region,
                page,
                protection,
            )
            if decision.text_role is TextRole.REVIEW or not region.text_supported:
                decision = decision.model_copy(update={
                    "text_role": TextRole.REVIEW,
                    "action": AutomaticAction.PRESERVE,
                })
            if cleaning_mode is CleaningMode.ALL_TEXT:
                decision = decision.model_copy(update={
                    "action": AutomaticAction.CLEAN,
                    "text_role": TextRole.REVIEW if decision.text_role is TextRole.PROTECTED else decision.text_role,
                })
            decisions[region.id] = decision
            if decision.action is AutomaticAction.CLEAN:
                rescued_keep = (
                    _region_mask(
                        refined.rescued_mask,
                        region,
                        region_label_map=refined.region_label_map,
                    )
                    if refined.rescued_mask is not None
                    else None
                )
                text_mask, symbols_mask = peel_solid_symbols(
                    region_mask,
                    keep_mask=rescued_keep,
                    image_rgb=image_rgb,
                )
                if np.any(symbols_mask):
                    # Hand-drawn symbols (music notes, hearts) inside a dialogue
                    # region are artwork: divert them to protection so they are
                    # never inpainted, regardless of the cleaning mode.
                    solid_symbols = np.maximum(solid_symbols, symbols_mask)
                    region_mask = text_mask
                eligible = np.maximum(eligible, region_mask)
            elif decision.text_role in (TextRole.REVIEW, TextRole.SFX):
                review = np.maximum(review, region_mask)
        if cleaning_mode is CleaningMode.SAFE:
            eligible[protection.protected_mask > 0] = 0
            eligible[review > 0] = 0
        return eligible, review, decisions, solid_symbols

    def _run_batched(
        self,
        image_rgb: RgbImage,
        refined: RefinedMask,
        eligible: BinaryMask,
        review: BinaryMask,
        protection: ProtectionResult,
        page: PageContext,
        decisions: dict[str, EligibilityDecision],
        detect_ms: int,
        refine_ms: int,
        started: float,
        progress_callback: ProgressCallback | None,
        score_many: BatchScore,
        cleaning_mode: CleaningMode = CleaningMode.SAFE,
        profiles_by_region_id: dict[str, list[float]] | None = None,
    ) -> PipelineOutput:
        return run_batched_cleaning(
            self,
            image_rgb,
            refined,
            eligible,
            review,
            protection,
            page,
            decisions,
            detect_ms,
            refine_ms,
            started,
            progress_callback,
            score_many,
            cleaning_mode=cleaning_mode,
            profiles_by_region_id=profiles_by_region_id,
        )

    def retry_region(
        self,
        output: PipelineOutput,
        region_id: str,
        mask: BinaryMask,
        cleaner: str,
        action: ManualRegionAction = ManualRegionAction.AUTOMATIC,
        root_text_mask: np.ndarray | None = None,
    ) -> PipelineOutput:
        return retry_cleaned_region(
            self,
            output,
            region_id,
            mask,
            cleaner,
            action=action,
            root_text_mask=root_text_mask,
        )
