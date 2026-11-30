from __future__ import annotations

import hashlib
from dataclasses import replace
from time import perf_counter
from typing import TYPE_CHECKING

import cv2
import numpy as np

from app.circuit_breaker import _ZeroResidualProbe
from app.compositor import compose
from app.mask_refiner import BinaryMask, MaskRegion
from app.page_context import PageContext
from app.protected import (
    RETRY_CLEANER_ALIASES,
    PipelineOutput,
    _elapsed_ms,
    _feather_radius_for_route,
    _has_awaiting_review,
    _region_mask,
    _restore_protected,
)
from app.protection import ProtectionResult
from app.schemas import (
    AutomaticAction,
    CleaningMode,
    ManualRegionAction,
    RegionStatus,
    TextRole,
)
from app.verifier import verify_region

if TYPE_CHECKING:
    from app.pipeline import CleaningPipeline


def retry_cleaned_region(
    self: CleaningPipeline,
    output: PipelineOutput,
    region_id: str,
    mask: BinaryMask,
    cleaner: str,
    action: ManualRegionAction = ManualRegionAction.AUTOMATIC,
    root_text_mask: np.ndarray | None = None,
) -> PipelineOutput:
    if mask.shape != output.mask.shape:
        raise ValueError("retry mask dimensions must match the image")
    try:
        record_index, record = next(
            (index, item)
            for index, item in enumerate(output.regions)
            if item.id == region_id
        )
    except StopIteration as error:
        raise ValueError(f"unknown region: {region_id}") from error

    binary_mask = np.where(mask > 0, 255, 0).astype(np.uint8)
    if action is ManualRegionAction.CONFIRM_TEXT:
        records = list(output.regions)
        records[record_index] = record.model_copy(update={
            "text_confirmed": True,
            "mask_approved": False,
            "approval_revision": None,
        })
        return replace(output, regions=records)

    points = cv2.findNonZero(binary_mask)
    if points is None:
        raise ValueError("authorized mask is empty")
    bounds = record.rect
    # The submitted mask is always clipped to the selected region: pixels
    # outside it were never authorized for removal. The editor's view of
    # the region can legitimately lag the stored one (stale result after
    # a re-clean, remap, or a raced retry), so a hard rejection here
    # bricks manual cleaning; clipping preserves the authorization
    # boundary while letting the in-region work proceed.
    normalized = np.zeros_like(binary_mask)
    ys = slice(bounds.y, bounds.y + bounds.height)
    xs = slice(bounds.x, bounds.x + bounds.width)
    normalized[ys, xs] = binary_mask[ys, xs]
    binary_mask = normalized
    points = cv2.findNonZero(binary_mask)
    if points is None:
        raise ValueError("authorized mask is empty")
    x, y, width, height = cv2.boundingRect(points)

    revision = hashlib.sha256(output.source_image.tobytes() + binary_mask.tobytes()).hexdigest()
    if action is ManualRegionAction.FORCE_CLEAN and not record.text_confirmed:
        raise ValueError("confirm text before approving its removal mask")
    if action is ManualRegionAction.AUTOMATIC:
        if not record.text_confirmed:
            raise ValueError("confirm text before cleaning this candidate")
        if record.approval_revision is None or not record.mask_approved:
            raise ValueError("removal-mask approval is required")
        if record.approval_revision != revision:
            raise ValueError("changed mask requires fresh removal-mask approval")
    working_image = output.clean_image.copy()
    eligible = output.mask.copy()
    if action is ManualRegionAction.FORCE_CLEAN:
        # Manual mask edits replace the selected region's previous
        # removal authorization. Restore pixels that the user erased from
        # the mask before applying the newly approved mask; otherwise a
        # retry would start from already-inpainted pixels.
        selected_bounds = record.rect
        ys = slice(selected_bounds.y, selected_bounds.y + selected_bounds.height)
        xs = slice(selected_bounds.x, selected_bounds.x + selected_bounds.width)
        previous_region_mask = eligible[ys, xs] > 0
        edited_region_mask = binary_mask[ys, xs] > 0
        removed_from_mask = previous_region_mask & ~edited_region_mask
        working_region = working_image[ys, xs]
        source_region = output.source_image[ys, xs]
        working_region[removed_from_mask] = source_region[removed_from_mask]
        eligible[ys, xs] = 0
        # A region whose record says PROTECTED/PRESERVED was restored
        # (กู้ภาพเดิมทั้งจุด): the user painting over it is re-erasing the
        # text, and the stale accumulated mask from earlier rounds must not
        # resurrect it.
        restored_region = (
            record.text_role is TextRole.PROTECTED
            or record.status is RegionStatus.PRESERVED
        )
        if (
            root_text_mask is not None
            and root_text_mask.shape == binary_mask.shape
            and restored_region
        ):
            # Only the text mask near the painted strokes joins, so artwork
            # the user kept stays untouched.
            near_strokes = cv2.dilate(
                binary_mask,
                cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31)),
            )
            root_ys = slice(record.rect.y, record.rect.y + record.rect.height)
            root_xs = slice(record.rect.x, record.rect.x + record.rect.width)
            root_support = (root_text_mask[root_ys, root_xs] > 0) & (
                near_strokes[root_ys, root_xs] > 0
            )
            binary_mask[root_ys, root_xs][root_support] = 255
            points = cv2.findNonZero(binary_mask)
            x, y, width, height = cv2.boundingRect(points)

    region = MaskRegion(
        id=region_id,
        rect=record.rect.model_copy(
            update={"x": x, "y": y, "width": width, "height": height},
        ),
        component_ids=(),
        stroke_radius=2,
    )
    if action is ManualRegionAction.PROTECT:
        clean_image = output.clean_image.copy()
        clean_image[binary_mask > 0] = output.source_image[binary_mask > 0]
        eligible = output.mask.copy()
        eligible[binary_mask > 0] = 0
        review = output.review_mask.copy()
        review[binary_mask > 0] = 0
        protected = np.maximum(output.protected_mask, binary_mask)
        partial_restore = (
            output.cleaning_mode is CleaningMode.ALL_TEXT
            and np.any(_region_mask(eligible, MaskRegion(region_id, record.rect, (), 2)))
        )
        updated_records = list(output.regions)
        updated_records[record_index] = record.model_copy(
            update={
                "status": record.status if partial_restore else RegionStatus.PRESERVED,
                "text_role": record.text_role if partial_restore else TextRole.PROTECTED,
                "automatic_action": record.automatic_action if partial_restore else AutomaticAction.PRESERVE,
                "text_confirmed": record.text_confirmed if partial_restore else False,
                "mask_approved": False,
                "approval_revision": None,
                "protection_reasons": (
                    record.protection_reasons
                    if partial_restore
                    else [reason for reason in record.protection_reasons if reason != "low-confidence"]
                ),
                "confidence": record.confidence if partial_restore else max(record.confidence, 0.95),
            },
        )
        return PipelineOutput(
            source_image=output.source_image,
            clean_image=clean_image,
            mask=eligible,
            review_mask=review,
            protected_mask=protected,
            regions=updated_records,
            timings_ms=dict(output.timings_ms),
            awaiting_review=_has_awaiting_review(updated_records),
            cleaning_mode=output.cleaning_mode,
        )

    if action is ManualRegionAction.AUTOMATIC and not record.approval_revision:
        page = PageContext(
            role=record.page_role,
            confidence=record.eligibility_confidence,
            features=self.page_classifier(
                output.source_image,
                [region],
            ).features,
        )
        protection = ProtectionResult(
            output.protected_mask,
            output.review_mask,
            [],
        )
        eligibility = self.eligibility_classifier(
            output.source_image,
            binary_mask,
            region,
            page,
            protection,
        )
        if eligibility.action is AutomaticAction.PRESERVE:
            updated_records = list(output.regions)
            updated_records[record_index] = record.model_copy(
                update={
                    "status": RegionStatus.PRESERVED,
                    "text_role": eligibility.text_role,
                    "eligibility_confidence": eligibility.confidence,
                    "automatic_action": eligibility.action,
                    "protection_reasons": eligibility.protection_reasons,
                },
            )
            return PipelineOutput(
                source_image=output.source_image,
                clean_image=output.clean_image.copy(),
                mask=output.mask.copy(),
                review_mask=np.maximum(output.review_mask, binary_mask),
                protected_mask=output.protected_mask.copy(),
                regions=updated_records,
                timings_ms=dict(output.timings_ms),
                awaiting_review=_has_awaiting_review(updated_records),
                cleaning_mode=output.cleaning_mode,
            )

    cleaner_key = (
        record.route.value
        if cleaner == "auto"
        else RETRY_CLEANER_ALIASES.get(cleaner)
    )
    selected = self.cleaners.get(cleaner_key or "")
    if selected is None:
        raise RuntimeError(f"cleaner is unavailable: {cleaner}")

    started = perf_counter()
    repaired = selected.clean(working_image, binary_mask, region)
    feather = (
        0
        if output.cleaning_mode is CleaningMode.ALL_TEXT
        else _feather_radius_for_route(record.route)
    )
    candidate, support = compose(
        working_image,
        repaired,
        binary_mask,
        feather_radius=feather,
    )
    if action is ManualRegionAction.AUTOMATIC:
        _restore_protected(
            output.source_image,
            candidate,
            support,
            output.protected_mask,
        )
    probe_for_retry = (
        _ZeroResidualProbe()
        if action is ManualRegionAction.FORCE_CLEAN
        else self.residual_probe
    )
    report = verify_region(
        working_image,
        candidate,
        binary_mask,
        support,
        region,
        probe_for_retry,
    )
    updated_records = list(output.regions)
    accepted = (
        report.accepted
        or action is ManualRegionAction.FORCE_CLEAN
    )
    accepted_image = (
        candidate if accepted or output.cleaning_mode is CleaningMode.ALL_TEXT else working_image.copy()
    )
    updated_records[record_index] = record.model_copy(
        update={
            "status": (
                RegionStatus.REPAIRED
                if accepted
                else RegionStatus.NEEDS_REVIEW
            ),
            "residual_score": report.residual_score,
            "text_confirmed": record.text_confirmed,
            "mask_approved": accepted,
            "approval_revision": revision if accepted else None,
            "damage_score": report.damage_score,
            "automatic_action": (
                AutomaticAction.CLEAN
                if accepted or output.cleaning_mode is CleaningMode.ALL_TEXT
                else AutomaticAction.PRESERVE
            ),
            "text_role": (
                record.text_role
                if action is ManualRegionAction.AUTOMATIC
                else TextRole.DIALOGUE
            ),
            "protection_reasons": (
                [reason for reason in record.protection_reasons if reason != "low-confidence"]
                if accepted
                else record.protection_reasons
            ),
            "confidence": max(record.confidence, 0.95) if accepted else record.confidence,
        },
    )
    timings = dict(output.timings_ms)
    timings["retry"] = _elapsed_ms(started)
    timings["total"] = timings.get("total", 0) + timings["retry"]
    eligible = np.maximum(eligible, binary_mask)
    review = output.review_mask.copy()
    review[binary_mask > 0] = 0
    protected = output.protected_mask.copy()
    if action is ManualRegionAction.FORCE_CLEAN:
        protected[binary_mask > 0] = 0
    return PipelineOutput(
        source_image=output.source_image,
        clean_image=accepted_image,
        mask=eligible,
        review_mask=review,
        protected_mask=protected,
        regions=updated_records,
        timings_ms=timings,
        awaiting_review=_has_awaiting_review(updated_records),
        cleaning_mode=output.cleaning_mode,
    )
