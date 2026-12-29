from __future__ import annotations

import logging
import os
from time import perf_counter
from typing import TYPE_CHECKING

import cv2
import numpy as np

from app.adaptive_scope import cluster_mask, decide_adaptive_scope, expanded_cluster
from app.circuit_breaker import NeuralCircuitBreaker
from app.compositor import compose
from app.detector import RgbImage
from app.mask_refiner import BinaryMask, RefinedMask
from app.page_context import PageContext
from app.protected import (
    BatchScore,
    PipelineOutput,
    ProgressCallback,
    _BatchItem,
    _elapsed_ms,
    _feather_radius_for_route,
    _progress,
    _record,
    _region_mask,
    _restore_protected,
    _with_safety_metrics,
)
from app.protection import ProtectionResult
from app.region_router import route_region
from app.schemas import (
    AutomaticAction,
    CleanerRoute,
    CleaningMode,
    JobStage,
    RegionRecord,
    RegionStatus,
)
from app.text_eligibility import EligibilityDecision
from app.verifier import verify_damage, verify_region

if TYPE_CHECKING:
    from app.pipeline import CleaningPipeline

LOGGER = logging.getLogger(__name__)


def run_batched_cleaning(
    self: CleaningPipeline,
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
    clean_image = image_rgb.copy()
    clean_ms = 0
    verify_ms = 0
    items: list[_BatchItem] = []
    total = len(refined.regions)

    # Global neural inpainting pass with full image context
    full_lama = self.cleaners.get("lama-large")
    # The optimized scope policy is release-gated. The previous experiment
    # measured slower than the legacy path, so stale opt-in flags must not
    # accidentally re-enable it in normal production runs.
    adaptive_roi_enabled = (
        os.getenv("SUPERK_DISABLE_ADAPTIVE_ROI") != "1"
        and os.getenv("SUPERK_ENABLE_ADAPTIVE_ROI_V2") == "1"
    )
    adaptive_scope = (
        decide_adaptive_scope(eligible, refined.regions)
        if adaptive_roi_enabled
        else None
    )
    scoped_clean = None
    lama_inference_count = 0
    escalation_attempts = 0
    quality_attempts = 1 if np.any(eligible) else 0
    adaptive_route = (
        adaptive_scope.mode
        if adaptive_scope is not None
        else ("legacy-full-page" if np.any(eligible) else "none")
    )
    circuit_breaker = NeuralCircuitBreaker()
    clean_stage_started = perf_counter()
    if full_lama is not None and np.any(eligible) and circuit_breaker.can_execute():
        _progress(progress_callback, JobStage.CLEANING, 0, total)
        stage_started = perf_counter()
        try:
            if not adaptive_roi_enabled and hasattr(full_lama, "clean_full_image"):
                scoped_clean = full_lama.clean_full_image(image_rgb, eligible)
                lama_inference_count = 1
                adaptive_route = "legacy-full-page"
            elif adaptive_roi_enabled and adaptive_scope.mode == "roi":
                scoped_clean = image_rgb.copy()
                clean_roi = getattr(full_lama, "clean_roi", None)
                for cluster in adaptive_scope.clusters:
                    active = cluster_mask(eligible, cluster)
                    if not np.any(active):
                        continue
                    if callable(clean_roi):
                        scoped_clean = clean_roi(scoped_clean, active, cluster.rect)
                    else:
                        region = next(
                            item for item in refined.regions if item.id in cluster.region_ids
                        )
                        scoped_clean = full_lama.clean(scoped_clean, active, region)
                    lama_inference_count += 1
            elif adaptive_scope.mode != "none" and hasattr(full_lama, "clean_full_image"):
                scoped_clean = full_lama.clean_full_image(image_rgb, eligible)
                lama_inference_count = 1
            circuit_breaker.record_success()
        except Exception as exc:
            circuit_breaker.record_failure(exc)
            LOGGER.warning("Global LaMa inpainting pass failed (%s); tripped circuit breaker", exc)
            scoped_clean = None
        clean_ms += _elapsed_ms(stage_started)

    for index, region in enumerate(refined.regions):
        _progress(progress_callback, JobStage.CLEANING, index, total)
        if (perf_counter() - clean_stage_started) > self.stage_timeouts.clean_seconds:
            circuit_breaker.trip(f"Clean stage timeout ({self.stage_timeouts.clean_seconds}s)")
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
            continue
        cleaner = self.cleaners.get(route.route.value)
        if route.preferred_cleaner and route.preferred_cleaner in self.cleaners:
            cleaner = self.cleaners[route.preferred_cleaner]
        if cleaner is None:
            raise RuntimeError(f"no cleaner configured for {route.route.value}")

        stage_started = perf_counter()
        if scoped_clean is not None:
            repaired = scoped_clean
        else:
            neural_cleaner = cleaner is full_lama or cleaner is self.cleaners.get("aot")
            is_neural = route.route in (CleanerRoute.ARTWORK, CleanerRoute.GRADIENT) and neural_cleaner
            if is_neural and not circuit_breaker.can_execute():
                cleaner = self.cleaners.get("flat", cleaner)
            try:
                repaired = cleaner.clean(clean_image, region_mask, region)
                if is_neural:
                    circuit_breaker.record_success()
            except Exception as exc:
                if is_neural:
                    circuit_breaker.record_failure(exc)
                    flat_cleaner = self.cleaners.get("flat")
                    if flat_cleaner and flat_cleaner is not cleaner:
                        repaired = flat_cleaner.clean(clean_image, region_mask, region)
                    else:
                        raise
                else:
                    raise
        feather = 0 if cleaning_mode is CleaningMode.ALL_TEXT else _feather_radius_for_route(route.route)
        candidate, support = compose(clean_image, repaired, region_mask, feather_radius=feather)
        _restore_protected(
            image_rgb,
            candidate,
            support,
            protection.protected_mask,
        )
        clean_ms += _elapsed_ms(stage_started)
        stage_started = perf_counter()
        damage = verify_damage(clean_image, candidate, support)
        verify_ms += _elapsed_ms(stage_started)
        if damage.accepted or cleaning_mode is CleaningMode.ALL_TEXT:
            clean_image = candidate
        items.append(
            _BatchItem(
                region=region,
                mask=region_mask,
                route=route.route,
                confidence=route.confidence,
                cleaner=cleaner,
                support=support,
                damage_score=damage.damage_score,
                damage_accepted=damage.accepted,
                eligibility=eligibility,
            ),
        )

    _progress(progress_callback, JobStage.VERIFYING, 0, total)
    verify_stage_started = perf_counter()
    stage_started = perf_counter()
    score_items = [
        (item.region, item.mask)
        for item in items
        if item.damage_accepted or cleaning_mode is CleaningMode.ALL_TEXT
    ]
    residual_scores = score_many(clean_image, score_items)
    verify_ms += _elapsed_ms(stage_started)

    records: list[RegionRecord] = []
    for index, item in enumerate(items):
        residual = residual_scores.get(item.region.id, 0.0)
        damage_score = item.damage_score
        accepted = item.damage_accepted and residual <= 0.18
        if (
            item.damage_accepted
            and residual > 0.18
            and (
                not adaptive_roi_enabled
                or (adaptive_scope is not None and adaptive_scope.mode == "roi")
            )
        ):
            retry_base = clean_image.copy()
            retry_base[item.support > 0] = image_rgb[item.support > 0]
            # Context may expand, but writes remain inside the original
            # authorized support. Residual evidence must never authorize
            # new text-removal pixels by itself.
            retry_mask = item.mask.copy()
            retry_mask[protection.protected_mask > 0] = 0
            if refined.envelope is not None:
                retry_mask[refined.envelope == 0] = 0
            # Attempt 2 expands the selected cluster's context while
            # retaining the original authorized mask support.
            verify_timed_out = (perf_counter() - verify_stage_started) > self.stage_timeouts.verify_seconds
            if quality_attempts >= 3 or not circuit_breaker.can_execute() or verify_timed_out:
                if cleaning_mode is CleaningMode.SAFE:
                    clean_image[item.support > 0] = image_rgb[item.support > 0]
                records.append(
                    _record(
                        item.region,
                        item.route,
                        item.confidence,
                        RegionStatus.NEEDS_REVIEW,
                        residual,
                        damage_score,
                        page,
                        item.eligibility,
                        (profiles_by_region_id or {}).get(item.region.id),
                    ),
                )
                _progress(progress_callback, JobStage.VERIFYING, index + 1, total)
                continue

            stage_started = perf_counter()
            fallback_cleaner = self.cleaners.get("lama-large") or item.cleaner
            escalation_attempts += 1
            quality_attempts += 1
            if fallback_cleaner is full_lama:
                lama_inference_count += 1
            cluster = (
                next(
                    (
                        candidate
                        for candidate in adaptive_scope.clusters
                        if item.region.id in candidate.region_ids
                    ),
                    None,
                )
                if adaptive_scope is not None
                else None
            )
            expanded = (
                expanded_cluster(cluster, image_rgb.shape[1], image_rgb.shape[0])
                if cluster is not None
                else None
            )
            clean_roi = getattr(fallback_cleaner, "clean_roi", None)
            is_neural_fallback = fallback_cleaner is full_lama or fallback_cleaner is self.cleaners.get("aot")
            try:
                if expanded is not None and callable(clean_roi):
                    repaired = clean_roi(retry_base, retry_mask, expanded.rect)
                else:
                    repaired = fallback_cleaner.clean(
                        retry_base,
                        retry_mask,
                        item.region,
                    )
                if is_neural_fallback:
                    circuit_breaker.record_success()
            except Exception as exc:
                if is_neural_fallback:
                    circuit_breaker.record_failure(exc)
                    flat_cleaner = self.cleaners.get("flat")
                    if flat_cleaner:
                        repaired = flat_cleaner.clean(retry_base, retry_mask, item.region)
                    else:
                        raise
                else:
                    raise
            feather = 0 if cleaning_mode is CleaningMode.ALL_TEXT else _feather_radius_for_route(item.route)
            candidate, retry_support = compose(
                retry_base,
                repaired,
                retry_mask,
                feather_radius=feather,
            )
            _restore_protected(
                image_rgb,
                candidate,
                retry_support,
                protection.protected_mask,
            )
            clean_ms += _elapsed_ms(stage_started)
            stage_started = perf_counter()
            report = verify_region(
                retry_base,
                candidate,
                retry_mask,
                retry_support,
                item.region,
                self.residual_probe,
                evidence_envelope=refined.envelope,
                protected_edges=refined.protected_edges,
            )
            verify_ms += _elapsed_ms(stage_started)
            residual = report.residual_score
            damage_score = report.damage_score
            accepted = report.accepted
            if cleaning_mode is CleaningMode.ALL_TEXT:
                clean_image = candidate
            if accepted:
                clean_image = candidate
            else:
                can_full_lama = (
                    quality_attempts < 3
                    and circuit_breaker.can_execute()
                    and (perf_counter() - verify_stage_started) <= self.stage_timeouts.verify_seconds
                    and full_lama is not None
                    and hasattr(full_lama, "clean_full_image")
                )
                if can_full_lama:
                    # Third and final quality attempt uses full-image model context.
                    escalation_attempts += 1
                    quality_attempts += 1
                    lama_inference_count += 1
                    stage_started = perf_counter()
                    try:
                        full_repaired = full_lama.clean_full_image(retry_base, retry_mask)
                        circuit_breaker.record_success()
                    except Exception as exc:
                        circuit_breaker.record_failure(exc)
                        full_repaired = retry_base
                    feather = 0 if cleaning_mode is CleaningMode.ALL_TEXT else _feather_radius_for_route(item.route)
                    full_candidate, full_support = compose(
                        retry_base,
                        full_repaired,
                        retry_mask,
                        feather_radius=feather,
                    )
                    _restore_protected(
                        image_rgb,
                        full_candidate,
                        full_support,
                        protection.protected_mask,
                    )
                    clean_ms += _elapsed_ms(stage_started)
                    stage_started = perf_counter()
                    full_report = verify_region(
                        retry_base,
                        full_candidate,
                        retry_mask,
                        full_support,
                        item.region,
                        self.residual_probe,
                        evidence_envelope=refined.envelope,
                        protected_edges=refined.protected_edges,
                    )
                    verify_ms += _elapsed_ms(stage_started)
                    residual = full_report.residual_score
                    damage_score = full_report.damage_score
                    accepted = full_report.accepted
                    if cleaning_mode is CleaningMode.ALL_TEXT:
                        clean_image = full_candidate
                    if accepted:
                        clean_image = full_candidate
                        restore = None
                    else:
                        restore = (item.support > 0) | (retry_support > 0) | (full_support > 0)
                else:
                    restore = (item.support > 0) | (retry_support > 0)
                if restore is not None and cleaning_mode is CleaningMode.SAFE:
                    clean_image[restore] = image_rgb[restore]
        elif not accepted and item.damage_accepted and cleaning_mode is CleaningMode.SAFE:
            clean_image[item.support > 0] = image_rgb[item.support > 0]

        records.append(
            _record(
                item.region,
                item.route,
                item.confidence,
                (
                    RegionStatus.REPAIRED
                    if accepted
                    else RegionStatus.NEEDS_REVIEW
                ),
                residual,
                damage_score,
                page,
                item.eligibility,
                (profiles_by_region_id or {}).get(item.region.id),
            ),
        )
        _progress(progress_callback, JobStage.VERIFYING, index + 1, total)

    cleaned_ids = {item.region.id for item in items}
    for region in refined.regions:
        if region.id in cleaned_ids:
            continue

        refined_region_mask = _region_mask(
            refined.mask,
            region,
            region_label_map=refined.region_label_map,
        )
        route = route_region(image_rgb, refined_region_mask, region, self.cleaners)
        records.append(
            _record(
                region,
                route.route,
                route.confidence,
                RegionStatus.PRESERVED,
                0,
                0,
                page,
                decisions[region.id],
                (profiles_by_region_id or {}).get(region.id),
            ),
        )
    # Residual sweep: run the detector over the cleaned image and inpaint
    # any text it still finds (e.g. blocks the source pass never detected).
    # Release-gated like adaptive ROI; best-effort, never fails the job.
    sweep_runs = 0
    sweep_pixels = 0
    if (
        os.getenv("SUPERK_RESIDUAL_SWEEP") == "1"
        and full_lama is not None
        and hasattr(full_lama, "clean_full_image")
        and refined.regions
    ):
        stage_started = perf_counter()
        try:
            # Diff-based residue mask: text the cleaning pass failed to
            # remove is still pixel-identical to the source and dark. This
            # is model-independent — it works even when the CTD mask head
            # (tuned on Japanese glyphs) under-segments English text.
            # Bounded to detected-region rects (+pad) so untouched artwork
            # outside text areas is never swept.
            clean_gray = cv2.cvtColor(clean_image, cv2.COLOR_RGB2GRAY).astype(np.int16)
            source_gray = cv2.cvtColor(image_rgb, cv2.COLOR_RGB2GRAY).astype(np.int16)
            unchanged = np.abs(clean_gray - source_gray) <= 6
            region_cover = np.zeros(clean_image.shape[:2], dtype=np.uint8)
            # Only regions the main pass actually changed may authorize
            # sweep pixels. Safe mode restores NEEDS_REVIEW pixels to the
            # source, while all-text mode keeps the cleaned candidate.
            for record in records:
                cleaned = record.status is RegionStatus.REPAIRED or (
                    cleaning_mode is CleaningMode.ALL_TEXT
                    and record.status is RegionStatus.NEEDS_REVIEW
                )
                if not cleaned:
                    continue
                pad = 24
                x0 = max(0, record.rect.x - pad)
                y0 = max(0, record.rect.y - pad)
                x1 = min(clean_image.shape[1], record.rect.x + record.rect.width + pad)
                y1 = min(clean_image.shape[0], record.rect.y + record.rect.height + pad)
                region_cover[y0:y1, x0:x1] = 255
            sweep_candidate = np.where(
                unchanged
                & (source_gray < 120)
                & (region_cover > 0)
                & (protection.protected_mask == 0),
                np.uint8(255),
                np.uint8(0),
            )
            sweep_count, sweep_labels, sweep_stats, _ = cv2.connectedComponentsWithStats(
                sweep_candidate, connectivity=8
            )
            residual_mask = np.zeros_like(sweep_candidate)
            for comp_idx in range(1, sweep_count):
                area = sweep_stats[comp_idx, cv2.CC_STAT_AREA]
                if area < 40:
                    continue
                bw = sweep_stats[comp_idx, cv2.CC_STAT_WIDTH]
                bh = sweep_stats[comp_idx, cv2.CC_STAT_HEIGHT]
                aspect = max(bw, bh) / max(1, min(bw, bh))
                fill = area / (bw * bh)
                # Structural artwork (panel and ceiling lines, halftone
                # clumps) shares this zone with leftover text; sweeping it
                # fades unmasked background. Only glyph-like ink sweeps.
                if aspect >= 8 or fill < 0.25:
                    continue
                residual_mask[sweep_labels == comp_idx] = 255
            LOGGER.warning(
                "Residual sweep: candidate=%d kept=%d",
                int(np.count_nonzero(sweep_candidate)),
                int(np.count_nonzero(residual_mask)),
            )
            if np.any(residual_mask):
                sweep_runs = 1
                sweep_pixels = int(np.count_nonzero(residual_mask))
                lama_inference_count += 1
                sweep_repaired = full_lama.clean_full_image(clean_image, residual_mask)
                feather = 0 if cleaning_mode is CleaningMode.ALL_TEXT else 2
                sweep_candidate_img, sweep_support = compose(
                    clean_image,
                    sweep_repaired,
                    residual_mask,
                    feather_radius=feather,
                )
                _restore_protected(
                    image_rgb,
                    sweep_candidate_img,
                    sweep_support,
                    protection.protected_mask,
                )
                clean_image = sweep_candidate_img
        except Exception as exc:  # sweep is best-effort; never fail the job
            LOGGER.warning("Residual sweep skipped: %s", exc)
        clean_ms += _elapsed_ms(stage_started)

    record_order = {
        region.id: index for index, region in enumerate(refined.regions)
    }
    records.sort(key=lambda record: record_order[record.id])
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
            "adaptive_route": adaptive_route,
            "adaptive_roi": 1 if adaptive_roi_enabled and adaptive_scope.mode == "roi" else 0,
            "roi_cluster_count": adaptive_scope.cluster_count if adaptive_scope is not None else 0,
            "lama_inference_count": lama_inference_count,
            "escalation_attempts": escalation_attempts,
            "residual_sweep_runs": sweep_runs,
            "residual_sweep_pixels": sweep_pixels,
            "total": _elapsed_ms(started),
            },
            image_rgb,
            clean_image,
            eligible,
            protection.protected_mask,
            records,
        ),
        awaiting_review=any(
            record.status is RegionStatus.NEEDS_REVIEW
            and record.automatic_action is AutomaticAction.CLEAN
            for record in records
        ),
        cleaning_mode=cleaning_mode,
    )
