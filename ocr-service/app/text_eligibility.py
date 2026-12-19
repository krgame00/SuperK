from __future__ import annotations

from collections.abc import Callable

import cv2
import numpy as np
from pydantic import BaseModel, Field

from app.artwork_silhouette import is_non_text_artwork_region
from app.detector import RgbImage
from app.mask_refiner import BinaryMask, MaskRegion
from app.page_context import PageContext
from app.protection import ProtectionResult
from app.schemas import (
    AutomaticAction,
    PageRole,
    ProtectionReason,
    TextRole,
)

NARRATION_THRESHOLD = 0.55
SFX_THRESHOLD = 0.90
UI_LABEL_MAX_AREA_FRACTION = 0.012
UI_LABEL_MAX_HEIGHT_FRACTION = 0.08
DIALOGUE_ENCLOSURE_THRESHOLD = 0.72
STORY_BACKING_THRESHOLD = 0.55
SFX_RECTANGLE_CEILING = 0.85
SFX_FEATURE_THRESHOLD = 0.35
# Typeset dialogue strokes measure up to 0.41 irregularity on real pages
# (vertical disclaimer 0.405, hand-set balloon 0.351) while every SFX-like
# region in the measured corpus at that backing quality sits above 0.42.
BUBBLE_REGULARITY_CEILING = 0.42
BACKING_STD_NORMALIZER = 96.0
BACKING_LIGHT_THRESHOLD = 0.70
# Relaxed balloon rescue behind the strict pass: oval balloons fill ~pi/4 of
# their bounding rect (under the 1.10x area bar) and open balloons reach the
# crop edge on white panels. Measured over 11 real pages: rescued interiors
# sit at uniformity >= 0.85 while every SFX region stays <= 0.79; irregularity
# reuses BUBBLE_REGULARITY_CEILING above.
RELAXED_BALLOON_THRESHOLDS = (200, 215, 220)
RELAXED_BALLOON_MIN_COVER = 0.85
RELAXED_BALLOON_MIN_UNIFORMITY = 0.85
RELAXED_BALLOON_MIN_LIGHT = 0.70
MIN_BALLOON_INTERIOR_PIXELS = 400


class EligibilityFeatures(BaseModel):
    enclosure_score: float = Field(ge=0, le=1)
    backing_uniformity: float = Field(ge=0, le=1)
    rectangular_backing: float = Field(ge=0, le=1)
    artwork_edge_density: float = Field(ge=0, le=1)
    stroke_irregularity: float = Field(ge=0, le=1)
    margin_fraction: float = Field(ge=0, le=1)
    # Share of non-text backing pixels at near-white luminance. Balloon and
    # caption interiors are light; lettering printed on smooth fabric or art
    # can be just as uniform while sitting on any tone, so lightness is what
    # separates "replaceable bubble interior" from "backing worth keeping".
    backing_light_fraction: float = Field(default=0.0, ge=0, le=1)


class EligibilityDecision(BaseModel):
    text_role: TextRole
    confidence: float = Field(ge=0, le=1)
    action: AutomaticAction
    protection_reasons: list[ProtectionReason]
    features: EligibilityFeatures


FeatureExtractor = Callable[
    [RgbImage, BinaryMask, MaskRegion],
    EligibilityFeatures,
]


def classify_eligibility(
    image_rgb: RgbImage,
    region_mask: BinaryMask,
    region: MaskRegion,
    page: PageContext,
    protection: ProtectionResult,
    *,
    feature_extractor: FeatureExtractor | None = None,
) -> EligibilityDecision:
    extractor = feature_extractor or extract_eligibility_features
    features = extractor(image_rgb, region_mask, region)

    if _intersects(region_mask, protection.protected_mask):
        reasons = _protection_reasons(protection)
        return _preserve(TextRole.PROTECTED, 1.0, reasons, features)

    page_reason = {
        PageRole.CREDITS: ProtectionReason.CREDIT_PAGE,
    }.get(page.role)
    if page_reason is not None:
        return _preserve(
            TextRole.PROTECTED,
            page.confidence,
            [page_reason],
            features,
        )

    if _intersects(region_mask, protection.review_mask):
        reasons = _protection_reasons(
            protection,
            fallback=ProtectionReason.MARGIN_MARK,
        )
        if _looks_like_ui_label(region, image_rgb.shape, features):
            return _preserve(
                TextRole.PROTECTED,
                1.0,
                reasons,
                features,
            )
        return EligibilityDecision(
            text_role=TextRole.REVIEW,
            confidence=1.0,
            action=AutomaticAction.PRESERVE,
            protection_reasons=reasons,
            features=features,
        )

    if is_non_text_artwork_region(image_rgb, region.rect, region_mask):
        return EligibilityDecision(
            text_role=TextRole.REVIEW,
            confidence=0.0,
            action=AutomaticAction.PRESERVE,
            protection_reasons=[ProtectionReason.LOW_CONFIDENCE],
            features=features,
        )

    if features.enclosure_score >= DIALOGUE_ENCLOSURE_THRESHOLD:
        return EligibilityDecision(
            text_role=TextRole.DIALOGUE,
            confidence=features.enclosure_score,
            action=AutomaticAction.CLEAN,
            protection_reasons=[],
            features=features,
        )

    sfx_score = (
        0.40 * features.artwork_edge_density
        + 0.60 * features.stroke_irregularity
    )
    has_sfx_features = (
        features.artwork_edge_density >= SFX_FEATURE_THRESHOLD
        or features.stroke_irregularity >= SFX_FEATURE_THRESHOLD
    )
    # Plain lettering inside a speech balloon or on a light caption card:
    # uniform light backing plus regular strokes is balloon evidence, so
    # artwork edges around the text (webtoon panels place balloons against
    # dense art) must not push readable dialogue into the preserve buckets.
    # Lettering on smooth-but-not-light backing (fabric, art) keeps the
    # conservative path because its backing is worth keeping.
    bubble_like = (
        features.backing_uniformity >= STORY_BACKING_THRESHOLD
        and features.stroke_irregularity < BUBBLE_REGULARITY_CEILING
        and features.backing_light_fraction >= BACKING_LIGHT_THRESHOLD
    )

    narration_score = max(
        features.backing_uniformity,
        features.rectangular_backing,
        0.55 * features.backing_uniformity
        + 0.45 * features.rectangular_backing,
    )

    # 1. Stylized artwork lettering (sound effects, hand-drawn signs) that is
    #    not sitting on a dominant caption card. Erasing artwork is irreversible
    #    while erasing a missed caption is recoverable, so SFX evidence outranks
    #    a weak rectangle; a strong card still wins the caption branch.
    if (
        has_sfx_features
        and not bubble_like
        and features.rectangular_backing < SFX_RECTANGLE_CEILING
    ):
        return _sfx_decision(sfx_score, features)

    # 2. Bounded rectangular caption card
    if features.rectangular_backing >= STORY_BACKING_THRESHOLD:
        return _threshold_decision(
            TextRole.NARRATION,
            narration_score,
            NARRATION_THRESHOLD,
            features,
        )

    # 3. Text embedded in artwork / clothing / sound effects without caption backing
    if has_sfx_features and not bubble_like:
        return _sfx_decision(sfx_score, features)

    # 4. Borderless caption on margin or clean uniform space
    if features.backing_uniformity >= STORY_BACKING_THRESHOLD:
        return _threshold_decision(
            TextRole.NARRATION,
            narration_score,
            NARRATION_THRESHOLD,
            features,
        )

    if _looks_like_ui_label(region, image_rgb.shape, features):
        return _preserve(
            TextRole.PROTECTED,
            float(np.clip(max(narration_score, sfx_score), 0, 1)),
            [ProtectionReason.LOW_CONFIDENCE],
            features,
        )

    return EligibilityDecision(
        text_role=TextRole.REVIEW,
        confidence=float(np.clip(max(narration_score, sfx_score), 0, 1)),
        action=AutomaticAction.PRESERVE,
        protection_reasons=[ProtectionReason.LOW_CONFIDENCE],
        features=features,
    )


def extract_eligibility_features(
    image_rgb: RgbImage,
    region_mask: BinaryMask,
    region: MaskRegion,
) -> EligibilityFeatures:
    height, width = region_mask.shape
    rect = region.rect
    local_padding = max(4, region.stroke_radius * 3)
    x1 = max(0, rect.x - local_padding)
    y1 = max(0, rect.y - local_padding)
    x2 = min(width, rect.x + rect.width + local_padding)
    y2 = min(height, rect.y + rect.height + local_padding)
    gray = cv2.cvtColor(image_rgb[y1:y2, x1:x2], cv2.COLOR_RGB2GRAY)
    mask_crop = region_mask[y1:y2, x1:x2] > 0
    backing = gray[~mask_crop]
    if backing.size:
        p10, p90 = np.percentile(backing, [10, 90])
        trimmed = backing[(backing >= p10) & (backing <= p90)]
        trimmed_std = float(np.std(trimmed)) if trimmed.size else float(np.std(backing))
        std_val = min(float(np.std(backing)), trimmed_std * 1.25)
        raw_uniformity = float(np.clip(1.0 - std_val / BACKING_STD_NORMALIZER, 0, 1))
        light_fraction = float(np.count_nonzero(backing >= 220)) / backing.size
        if light_fraction >= 0.70:
            uniformity = max(raw_uniformity, min(0.95, 0.70 + 0.30 * light_fraction))
        else:
            uniformity = raw_uniformity
    else:
        uniformity = 0.0

    edges = cv2.Canny(gray, 80, 160)
    backing_edges = edges[~mask_crop] if mask_crop.any() else edges
    edge_density = min(
        1.0,
        float(np.count_nonzero(backing_edges)) / max(backing_edges.size * 0.20, 1),
    )
    shape_padding = max(
        12,
        region.stroke_radius * 3,
        round(max(rect.width, rect.height) * 0.35),
    )
    shape_x1 = max(0, rect.x - shape_padding)
    shape_y1 = max(0, rect.y - shape_padding)
    shape_x2 = min(width, rect.x + rect.width + shape_padding)
    shape_y2 = min(height, rect.y + rect.height + shape_padding)
    shape_gray = cv2.cvtColor(
        image_rgb[shape_y1:shape_y2, shape_x1:shape_x2],
        cv2.COLOR_RGB2GRAY,
    )
    enclosure, rectangle = _backing_shape_scores(
        shape_gray,
        rect_center=(
            rect.x + rect.width / 2 - shape_x1,
            rect.y + rect.height / 2 - shape_y1,
        ),
        minimum_area=rect.width * rect.height * 1.10,
    )
    closed_backing = _closed_light_backing_features(
        shape_gray,
        region_mask[shape_y1:shape_y2, shape_x1:shape_x2] > 0,
        minimum_area=rect.width * rect.height * 1.10,
    )
    if closed_backing is not None:
        enclosure, rectangle, uniformity = closed_backing
    irregularity = _stroke_irregularity(region_mask[y1:y2, x1:x2])
    margin_fraction = _margin_fraction(rect, width, height)
    light_fraction = (
        float(np.count_nonzero(backing >= 220)) / backing.size
        if backing.size
        else 0.0
    )
    return EligibilityFeatures(
        enclosure_score=enclosure,
        backing_uniformity=uniformity,
        rectangular_backing=rectangle,
        artwork_edge_density=edge_density,
        stroke_irregularity=irregularity,
        margin_fraction=margin_fraction,
        backing_light_fraction=light_fraction,
    )


def _looks_like_ui_label(
    region: MaskRegion,
    image_shape: tuple[int, ...],
    features: EligibilityFeatures,
) -> bool:
    height, width = image_shape[:2]
    rect = region.rect
    area_fraction = (rect.width * rect.height) / max(width * height, 1)
    height_fraction = rect.height / max(height, 1)
    lacks_story_backing = (
        features.enclosure_score < STORY_BACKING_THRESHOLD
        and features.backing_uniformity < STORY_BACKING_THRESHOLD
        and features.rectangular_backing < STORY_BACKING_THRESHOLD
    )
    lacks_sfx_shape = (
        features.artwork_edge_density < SFX_FEATURE_THRESHOLD
        and features.stroke_irregularity < SFX_FEATURE_THRESHOLD
    )
    return (
        area_fraction <= UI_LABEL_MAX_AREA_FRACTION
        and height_fraction <= UI_LABEL_MAX_HEIGHT_FRACTION
        and lacks_story_backing
        and lacks_sfx_shape
    )


def _threshold_decision(
    role: TextRole,
    confidence: float,
    threshold: float,
    features: EligibilityFeatures,
) -> EligibilityDecision:
    confident = confidence >= threshold
    return EligibilityDecision(
        text_role=role if confident else TextRole.REVIEW,
        confidence=confidence,
        action=AutomaticAction.CLEAN if confident else AutomaticAction.PRESERVE,
        protection_reasons=(
            [] if confident else [ProtectionReason.LOW_CONFIDENCE]
        ),
        features=features,
    )


def _sfx_decision(
    confidence: float,
    features: EligibilityFeatures,
) -> EligibilityDecision:
    if (
        confidence >= SFX_THRESHOLD
        and features.enclosure_score < 0.50
    ):
        return EligibilityDecision(
            text_role=TextRole.SFX,
            confidence=confidence,
            action=AutomaticAction.PRESERVE,
            protection_reasons=[ProtectionReason.SFX_POLICY],
            features=features,
        )
    return EligibilityDecision(
        text_role=TextRole.REVIEW,
        confidence=confidence,
        action=AutomaticAction.PRESERVE,
        protection_reasons=[ProtectionReason.LOW_CONFIDENCE],
        features=features,
    )


def _preserve(
    role: TextRole,
    confidence: float,
    reasons: list[ProtectionReason],
    features: EligibilityFeatures,
) -> EligibilityDecision:
    return EligibilityDecision(
        text_role=role,
        confidence=float(np.clip(confidence, 0, 1)),
        action=AutomaticAction.PRESERVE,
        protection_reasons=reasons,
        features=features,
    )


def _intersects(left: BinaryMask, right: BinaryMask) -> bool:
    if left.shape != right.shape:
        raise ValueError("eligibility and protection masks must have the same shape")
    if left.dtype == np.uint8 and right.dtype == np.uint8:
        return cv2.countNonZero(cv2.min(left, right)) > 0
    return bool(np.any((left > 0) & (right > 0)))


def _protection_reasons(
    protection: ProtectionResult,
    *,
    fallback: ProtectionReason = ProtectionReason.LOW_CONFIDENCE,
) -> list[ProtectionReason]:
    reasons = list(dict.fromkeys(region.reason for region in protection.regions))
    return reasons or [fallback]


def _dark_contour_scores(
    dark: np.ndarray,
    *,
    rect_center: tuple[float, float],
    minimum_area: float,
) -> tuple[float, float]:
    contours, _ = cv2.findContours(
        dark,
        cv2.RETR_EXTERNAL,
        cv2.CHAIN_APPROX_SIMPLE,
    )
    enclosure = 0.0
    rectangle = 0.0
    crop_area = dark.shape[0] * dark.shape[1]
    for contour in contours:
        area = cv2.contourArea(contour)
        if area < minimum_area:
            continue
        if cv2.pointPolygonTest(contour, rect_center, False) < 0:
            continue
        x, y, width, height = cv2.boundingRect(contour)
        if (
            (x <= 1 and x + width >= dark.shape[1] - 1 and y <= 1 and y + height >= dark.shape[0] - 1)
            or (crop_area > 0 and area / crop_area >= 0.85)
        ):
            continue
        perimeter = cv2.arcLength(contour, True)
        vertices = len(cv2.approxPolyDP(contour, 0.03 * perimeter, True))
        if vertices <= 4:
            rectangle = max(rectangle, 0.92)
        else:
            enclosure = max(enclosure, 0.90)
    return enclosure, rectangle


def _backing_shape_scores(
    gray: np.ndarray,
    *,
    rect_center: tuple[float, float],
    minimum_area: float,
) -> tuple[float, float]:
    dark = np.where(gray < 180, 255, 0).astype(np.uint8)
    enclosure, rectangle = _dark_contour_scores(
        dark,
        rect_center=rect_center,
        minimum_area=minimum_area,
    )
    if enclosure == 0.0 and rectangle == 0.0:
        # Artwork lines touching a dialogue card merge the card into a
        # window-filling blob under RETR_EXTERNAL, and the window-border skip
        # then discards it. Opening breaks the thin connections so a solid
        # card can testify for itself under the same area bar, which real
        # artwork slashes and glasses frames (measured 0.3-0.7x the text
        # rect on 638800 p12/p30) never reach.
        opened = cv2.morphologyEx(
            dark,
            cv2.MORPH_OPEN,
            np.ones((3, 3), np.uint8),
            iterations=2,
        )
        enclosure, rectangle = _dark_contour_scores(
            opened,
            rect_center=rect_center,
            minimum_area=minimum_area,
        )
    return enclosure, rectangle


def _closed_light_backing_features(
    gray: np.ndarray,
    text_mask: np.ndarray,
    *,
    minimum_area: float,
) -> tuple[float, float, float] | None:
    """Measure a bounded light balloon/caption without sampling outside its border.

    A bright area reaching the crop edge is not evidence of an enclosure in
    the strict pass; the relaxed rescue below accepts it under measured gates.
    The closed contour must contain the text mask; this cannot establish text
    identity on its own, which remains the pipeline's separate evidence gate.
    """
    text_pixels = np.count_nonzero(text_mask)
    if not text_pixels:
        return None
    contours, _ = cv2.findContours(
        (gray >= 220).astype(np.uint8) * 255,
        cv2.RETR_EXTERNAL,
        cv2.CHAIN_APPROX_SIMPLE,
    )
    for contour in sorted(contours, key=cv2.contourArea):
        if cv2.contourArea(contour) < minimum_area:
            continue
        x, y, width, height = cv2.boundingRect(contour)
        if x == 0 or y == 0 or x + width >= gray.shape[1] or y + height >= gray.shape[0]:
            continue
        interior = np.zeros_like(gray)
        cv2.drawContours(interior, [contour], -1, 255, cv2.FILLED)
        if np.count_nonzero((interior > 0) & text_mask) / text_pixels < 0.98:
            continue
        # Exclude antialiased border pixels, but retain any unmasked marks
        # inside the balloon when measuring variation.
        interior = cv2.erode(interior, np.ones((3, 3), np.uint8))
        backing = gray[(interior > 0) & ~text_mask]
        if backing.size < minimum_area * 0.25:
            continue
        uniformity = float(np.clip(1.0 - np.std(backing) / BACKING_STD_NORMALIZER, 0, 1))
        perimeter = cv2.arcLength(contour, True)
        vertices = len(cv2.approxPolyDP(contour, 0.03 * perimeter, True))
        return (0.0, 0.92, uniformity) if vertices <= 4 else (0.90, 0.0, uniformity)
    # Relaxed rescue when the strict pass finds nothing: the measured blind
    # spots (oval balloons under the 1.10x area bar, open balloons reaching
    # the crop edge) are covered by the gates documented at RELAXED_BALLOON_*.
    irregularity = _stroke_irregularity(text_mask)
    for thresh in RELAXED_BALLOON_THRESHOLDS:
        contours, _ = cv2.findContours(
            (gray >= thresh).astype(np.uint8) * 255,
            cv2.RETR_EXTERNAL,
            cv2.CHAIN_APPROX_SIMPLE,
        )
        # The tightest covering contour is the balloon, not the panel around it.
        for contour in sorted(contours, key=cv2.contourArea):
            if cv2.contourArea(contour) < RELAXED_BALLOON_MIN_COVER * text_pixels:
                continue
            interior = np.zeros_like(gray)
            cv2.drawContours(interior, [contour], -1, 255, cv2.FILLED)
            cover = np.count_nonzero((interior > 0) & text_mask) / text_pixels
            if cover < RELAXED_BALLOON_MIN_COVER:
                continue
            eroded = cv2.erode(interior, np.ones((3, 3), np.uint8))
            backing = gray[(eroded > 0) & ~text_mask]
            if backing.size < MIN_BALLOON_INTERIOR_PIXELS:
                continue
            uniformity = float(np.clip(1.0 - np.std(backing) / BACKING_STD_NORMALIZER, 0, 1))
            if uniformity < RELAXED_BALLOON_MIN_UNIFORMITY:
                continue
            if np.count_nonzero(backing >= 220) / backing.size < RELAXED_BALLOON_MIN_LIGHT:
                continue
            if irregularity > BUBBLE_REGULARITY_CEILING:
                continue
            perimeter = cv2.arcLength(contour, True)
            vertices = len(cv2.approxPolyDP(contour, 0.03 * perimeter, True))
            return (0.0, 0.92, uniformity) if vertices <= 4 else (0.90, 0.0, uniformity)
    return None


def _stroke_irregularity(region_mask: BinaryMask) -> float:
    contours, _ = cv2.findContours(
        np.where(region_mask > 0, 255, 0).astype(np.uint8),
        cv2.RETR_EXTERNAL,
        cv2.CHAIN_APPROX_SIMPLE,
    )
    if not contours:
        return 0.0
    contour = max(contours, key=cv2.contourArea)
    area = cv2.contourArea(contour)
    if area <= 0:
        return 0.0
    perimeter = cv2.arcLength(contour, True)
    compactness = perimeter * perimeter / (4 * np.pi * area)
    return float(np.clip((compactness - 1) / 4, 0, 1))


def _margin_fraction(
    rect,
    width: int,
    height: int,
) -> float:
    margin_x = width * 0.08
    margin_y = height * 0.08
    if (
        rect.x < margin_x
        or rect.y < margin_y
        or rect.x + rect.width > width - margin_x
        or rect.y + rect.height > height - margin_y
    ):
        return 1.0
    return 0.0
