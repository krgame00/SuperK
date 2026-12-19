from __future__ import annotations

from typing import Protocol

import cv2
import numpy as np
from pydantic import BaseModel, ConfigDict, Field

from app.detector import RgbImage
from app.mask_refiner import BinaryMask, MaskRegion


class ResidualProbe(Protocol):
    def score(self, cleaned_crop: RgbImage, source_mask: BinaryMask) -> float: ...


class VerificationReport(BaseModel):
    model_config = ConfigDict(arbitrary_types_allowed=True)

    residual_score: float = Field(ge=0)
    damage_score: float = Field(ge=0)
    accepted: bool
    retry_mask_radius: int | None
    residual_mask: BinaryMask | None = None


def verify_damage(
    original: RgbImage,
    cleaned: RgbImage,
    support_mask: BinaryMask,
) -> VerificationReport:
    support = support_mask > 0
    support_u8 = (
        support_mask
        if support_mask.dtype == np.uint8
        else support_mask.astype(np.uint8)
    )
    diff = cv2.absdiff(original, cleaned)
    changed_u8 = cv2.bitwise_or(
        cv2.bitwise_or(diff[:, :, 0], diff[:, :, 1]),
        diff[:, :, 2],
    )
    inv_support = cv2.compare(support_u8, 0, cv2.CMP_EQ)
    outside_u8 = cv2.bitwise_and(changed_u8, inv_support)
    outside_count = cv2.countNonZero(outside_u8)
    outside_ratio = float(outside_count) / max(outside_u8.size, 1)
    boundary_error = _boundary_gradient_error(original, cleaned, support)
    damage_score = outside_ratio + boundary_error
    accepted = outside_count == 0 and boundary_error <= 0.25
    return VerificationReport(
        residual_score=0,
        damage_score=damage_score,
        accepted=accepted,
        retry_mask_radius=None,
    )


def verify_region(
    original: RgbImage,
    cleaned: RgbImage,
    source_mask: BinaryMask,
    support_mask: BinaryMask,
    region: MaskRegion,
    residual_probe: ResidualProbe,
    evidence_envelope: BinaryMask | None = None,
    protected_edges: BinaryMask | None = None,
) -> VerificationReport:
    rect = region.rect
    crop = cleaned[
        rect.y : rect.y + rect.height,
        rect.x : rect.x + rect.width,
    ]
    crop_mask = source_mask[
        rect.y : rect.y + rect.height,
        rect.x : rect.x + rect.width,
    ]
    res_mask = np.zeros_like(source_mask)
    if hasattr(residual_probe, "score_envelope"):
        h, w = source_mask.shape[:2]
        pad = 8
        y0 = max(0, rect.y - pad)
        x0 = max(0, rect.x - pad)
        y1 = min(h, rect.y + rect.height + pad)
        x1 = min(w, rect.x + rect.width + pad)
        env_crop = (
            evidence_envelope[y0:y1, x0:x1]
            if evidence_envelope is not None
            else np.full((y1 - y0, x1 - x0), 255, dtype=np.uint8)
        )
        prot_crop = (
            protected_edges[y0:y1, x0:x1]
            if protected_edges is not None
            else np.zeros((y1 - y0, x1 - x0), dtype=np.uint8)
        )
        report = residual_probe.score_envelope(
            cleaned[y0:y1, x0:x1],
            source_mask[y0:y1, x0:x1],
            env_crop,
            prot_crop,
        )
        residual = report.residual_score
        if report.residual_mask is not None and report.residual_mask.shape == (y1 - y0, x1 - x0):
            res_mask[y0:y1, x0:x1] = report.residual_mask.copy()
    else:
        residual = residual_probe.score(crop, crop_mask)

    damage = verify_damage(original, cleaned, support_mask)
    accepted = damage.accepted and residual <= 0.18

    # Safe retry: eligible if residual text remains, but no pixels changed outside support
    outside_changed = np.any(original != cleaned, axis=2) & (support_mask == 0)
    retry = 2 if (residual > 0.18 and not np.any(outside_changed)) else None

    return VerificationReport(
        residual_score=residual,
        damage_score=damage.damage_score,
        accepted=accepted,
        retry_mask_radius=retry,
        residual_mask=res_mask if np.any(res_mask > 0) else None,
    )


def _boundary_gradient_error(
    original: RgbImage,
    cleaned: RgbImage,
    support: np.ndarray,
) -> float:
    if not np.any(support):
        return 0.0
    support_u8 = support.astype(np.uint8)
    x, y, bw, bh = cv2.boundingRect(support_u8)
    if bw == 0 or bh == 0:
        return 0.0
    h, w = support.shape[:2]
    x0, y0 = max(0, x - 2), max(0, y - 2)
    x1, y1 = min(w, x + bw + 2), min(h, y + bh + 2)
    sub_support_u8 = support_u8[y0:y1, x0:x1]
    sub_support = sub_support_u8 > 0
    outer = (
        cv2.dilate(sub_support_u8, np.ones((3, 3), np.uint8)) > 0
    ) & ~sub_support
    if not np.any(outer):
        return 0.0
    original_gray = cv2.cvtColor(original[y0:y1, x0:x1], cv2.COLOR_RGB2GRAY)
    cleaned_gray = cv2.cvtColor(cleaned[y0:y1, x0:x1], cv2.COLOR_RGB2GRAY)
    original_gradient = cv2.Laplacian(original_gray, cv2.CV_32F)
    cleaned_gradient = cv2.Laplacian(cleaned_gray, cv2.CV_32F)
    return float(
        np.mean(np.abs(cleaned_gradient[outer] - original_gradient[outer])) / 255,
    )
