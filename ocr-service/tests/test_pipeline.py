import numpy as np
import pytest

from app.api import RETRY_CLEANERS
from app.detector import DetectedBlock, DetectionResult, LetterboxTransform
from app.mask_refiner import MaskRegion, RefinedMask
from app.page_context import PageContext, PageFeatures
from app.pipeline import RETRY_CLEANER_ALIASES, CleaningPipeline, PipelineOutput
from app.protection import ProtectionResult
from app.schemas import (
    AutomaticAction,
    ManualRegionAction,
    PageRole,
    PixelRect,
    ProtectionReason,
    RegionRecord,
    RegionStatus,
    TextRole,
)
from app.text_eligibility import (
    EligibilityDecision,
    EligibilityFeatures,
    classify_eligibility,
)


class NoTextDetector:
    def detect(self, image: np.ndarray) -> DetectionResult:
        height, width = image.shape[:2]
        return DetectionResult(
            np.zeros((height, width), np.float32),
            [],
            LetterboxTransform(width, height, max(width, height), 1, 0, 0),
        )


def _comic_page(*_args) -> PageContext:
    return PageContext(
        role=PageRole.COMIC,
        confidence=0.95,
        features=PageFeatures(0.1, 0.1, 0.1, 0.1, 0),
    )


def _empty_protection(image, _page, _regions) -> ProtectionResult:
    empty = np.zeros(image.shape[:2], np.uint8)
    return ProtectionResult(empty.copy(), empty.copy(), [])


def _clean_decision(*_args) -> EligibilityDecision:
    return EligibilityDecision(
        text_role=TextRole.DIALOGUE,
        confidence=0.95,
        action=AutomaticAction.CLEAN,
        protection_reasons=[],
        features=EligibilityFeatures(
            enclosure_score=0.95,
            backing_uniformity=0,
            rectangular_backing=0,
            artwork_edge_density=0,
            stroke_irregularity=0,
            margin_fraction=0,
        ),
    )


class SolidCleaner:
    def __init__(self, value: int) -> None:
        self.value = value

    def clean(self, image, active_mask, _region):
        result = image.copy()
        result[active_mask > 0] = self.value
        return result


@pytest.mark.parametrize("batched", [False, True])
@pytest.mark.parametrize("role", [TextRole.REVIEW, TextRole.PROTECTED, TextRole.SFX])
@pytest.mark.parametrize("trusted", [False, True])
def test_all_text_cleans_bounded_candidates_despite_policy_and_failed_quality(batched, role, trusted):
    source = np.full((32, 32, 3), 100, np.uint8)
    source[10:13, 10:13] = [200, 10, 40]  # Colored text over a borderless backing.
    mask = np.zeros((32, 32), np.uint8)
    mask[10:13, 10:13] = 255
    region = MaskRegion("candidate", PixelRect(x=8, y=8, width=12, height=12), (1,), 2,
                        text_supported=trusted)

    class Probe:
        def score(self, *_args):
            return 0.9

    class BatchProbe(Probe):
        def score_many(self, _image, items):
            return {item.id: 0.9 for item, _mask in items}

    def decision(*args):
        return _clean_decision().model_copy(update={"text_role": role, "action": AutomaticAction.PRESERVE})

    pipeline = CleaningPipeline(
        detector=NoTextDetector(),
        refiner=lambda *_args: RefinedMask(mask, [region], np.zeros_like(mask)),
        cleaners={route: SolidCleaner(220) for route in ("flat", "gradient", "artwork")},
        page_classifier=_comic_page,
        protection_detector=lambda *_args: ProtectionResult(mask.copy(), mask.copy(), []),
        eligibility_classifier=decision,
        residual_probe=BatchProbe() if batched else Probe(),
    )
    safe = pipeline.run(source)
    assert np.array_equal(safe.clean_image, source)
    output = pipeline.run(source, cleaning_mode="all-text")
    assert np.all(output.clean_image[mask > 0] == 220)
    assert np.array_equal(output.clean_image[mask == 0], source[mask == 0])
    assert np.array_equal(output.source_image, source)
    assert np.array_equal(output.mask, mask)
    assert output.regions[0].status is RegionStatus.NEEDS_REVIEW
    assert output.regions[0].automatic_action is AutomaticAction.CLEAN
    assert output.awaiting_review
    assert output.cleaning_mode == "all-text"
    assert output.regions[0].text_role is not TextRole.PROTECTED


def test_all_text_manual_protect_restores_original_pixels_and_keeps_mode():
    from dataclasses import replace

    from app.schemas import CleaningMode

    output = replace(_single_region_output(clean_value=220), cleaning_mode=CleaningMode.ALL_TEXT)
    mask = np.zeros(output.mask.shape, np.uint8)
    mask[10:13, 10:13] = 255
    pipeline = CleaningPipeline(detector=NoTextDetector(), cleaners={})
    restored = pipeline.retry_region(output, "region-1", mask, "flat", ManualRegionAction.PROTECT)
    assert np.array_equal(restored.clean_image[mask > 0], output.source_image[mask > 0])
    assert np.array_equal(restored.clean_image[mask == 0], output.clean_image[mask == 0])
    assert restored.regions[0].text_role is TextRole.PROTECTED
    assert restored.cleaning_mode is CleaningMode.ALL_TEXT


def test_all_text_partial_restore_keeps_dialogue_eligible_until_whole_mask_is_protected():
    from dataclasses import replace

    from app.schemas import CleaningMode

    output = _single_region_output(clean_value=220)
    glyphs = np.zeros(output.mask.shape, np.uint8)
    glyphs[10:16, 10:16] = 255
    record = output.regions[0].model_copy(update={
        "status": RegionStatus.REPAIRED, "text_role": TextRole.DIALOGUE,
        "automatic_action": AutomaticAction.CLEAN, "text_confirmed": True, "mask_approved": True,
    })
    output = replace(output, mask=glyphs, regions=[record], cleaning_mode=CleaningMode.ALL_TEXT)
    restore = np.zeros_like(glyphs)
    restore[10:12, 10:16] = 255
    pipeline = CleaningPipeline(detector=NoTextDetector(), cleaners={})
    partial = pipeline.retry_region(output, "region-1", restore, "flat", ManualRegionAction.PROTECT)
    assert partial.regions[0].text_role is TextRole.DIALOGUE
    assert partial.regions[0].automatic_action is AutomaticAction.CLEAN
    assert np.array_equal(partial.clean_image[restore > 0], output.source_image[restore > 0])
    assert np.all(partial.mask[12:16, 10:16] == 255)
    assert np.all(partial.protected_mask[restore > 0] == 255)
    assert not partial.regions[0].mask_approved
    full = pipeline.retry_region(partial, "region-1", glyphs, "flat", ManualRegionAction.PROTECT)
    assert full.regions[0].text_role is TextRole.PROTECTED
    assert full.regions[0].automatic_action is AutomaticAction.PRESERVE
    assert not np.any(full.mask)


def test_all_text_automatic_retry_keeps_failed_candidate_and_review_flag():
    import hashlib
    from dataclasses import replace

    from app.schemas import CleaningMode

    output = replace(_single_region_output(source_value=0, clean_value=0), cleaning_mode=CleaningMode.ALL_TEXT)
    mask = np.zeros(output.mask.shape, np.uint8)
    mask[10:13, 10:13] = 255
    revision = hashlib.sha256(output.source_image.tobytes() + mask.tobytes()).hexdigest()
    record = output.regions[0].model_copy(update={
        "text_confirmed": True, "mask_approved": True, "approval_revision": revision,
        "text_role": TextRole.DIALOGUE, "automatic_action": AutomaticAction.CLEAN,
    })
    output = replace(output, regions=[record])
    pipeline = CleaningPipeline(detector=NoTextDetector(), cleaners={"flat": SolidCleaner(255)})
    retried = pipeline.retry_region(output, "region-1", mask, "flat", ManualRegionAction.AUTOMATIC)
    assert np.all(retried.clean_image[mask > 0] == 255)
    assert np.array_equal(retried.clean_image[mask == 0], output.source_image[mask == 0])
    assert retried.regions[0].status is RegionStatus.NEEDS_REVIEW
    assert retried.regions[0].automatic_action is AutomaticAction.CLEAN
    assert retried.awaiting_review


def test_all_text_no_detection_retains_source_and_reports_empty_regions():
    source = np.full((32, 32, 3), 100, np.uint8)
    output = CleaningPipeline(detector=NoTextDetector(), cleaners={}).run(source, cleaning_mode="all-text")
    assert np.array_equal(output.clean_image, source)
    assert output.regions == []
    assert not np.any(output.mask)
    assert output.cleaning_mode == "all-text"


def _single_region_output(
    *,
    source_value: int = 100,
    clean_value: int = 100,
) -> PipelineOutput:
    source = np.full((32, 32, 3), source_value, np.uint8)
    clean = np.full_like(source, clean_value)
    empty = np.zeros((32, 32), np.uint8)
    return PipelineOutput(
        source_image=source,
        clean_image=clean,
        mask=empty.copy(),
        review_mask=empty.copy(),
        protected_mask=empty.copy(),
        regions=[
            RegionRecord(
                id="region-1",
                rect=PixelRect(x=8, y=8, width=12, height=12),
                route="flat",
                confidence=0.9,
                status=RegionStatus.PRESERVED,
                residual_score=0,
                damage_score=0,
                page_role=PageRole.COMIC,
                text_role=TextRole.REVIEW,
                eligibility_confidence=0.6,
                automatic_action=AutomaticAction.PRESERVE,
                protection_reasons=[],
            ),
        ],
        timings_ms={"total": 1},
    )


def test_pipeline_never_changes_protected_pixels() -> None:
    source = np.random.default_rng(20260728).integers(
        0,
        256,
        (32, 32, 3),
        dtype=np.uint8,
    )
    refined_mask = np.zeros((32, 32), np.uint8)
    refined_mask[8:24, 8:24] = 255
    protected = np.zeros_like(refined_mask)
    protected[12:20, 12:20] = 255
    region = MaskRegion(
        id="region-1",
        rect=PixelRect(x=8, y=8, width=16, height=16),
        component_ids=(1,),
        stroke_radius=2,
    )

    def protection_detector(_image, _page, _regions):
        return ProtectionResult(protected, np.zeros_like(protected), [])

    pipeline = CleaningPipeline(
        detector=NoTextDetector(),
        refiner=lambda _source, _detection: RefinedMask(
            refined_mask,
            [region],
            np.zeros_like(refined_mask),
        ),
        cleaners={
            "flat": SolidCleaner(0),
            "gradient": SolidCleaner(0),
            "artwork": SolidCleaner(0),
        },
        page_classifier=_comic_page,
        protection_detector=protection_detector,
        eligibility_classifier=_clean_decision,
    )

    output = pipeline.run(source)
    support = protected > 0

    assert np.array_equal(output.clean_image[support], source[support])
    assert not np.any(output.mask[support])


def test_policy_preserved_sfx_is_not_sent_to_cleaner() -> None:
    mask = np.zeros((32, 32), np.uint8)
    mask[8:16, 8:16] = 255
    region = MaskRegion(
        id="sfx-1",
        rect=PixelRect(x=8, y=8, width=8, height=8),
        component_ids=(1,),
        stroke_radius=2,
    )

    def sfx_decision(*_args) -> EligibilityDecision:
        return EligibilityDecision(
            text_role=TextRole.SFX,
            confidence=0.95,
            action=AutomaticAction.PRESERVE,
            protection_reasons=[ProtectionReason.SFX_POLICY],
            features=EligibilityFeatures(
                enclosure_score=0,
                backing_uniformity=0,
                rectangular_backing=0,
                artwork_edge_density=0.95,
                stroke_irregularity=0.95,
                margin_fraction=0,
            ),
        )

    class FailingCleaner:
        def clean(self, *_args):
            raise AssertionError("policy-preserved SFX reached cleaner")

    failing_cleaner = FailingCleaner()
    pipeline = CleaningPipeline(
        detector=NoTextDetector(),
        refiner=lambda _source, _detection: RefinedMask(
            mask,
            [region],
            np.zeros_like(mask),
        ),
        cleaners={
            "flat": failing_cleaner,
            "gradient": failing_cleaner,
            "artwork": failing_cleaner,
        },
        page_classifier=_comic_page,
        protection_detector=_empty_protection,
        eligibility_classifier=sfx_decision,
    )
    source = np.full((32, 32, 3), 100, np.uint8)
    output = pipeline.run(source)

    assert np.array_equal(output.clean_image, source)
    assert not np.any(output.mask)
    assert np.array_equal(output.review_mask, mask)
    assert output.regions[0].status is RegionStatus.PRESERVED
    assert output.regions[0].text_role is TextRole.SFX
    assert output.regions[0].automatic_action is AutomaticAction.PRESERVE


def test_policy_preserved_sfx_review_mask_supports_manual_confirm_and_force_clean() -> None:
    mask = np.zeros((32, 32), np.uint8)
    mask[8:16, 8:16] = 255
    region = MaskRegion(
        id="sfx-1",
        rect=PixelRect(x=8, y=8, width=8, height=8),
        component_ids=(1,),
        stroke_radius=2,
    )

    def sfx_decision(*_args) -> EligibilityDecision:
        return EligibilityDecision(
            text_role=TextRole.SFX,
            confidence=0.95,
            action=AutomaticAction.PRESERVE,
            protection_reasons=[ProtectionReason.SFX_POLICY],
            features=EligibilityFeatures(
                enclosure_score=0,
                backing_uniformity=0,
                rectangular_backing=0,
                artwork_edge_density=0.95,
                stroke_irregularity=0.95,
                margin_fraction=0,
            ),
        )

    pipeline = CleaningPipeline(
        detector=NoTextDetector(),
        refiner=lambda _source, _detection: RefinedMask(
            mask,
            [region],
            np.zeros_like(mask),
        ),
        cleaners={route: SolidCleaner(220) for route in ("flat", "gradient", "artwork")},
        page_classifier=_comic_page,
        protection_detector=_empty_protection,
        eligibility_classifier=sfx_decision,
    )
    source = np.full((32, 32, 3), 100, np.uint8)
    output = pipeline.run(source)

    assert np.array_equal(output.clean_image, source)
    assert not np.any(output.mask)
    assert np.array_equal(output.review_mask, mask)

    confirmed = pipeline.retry_region(
        output,
        "sfx-1",
        output.review_mask,
        "flat",
        ManualRegionAction.CONFIRM_TEXT,
    )
    forced = pipeline.retry_region(
        confirmed,
        "sfx-1",
        output.review_mask,
        "flat",
        ManualRegionAction.FORCE_CLEAN,
    )

    assert np.all(forced.clean_image[mask > 0] == 220)
    assert np.array_equal(forced.clean_image[mask == 0], source[mask == 0])
    assert not np.any(forced.review_mask[mask > 0])
    assert np.array_equal(forced.mask, mask)
    assert forced.regions[0].status is RegionStatus.REPAIRED
    assert forced.regions[0].text_role is TextRole.DIALOGUE
    assert forced.regions[0].automatic_action is AutomaticAction.CLEAN


def test_safe_mode_cleans_closed_bubble_inside_concave_sfx_bbox() -> None:
    from app.detector import DetectionResult, LetterboxTransform
    from app.mask_refiner import refine_mask

    source = np.full((300, 300, 3), 240, np.uint8)
    prob = np.zeros((300, 300), np.float32)
    source[117:233, 127:223] = 20
    source[120:230, 130:220] = 250
    for gx, gy in [(148, 138), (178, 138), (148, 174), (178, 174)]:
        source[gy : gy + 22, gx : gx + 18] = 15
        prob[gy : gy + 22, gx : gx + 18] = 0.90
    source[70:255, 60:95] = 20
    source[70:98, 60:255] = 20
    prob[70:255, 60:95] = 0.90
    prob[70:98, 60:255] = 0.90

    class StaticDetector:
        def detect(self, _image):
            return DetectionResult(
                mask_probability=prob,
                blocks=[],
                scale=LetterboxTransform(300, 300, 300, 1.0, 0, 0),
            )

    def role_by_location(_image, _mask, region, _page, _prot):
        if region.rect.x >= 120 and region.rect.y >= 110:
            return _clean_decision()
        return EligibilityDecision(
            text_role=TextRole.SFX,
            confidence=0.95,
            action=AutomaticAction.PRESERVE,
            protection_reasons=[ProtectionReason.SFX_POLICY],
            features=EligibilityFeatures(
                enclosure_score=0,
                backing_uniformity=0,
                rectangular_backing=0,
                artwork_edge_density=0.95,
                stroke_irregularity=0.95,
                margin_fraction=0,
            ),
        )

    pipeline = CleaningPipeline(
        detector=StaticDetector(),
        refiner=refine_mask,
        cleaners={route: SolidCleaner(250) for route in ("flat", "gradient", "artwork")},
        page_classifier=_comic_page,
        protection_detector=_empty_protection,
        eligibility_classifier=role_by_location,
    )
    output = pipeline.run(source)

    bubble = next(r for r in output.regions if r.text_role is TextRole.DIALOGUE)
    sfx = next(r for r in output.regions if r.text_role is TextRole.SFX)
    assert bubble.automatic_action is AutomaticAction.CLEAN
    assert sfx.automatic_action is AutomaticAction.PRESERVE
    # Bubble pixels must remain in eligible mask and be cleaned even inside SFX bbox.
    assert np.any(output.mask[138:160, 148:166] > 0)
    assert not np.any(output.review_mask[138:160, 148:166] > 0)
    assert np.all(output.clean_image[138:160, 148:166] == 250)
    # SFX pixels stay preserved with their proposal in review_mask.
    assert not np.any(output.mask[72:96, 62:92] > 0)
    assert np.any(output.review_mask[72:96, 62:92] > 0)
    assert np.array_equal(output.clean_image[72:96, 62:92], source[72:96, 62:92])


def test_force_clean_is_the_only_action_that_can_override_review() -> None:
    output = _single_region_output()
    user_mask = np.zeros((32, 32), np.uint8)
    user_mask[10:14, 10:14] = 255
    pipeline = CleaningPipeline(
        detector=NoTextDetector(),
        cleaners={"flat": SolidCleaner(0), "aot": SolidCleaner(0)},
        page_classifier=_comic_page,
        protection_detector=_empty_protection,
        eligibility_classifier=_clean_decision,
    )

    confirmed = pipeline.retry_region(output, "region-1", user_mask, "aot", ManualRegionAction.CONFIRM_TEXT)
    forced = pipeline.retry_region(
        confirmed,
        "region-1",
        user_mask,
        "aot",
        ManualRegionAction.FORCE_CLEAN,
    )

    assert forced.regions[0].automatic_action is AutomaticAction.CLEAN
    assert np.all(forced.clean_image[user_mask > 0] == 0)
    assert np.array_equal(
        forced.clean_image[user_mask == 0],
        output.clean_image[user_mask == 0],
    )


def test_protect_restores_source_pixels() -> None:
    output = _single_region_output(clean_value=0)
    user_mask = np.zeros((32, 32), np.uint8)
    user_mask[10:14, 10:14] = 255
    pipeline = CleaningPipeline(
        detector=NoTextDetector(),
        cleaners={},
        page_classifier=_comic_page,
        protection_detector=_empty_protection,
        eligibility_classifier=_clean_decision,
    )

    protected = pipeline.retry_region(
        output,
        "region-1",
        user_mask,
        "auto",
        ManualRegionAction.PROTECT,
    )
    support = user_mask > 0

    assert np.array_equal(
        protected.clean_image[support],
        protected.source_image[support],
    )
    assert np.all(protected.protected_mask[support] == 255)
    assert not np.any(protected.mask[support])


def test_retry_supports_every_cleaner_advertised_by_the_retry_api() -> None:
    output = _single_region_output()
    user_mask = np.zeros((32, 32), np.uint8)
    user_mask[10:14, 10:14] = 255
    cleaners_by_key = {
        "flat": SolidCleaner(1),
        "gradient": SolidCleaner(2),
        "artwork": SolidCleaner(3),
        "lama-large": SolidCleaner(4),
        "anime-lama": SolidCleaner(5),
        "aot": SolidCleaner(6),
    }
    pipeline = CleaningPipeline(
        detector=NoTextDetector(),
        cleaners=cleaners_by_key,
        page_classifier=_comic_page,
        protection_detector=_empty_protection,
        eligibility_classifier=_clean_decision,
    )

    confirmed = pipeline.retry_region(
        output,
        "region-1",
        user_mask,
        "aot",
        ManualRegionAction.CONFIRM_TEXT,
    )

    # Every cleaner name the retry API advertises must reach a real cleaner.
    # The advertised set is derived from RETRY_CLEANER_ALIASES, so a cleaner
    # added without a working alias fails here (the "auto" route resolves to
    # the record's own route).
    for cleaner in sorted(RETRY_CLEANERS):
        cleaner_key = (
            "flat" if cleaner == "auto" else RETRY_CLEANER_ALIASES[cleaner]
        )
        expected = cleaners_by_key[cleaner_key].value
        cleaned = pipeline.retry_region(
            confirmed,
            "region-1",
            user_mask,
            cleaner,
            ManualRegionAction.FORCE_CLEAN,
        )
        assert np.all(cleaned.clean_image[user_mask > 0] == expected), cleaner


def test_retry_with_unavailable_cleaner_reports_availability() -> None:
    output = _single_region_output()
    user_mask = np.zeros((32, 32), np.uint8)
    user_mask[10:14, 10:14] = 255
    pipeline = CleaningPipeline(
        detector=NoTextDetector(),
        cleaners={"flat": SolidCleaner(1)},
        page_classifier=_comic_page,
        protection_detector=_empty_protection,
        eligibility_classifier=_clean_decision,
    )

    confirmed = pipeline.retry_region(
        output,
        "region-1",
        user_mask,
        "aot",
        ManualRegionAction.CONFIRM_TEXT,
    )

    with pytest.raises(RuntimeError, match="cleaner is unavailable: aot"):
        pipeline.retry_region(
            confirmed,
            "region-1",
            user_mask,
            "aot",
            ManualRegionAction.FORCE_CLEAN,
        )


def test_text_free_pipeline_is_pixel_identical() -> None:
    image = np.arange(32 * 32 * 3, dtype=np.uint8).reshape(32, 32, 3)
    pipeline = CleaningPipeline(
        detector=NoTextDetector(),
        refiner=lambda source, detection: RefinedMask(
            np.zeros(source.shape[:2], np.uint8),
            [],
            np.zeros(source.shape[:2], np.uint8),
        ),
        cleaners={},
    )
    output = pipeline.run(image)
    assert np.array_equal(output.clean_image, image)
    assert output.mask.sum() == 0
    assert output.regions == []
    assert output.timings_ms["no_mask_pixel_identity"] == 1
    assert output.timings_ms["changed_pixels_outside_support"] == 0


def test_pipeline_retries_once_then_restores_failed_region() -> None:
    mask = np.zeros((32, 32), np.uint8)
    mask[10:20, 12:18] = 255
    region = MaskRegion(
        id="region-1",
        rect=PixelRect(x=8, y=8, width=14, height=14),
        component_ids=(1,),
        stroke_radius=2,
    )

    class Detector(NoTextDetector):
        def detect(self, image: np.ndarray) -> DetectionResult:
            return DetectionResult(
                mask.astype(np.float32) / 255,
                [],
                LetterboxTransform(32, 32, 32, 1, 0, 0),
            )

    class Cleaner:
        calls = 0

        def clean(
            self,
            image: np.ndarray,
            active_mask: np.ndarray,
            _region: MaskRegion,
        ) -> np.ndarray:
            self.calls += 1
            result = image.copy()
            result[active_mask > 0] = 1
            return result

    class Probe:
        def score(self, _crop: np.ndarray, _mask: np.ndarray) -> float:
            return 0.5

    cleaner = Cleaner()
    image = np.zeros((32, 32, 3), np.uint8)
    pipeline = CleaningPipeline(
        detector=Detector(),
        refiner=lambda _source, _detection: RefinedMask(
            mask,
            [region],
            np.zeros_like(mask),
        ),
        cleaners={"flat": cleaner},
        residual_probe=Probe(),
        page_classifier=_comic_page,
        protection_detector=_empty_protection,
        eligibility_classifier=_clean_decision,
    )
    output = pipeline.run(image)
    assert cleaner.calls == 2
    assert np.array_equal(output.clean_image, image)
    assert output.regions[0].status is RegionStatus.NEEDS_REVIEW


def test_pipeline_batches_initial_residual_detection_across_regions() -> None:
    mask = np.zeros((32, 32), np.uint8)
    mask[4:8, 4:8] = 255
    mask[20:24, 20:24] = 255
    regions = [
        MaskRegion(
            id="region-1",
            rect=PixelRect(x=2, y=2, width=8, height=8),
            component_ids=(1,),
            stroke_radius=2,
        ),
        MaskRegion(
            id="region-2",
            rect=PixelRect(x=18, y=18, width=8, height=8),
            component_ids=(2,),
            stroke_radius=2,
        ),
    ]

    class Cleaner:
        def clean(self, image, active_mask, _region):
            result = image.copy()
            result[active_mask > 0] = 255
            return result

    class BatchProbe:
        batch_calls = 0
        single_calls = 0

        def score(self, _crop, _mask):
            self.single_calls += 1
            return 0.0

        def score_many(self, _image, items):
            self.batch_calls += 1
            return {region.id: 0.0 for region, _mask in items}

    probe = BatchProbe()
    pipeline = CleaningPipeline(
        detector=NoTextDetector(),
        refiner=lambda _source, _detection: RefinedMask(
            mask,
            regions,
            np.zeros_like(mask),
        ),
        cleaners={"flat": Cleaner()},
        residual_probe=probe,
        page_classifier=_comic_page,
        protection_detector=_empty_protection,
        eligibility_classifier=_clean_decision,
    )
    output = pipeline.run(np.zeros((32, 32, 3), np.uint8))
    assert len(output.regions) == 2
    assert probe.batch_calls == 1
    assert probe.single_calls == 0


def test_batched_pipeline_retries_residual_region_without_adaptive_roi(monkeypatch) -> None:
    monkeypatch.delenv("SUPERK_ENABLE_ADAPTIVE_ROI_V2", raising=False)
    mask = np.zeros((32, 32), np.uint8)
    mask[10:20, 12:18] = 255
    region = MaskRegion(
        id="region-1",
        rect=PixelRect(x=8, y=8, width=14, height=14),
        component_ids=(1,),
        stroke_radius=2,
    )

    class Detector(NoTextDetector):
        def detect(self, image: np.ndarray) -> DetectionResult:
            return DetectionResult(
                mask.astype(np.float32) / 255,
                [],
                LetterboxTransform(32, 32, 32, 1, 0, 0),
            )

    class Cleaner:
        calls = 0

        def clean(self, image, active_mask, _region):
            self.calls += 1
            result = image.copy()
            result[active_mask > 0] = 1
            return result

    class BatchProbe:
        def score(self, _image, _mask):
            return 0.5

        def score_many(self, _image, items):
            return {item.id: 0.5 for item, _mask in items}

    cleaner = Cleaner()
    pipeline = CleaningPipeline(
        detector=Detector(),
        refiner=lambda _source, _detection: RefinedMask(mask, [region], np.zeros_like(mask)),
        cleaners={"flat": cleaner},
        residual_probe=BatchProbe(),
        page_classifier=_comic_page,
        protection_detector=_empty_protection,
        eligibility_classifier=_clean_decision,
    )

    output = pipeline.run(np.zeros((32, 32, 3), np.uint8))

    assert cleaner.calls == 2
    assert output.regions[0].status is RegionStatus.NEEDS_REVIEW


def test_ui_page_story_region_is_sent_to_cleaner() -> None:
    source = np.full((32, 32, 3), 100, np.uint8)
    mask = np.zeros((32, 32), np.uint8)
    mask[8:16, 8:16] = 255
    region = MaskRegion(
        id="ui-1",
        rect=PixelRect(x=8, y=8, width=8, height=8),
        component_ids=(1,),
        stroke_radius=2,
    )

    def ui_page(*_args) -> PageContext:
        return PageContext(
            role=PageRole.UI,
            confidence=0.95,
            features=PageFeatures(0.1, 0.1, 0.1, 0.9, 0),
        )

    pipeline = CleaningPipeline(
        detector=NoTextDetector(),
        refiner=lambda _source, _detection: RefinedMask(
            mask,
            [region],
            np.zeros_like(mask),
        ),
        cleaners={
            "flat": SolidCleaner(80),
            "gradient": SolidCleaner(80),
            "artwork": SolidCleaner(80),
        },
        page_classifier=ui_page,
        protection_detector=_empty_protection,
        eligibility_classifier=classify_eligibility,
    )

    output = pipeline.run(source)

    assert np.all(
        output.clean_image[mask > 0] < source[mask > 0]
    )
    assert np.array_equal(output.clean_image[mask == 0], source[mask == 0])
    assert np.any(output.mask)
    assert output.regions[0].text_role is TextRole.NARRATION
    assert output.regions[0].automatic_action is AutomaticAction.CLEAN


def test_pipeline_uses_feathering_for_artwork_route_and_none_for_flat() -> None:
    from app.pipeline import _feather_radius_for_route
    from app.schemas import CleanerRoute

    assert _feather_radius_for_route(CleanerRoute.FLAT) == 0
    assert _feather_radius_for_route(CleanerRoute.GRADIENT) == 2
    assert _feather_radius_for_route(CleanerRoute.ARTWORK) == 2



def test_force_clean_over_restored_region_re_erases_original_text_with_root_mask() -> None:
    """A thin brush stroke over a restored (กู้ภาพเดิมทั้งจุด) region must erase the
    whole original text again: the root job's text mask joins the user's stroke."""
    output = _single_region_output(source_value=30, clean_value=30)
    root_text_mask = np.zeros(output.mask.shape, np.uint8)
    root_text_mask[8:20, 8:20] = 255
    stroke = np.zeros(output.mask.shape, np.uint8)
    stroke[9:11, 9:11] = 255
    pipeline = CleaningPipeline(
        detector=NoTextDetector(),
        cleaners={"flat": SolidCleaner(255)},
        page_classifier=_comic_page,
        protection_detector=_empty_protection,
        eligibility_classifier=_clean_decision,
    )

    confirmed = pipeline.retry_region(output, "region-1", stroke, "flat", ManualRegionAction.CONFIRM_TEXT)
    fixed = pipeline.retry_region(
        confirmed,
        "region-1",
        stroke,
        "flat",
        ManualRegionAction.FORCE_CLEAN,
        root_text_mask=root_text_mask,
    )

    support = root_text_mask > 0
    assert np.all(fixed.clean_image[support] == 255)
    assert np.array_equal(
        fixed.clean_image[root_text_mask == 0],
        output.clean_image[root_text_mask == 0],
    )


def test_force_clean_over_stale_mask_restored_region_re_erases_text() -> None:
    """The user-reported bug: after กู้ภาพเดิมทั้งจุด the stored mask still
    holds old deletion strokes while the clean pixels equal the source; a
    thin new stroke over the restored text must erase the whole text instead
    of letting the stale mask resurrect it."""
    from dataclasses import replace

    output = _single_region_output(source_value=30, clean_value=30)
    stale = np.zeros(output.mask.shape, np.uint8)
    stale[9:11, 9:11] = 255
    output = replace(output, mask=stale, regions=[output.regions[0].model_copy(update={
        "text_role": TextRole.PROTECTED, "status": RegionStatus.PRESERVED,
    })])
    root_text_mask = np.zeros(output.mask.shape, np.uint8)
    root_text_mask[8:20, 8:20] = 255
    stroke = np.zeros(output.mask.shape, np.uint8)
    stroke[9:11, 9:11] = 255
    pipeline = CleaningPipeline(
        detector=NoTextDetector(),
        cleaners={"flat": SolidCleaner(255)},
        page_classifier=_comic_page,
        protection_detector=_empty_protection,
        eligibility_classifier=_clean_decision,
    )

    confirmed = pipeline.retry_region(output, "region-1", stroke, "flat", ManualRegionAction.CONFIRM_TEXT)
    fixed = pipeline.retry_region(
        confirmed,
        "region-1",
        stroke,
        "flat",
        ManualRegionAction.FORCE_CLEAN,
        root_text_mask=root_text_mask,
    )

    support = root_text_mask > 0
    assert np.all(fixed.clean_image[support] == 255)
    assert np.array_equal(
        fixed.clean_image[root_text_mask == 0],
        output.clean_image[root_text_mask == 0],
    )


class SweepDetector:
    """Call 1 (source) finds region-A text; call 2 (cleaned image) finds a
    leftover block at B that the source pass never saw."""

    def __init__(self) -> None:
        self.calls = 0

    def detect(self, image: np.ndarray) -> DetectionResult:
        self.calls += 1
        height, width = image.shape[:2]
        prob = np.zeros((height, width), np.float32)
        blocks = []
        if self.calls == 1:
            prob[10:13, 10:13] = 0.9
            blocks.append(DetectedBlock(PixelRect(x=8, y=8, width=12, height=12), 0.9))
        else:
            prob[20:23, 20:23] = 0.95
            blocks.append(DetectedBlock(PixelRect(x=18, y=18, width=9, height=9), 0.95))
        return DetectionResult(
            prob,
            blocks,
            LetterboxTransform(width, height, max(width, height), 1, 0, 0),
        )


def _prob_refiner(image_rgb, detection):
    mask = (np.asarray(detection.mask_probability, dtype=np.float32) >= 0.5).astype(np.uint8) * 255
    if not np.any(mask):
        return RefinedMask(mask, [], np.zeros_like(mask))
    ys, xs = np.nonzero(mask)
    rect = PixelRect(
        x=int(xs.min()), y=int(ys.min()),
        width=int(xs.max() - xs.min() + 1), height=int(ys.max() - ys.min() + 1),
    )
    region = MaskRegion(f"refined-{rect.y}-{rect.x}", rect, (1,), 2, text_supported=True)
    return RefinedMask(mask, [region], np.zeros_like(mask))


class CountingFullCleaner:
    def __init__(self, value: int) -> None:
        self.value = value
        self.calls = 0

    def clean_full_image(self, image, active_mask):
        self.calls += 1
        result = image.copy()
        result[active_mask > 0] = self.value
        return result


class _ZeroBatchProbe:
    def score(self, *_args) -> float:
        return 0.0

    def score_many(self, _image, items):
        return {item.id: 0.0 for item, _mask in items}


def _sweep_pipeline(full: CountingFullCleaner, size: int = 32) -> CleaningPipeline:
    return CleaningPipeline(
        detector=SweepDetector(),
        refiner=_prob_refiner,
        cleaners={
            route: SolidCleaner(220) for route in ("flat", "gradient", "artwork")
        } | {"lama-large": full},
        page_classifier=_comic_page,
        protection_detector=lambda *_args: ProtectionResult(
            np.zeros((size, size), np.uint8), np.zeros((size, size), np.uint8), [],
        ),
        eligibility_classifier=lambda *_args: _clean_decision(),
        residual_probe=_ZeroBatchProbe(),
    )


def test_residual_sweep_recleans_text_found_on_cleaned_image(monkeypatch):
    monkeypatch.setenv("SUPERK_RESIDUAL_SWEEP", "1")
    source = np.full((32, 32, 3), 100, np.uint8)
    source[10:13, 10:13] = [200, 10, 40]  # region-A text (cleaned by main pass)
    source[20:27, 20:27] = 30  # leftover dark text the source pass never detected
    full = CountingFullCleaner(240)
    pipeline = _sweep_pipeline(full)

    output = pipeline.run(source, cleaning_mode="all-text")

    assert full.calls == 2  # main full-page pass + one residual sweep
    leftover = np.zeros((32, 32), bool)
    leftover[20:27, 20:27] = source[20:27, 20:27, 0] == 30
    assert np.all(output.clean_image[leftover] == 240)  # swept
    assert np.all(output.clean_image[10:13, 10:13] == 240)  # main region untouched
    assert output.timings_ms["residual_sweep_runs"] == 1
    assert output.timings_ms["residual_sweep_pixels"] > 0


def test_residual_sweep_disabled_by_default(monkeypatch):
    monkeypatch.delenv("SUPERK_RESIDUAL_SWEEP", raising=False)
    source = np.full((32, 32, 3), 100, np.uint8)
    source[10:13, 10:13] = [200, 10, 40]
    source[20:27, 20:27] = 30
    full = CountingFullCleaner(240)
    pipeline = _sweep_pipeline(full)

    output = pipeline.run(source, cleaning_mode="all-text")

    assert full.calls == 1  # main pass only
    leftover = np.zeros((32, 32), bool)
    leftover[20:27, 20:27] = source[20:27, 20:27, 0] == 30
    assert np.all(output.clean_image[leftover] == 30)  # untouched
    assert output.timings_ms["residual_sweep_runs"] == 0


def test_residual_sweep_spares_structural_lines(monkeypatch):
    monkeypatch.setenv("SUPERK_RESIDUAL_SWEEP", "1")
    source = np.full((64, 64, 3), 245, np.uint8)
    source[10:13, 10:13] = [200, 10, 40]  # region-A text (cleaned by main pass)
    source[20:27, 20:27] = 30  # leftover dark text the source pass never detected
    # a structural ceiling line crossing the sweep zone beside the region
    source[40:42, 4:60] = 25
    full = CountingFullCleaner(240)
    pipeline = _sweep_pipeline(full, size=64)

    output = pipeline.run(source, cleaning_mode="all-text")

    assert full.calls == 2  # main full-page pass + one residual sweep
    assert np.all(output.clean_image[40:42, 4:60] == 25)  # line spared
    leftover = np.zeros((64, 64), bool)
    leftover[20:27, 20:27] = source[20:27, 20:27, 0] == 30
    assert np.all(output.clean_image[leftover] == 240)  # text still swept
    assert output.timings_ms["residual_sweep_runs"] == 1


class TwoRegionDetector:

    def detect(self, image: np.ndarray) -> DetectionResult:
        height, width = image.shape[:2]
        prob = np.zeros((height, width), np.float32)
        prob[10:18, 10:18] = 0.9
        prob[48:56, 48:56] = 0.9
        blocks = [
            DetectedBlock(PixelRect(x=10, y=10, width=8, height=8), 0.9),
            DetectedBlock(PixelRect(x=48, y=48, width=8, height=8), 0.9),
        ]
        return DetectionResult(
            prob,
            blocks,
            LetterboxTransform(width, height, max(width, height), 1, 0, 0),
        )


def _two_region_refiner(_image_rgb, detection):
    mask = (np.asarray(detection.mask_probability, dtype=np.float32) >= 0.5).astype(np.uint8) * 255
    regions = [
        MaskRegion("region-a", PixelRect(x=10, y=10, width=8, height=8), (1,), 2),
        MaskRegion("region-b", PixelRect(x=48, y=48, width=8, height=8), (1,), 2),
    ]
    return RefinedMask(mask, regions, np.zeros_like(mask))


def _region_a_clean_b_preserved(_image_rgb, _mask, region, _page, _protection):
    if region.id == "region-b":
        return _clean_decision().model_copy(update={
            "text_role": TextRole.SFX,
            "action": AutomaticAction.PRESERVE,
        })
    return _clean_decision()


class _FailingBatchProbe:
    def score(self, *_args) -> float:
        return 0.9

    def score_many(self, _image, items):
        return {item.id: 0.9 for item, _mask in items}


class SweepFullCleaner(CountingFullCleaner):
    """Adds the per-region clean the verification retry ladder calls."""

    def clean(self, image, active_mask, _region):
        self.calls += 1
        result = image.copy()
        result[active_mask > 0] = self.value
        return result


def _two_region_pipeline(full: SweepFullCleaner, residual_probe=_ZeroBatchProbe()) -> CleaningPipeline:
    return CleaningPipeline(
        detector=TwoRegionDetector(),
        refiner=_two_region_refiner,
        cleaners={
            route: SolidCleaner(220) for route in ("flat", "gradient", "artwork")
        } | {"lama-large": full},
        page_classifier=_comic_page,
        protection_detector=lambda *_args: ProtectionResult(
            np.zeros((80, 80), np.uint8), np.zeros((80, 80), np.uint8), [],
        ),
        eligibility_classifier=_region_a_clean_b_preserved,
        residual_probe=residual_probe,
    )


def _sweep_source() -> np.ndarray:
    # Two-tone bright backing: keeps region A off the flat route, whose zero
    # feather radius fails damage verification on dark text.
    yy, xx = np.mgrid[0:80, 0:80]
    backing = (((yy // 4 + xx // 4) % 2) * 60 + 175).astype(np.uint8)
    source = np.repeat(backing[:, :, None], 3, axis=2)
    source[10:18, 10:18] = [200, 10, 40]
    source[48:56, 48:56] = 30
    return source


def test_residual_sweep_spares_preserved_region(monkeypatch):
    monkeypatch.setenv("SUPERK_RESIDUAL_SWEEP", "1")
    source = _sweep_source()
    full = SweepFullCleaner(240)
    pipeline = _two_region_pipeline(full)

    output = pipeline.run(source)

    assert np.array_equal(output.clean_image[48:56, 48:56], source[48:56, 48:56])
    assert np.all(output.clean_image[10:18, 10:18] == 240)
    statuses = {record.id: record.status for record in output.regions}
    assert statuses["region-a"] is RegionStatus.REPAIRED
    assert statuses["region-b"] is RegionStatus.PRESERVED
    assert full.calls == 1  # main full-page pass only; nothing left to sweep
    assert output.timings_ms["residual_sweep_runs"] == 0


def test_residual_sweep_spares_restored_needs_review_region(monkeypatch):
    monkeypatch.setenv("SUPERK_RESIDUAL_SWEEP", "1")
    source = _sweep_source()  # region-A verification fails; safe mode restores its pixels
    full = SweepFullCleaner(240)
    pipeline = _two_region_pipeline(full, _FailingBatchProbe())

    output = pipeline.run(source)

    statuses = {record.id: record.status for record in output.regions}
    assert statuses["region-a"] is RegionStatus.NEEDS_REVIEW
    assert statuses["region-b"] is RegionStatus.PRESERVED
    assert np.array_equal(output.clean_image[10:18, 10:18], source[10:18, 10:18])
    assert np.array_equal(output.clean_image[48:56, 48:56], source[48:56, 48:56])
    assert output.timings_ms["residual_sweep_runs"] == 0


def test_pipeline_attaches_scanline_ratios_to_regions() -> None:
    source = _sweep_source()
    full = SweepFullCleaner(240)
    pipeline = _two_region_pipeline(full, _ZeroBatchProbe())

    output = pipeline.run(source)

    assert len(output.regions) == 2
    for r in output.regions:
        assert r.scanline_ratios is not None
        assert isinstance(r.scanline_ratios, list)
        assert len(r.scanline_ratios) > 0


def test_neural_circuit_breaker_trips_and_blocks():
    from app.pipeline import NeuralCircuitBreaker

    cb = NeuralCircuitBreaker(failure_threshold=2)
    assert cb.can_execute() is True

    cb.record_failure(RuntimeError("fail 1"))
    assert cb.can_execute() is True
    assert cb.consecutive_failures == 1

    cb.record_success()
    assert cb.can_execute() is True
    assert cb.consecutive_failures == 0

    cb.record_failure(RuntimeError("fail 1"))
    cb.record_failure(RuntimeError("fail 2"))
    assert cb.can_execute() is False
    assert cb.is_open is True
    assert "2 consecutive failures" in (cb.reason or "")


def test_stage_timeout_raises_timeout_error():
    import time

    from app.pipeline import StageTimeoutError, StageTimeouts

    class _SlowDetector:
        def detect(self, image: np.ndarray) -> DetectionResult:
            time.sleep(0.05)
            h, w = image.shape[:2]
            return DetectionResult(
                np.zeros((h, w), np.float32),
                [],
                LetterboxTransform(w, h, max(w, h), 1, 0, 0),
            )

    pipeline = CleaningPipeline(
        detector=_SlowDetector(),
        cleaners={},
        stage_timeouts=StageTimeouts(detect_seconds=0.01),
    )
    with pytest.raises(StageTimeoutError) as exc_info:
        pipeline.run(np.zeros((20, 20, 3), dtype=np.uint8))

    assert exc_info.value.stage == "detect"
    assert "timed out after" in str(exc_info.value)


