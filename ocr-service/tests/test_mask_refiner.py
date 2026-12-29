import numpy as np
import pytest

from app.detector import DetectedBlock, DetectionResult, LetterboxTransform
from app.mask_refiner import (
    MaskRefinementConfig,
    _group_component_rects,
    build_protected_edges,
    constrained_dilate,
    refine_mask,
    refine_probability_mask,
)
from app.schemas import PixelRect, TextEvidenceRegion


def test_group_component_rects_preserves_spatial_groups_without_masks() -> None:
    rects = {
        1: PixelRect(x=10, y=10, width=4, height=8),
        2: PixelRect(x=18, y=10, width=4, height=8),
        3: PixelRect(x=100, y=70, width=4, height=8),
    }
    regions = _group_component_rects(rects, {1: 2, 2: 3, 3: 2}, (100, 120))

    assert [region.component_ids for region in regions] == [(1, 2), (3,)]
    assert [region.rect for region in regions] == [
        PixelRect(x=10, y=10, width=12, height=8),
        PixelRect(x=100, y=70, width=4, height=8),
    ]
    assert [region.stroke_radius for region in regions] == [3, 2]


def test_dilation_follows_glyph_not_full_box() -> None:
    probability = np.zeros((40, 80), np.float32)
    probability[15:25, 20:23] = 1
    probability[15:25, 30:33] = 1
    result = refine_probability_mask(
        probability,
        np.zeros((40, 80), np.uint8),
        threshold=0.5,
    )
    assert result.mask[20, 25] == 0
    assert np.count_nonzero(result.mask) < 400


def test_mask_growth_stops_at_protected_edge() -> None:
    seed = np.zeros((30, 30), np.uint8)
    seed[12:18, 8:11] = 255
    edge = np.zeros_like(seed)
    edge[:, 13] = 255
    grown = constrained_dilate(seed, edge, radius=5)
    assert grown[:, 14:].sum() == 0


def test_high_confidence_text_is_not_a_protected_edge() -> None:
    image = np.full((30, 30, 3), 255, np.uint8)
    image[:, 14:16] = 0
    probability = np.zeros((30, 30), np.float32)
    probability[:, 14:16] = 0.9
    edges = build_protected_edges(image, probability)
    assert edges[:, 14:16].sum() == 0


def test_random_refinement_preserves_seed_and_image_bounds() -> None:
    random = np.random.default_rng(20260727)
    for _ in range(100):
        height, width = random.integers(16, 80, size=2)
        probability = np.zeros((height, width), np.float32)
        x = int(random.integers(0, width))
        y = int(random.integers(0, height))
        probability[y, x] = 1
        refined = refine_probability_mask(
            probability,
            np.zeros((height, width), np.uint8),
            threshold=0.5,
            minimum_component_area=1,
        )
        assert refined.mask.shape == probability.shape
        assert refined.mask[y, x] == 255
        for region in refined.regions:
            assert region.rect.x + region.rect.width <= width
            assert region.rect.y + region.rect.height <= height


def test_refine_mask_builds_regions_from_detector_probability() -> None:
    image = np.full((60, 80, 3), 255, np.uint8)
    probability = np.zeros((60, 80), np.float32)
    probability[20:35, 25:30] = 1
    detection = DetectionResult(
        mask_probability=probability,
        blocks=[],
        scale=LetterboxTransform(80, 60, 80, 1, 0, 0),
    )
    result = refine_mask(image, detection, MaskRefinementConfig(threshold=0.5))
    assert result.mask[25, 27] == 255
    assert len(result.regions) == 1
    assert result.regions[0].rect.x <= 25


def test_nearby_mixed_orientation_glyphs_share_one_repair_region() -> None:
    probability = np.zeros((48, 48), np.float32)
    probability[14:17, 10:20] = 1
    probability[12:22, 23:26] = 1
    result = refine_probability_mask(
        probability,
        np.zeros((48, 48), np.uint8),
        threshold=0.5,
        minimum_component_area=1,
    )
    assert len(result.regions) == 1


def test_group_regions_caps_maximum_gap_to_prevent_giant_chaining() -> None:
    # Two tall vertical text columns (height 200) separated by 80px
    probability = np.zeros((400, 400), np.float32)
    # Column 1 at x=50..70, y=50..250
    probability[50:250, 50:70] = 1.0
    # Column 2 at x=150..170, y=50..250 (gap of 80px)
    probability[50:250, 150:170] = 1.0

    result = refine_probability_mask(
        probability,
        np.zeros((400, 400), np.uint8),
        threshold=0.5,
        minimum_component_area=1,
    )
    # With uncapped 1.5*median (1.5*200 = 300px), they would be merged into 1 giant region.
    # With capped maximum_gap (50px), the 80px gap keeps them as 2 separate regions.
    assert len(result.regions) == 2, f"Expected 2 regions, got {len(result.regions)}"


@pytest.mark.parametrize("fill", [250, [220, 30, 40], [240, 210, 20]])
def test_text_outline_and_shadow_are_not_blocked_by_protected_edges(fill) -> None:
    # Red curtain background [140, 40, 40]
    image = np.full((60, 60, 3), 40, dtype=np.uint8)
    image[:, :, 0] = 140

    # White text with black stroke outline
    # Black outline at 23:37, 23:37
    image[23:37, 23:37] = 10
    # White core at 25:35, 25:35
    image[25:35, 25:35] = fill

    probability = np.zeros((60, 60), dtype=np.float32)
    probability[25:35, 25:35] = 0.95  # Model detected text core

    protected = build_protected_edges(image, probability)
    # The immediate 2px stroke outline of the letter should NOT be in protected edges
    if isinstance(fill, int):
        assert protected[23:37, 23:37].sum() == 0, "Text outline should not be marked as a protected artwork edge"
    assert not np.any(protected[25:35, 25:35])
    detection = DetectionResult(probability, [], LetterboxTransform(60, 60, 60, 1, 0, 0))
    refined = refine_mask(image, detection)
    assert np.all(refined.mask[25:35, 25:35] == 255)
    assert not np.any(refined.mask[:15])
    assert np.count_nonzero(refined.mask) < 60 * 60 / 4


def test_non_text_artwork_and_body_marks_remain_fully_protected() -> None:
    # Skin tone background
    image = np.full((60, 60, 3), 220, dtype=np.uint8)
    image[:, :, 0] = 240
    image[:, :, 1] = 210
    image[:, :, 2] = 195

    # Red body mark / tattoo 'X' (zero text probability)
    image[20:40, 29:31] = [180, 40, 30]
    image[29:31, 20:40] = [180, 40, 30]

    probability = np.zeros((60, 60), dtype=np.float32)
    # Text is located elsewhere
    probability[5:10, 5:10] = 0.95

    protected = build_protected_edges(image, probability)
    # The body mark contour MUST have protected edges
    assert protected[18:42, 18:42].sum() > 0, "Artwork / body mark edges must remain strictly protected"


def test_adaptive_dilation_covers_stroke_and_shadow_without_breaching_protection() -> None:
    # 50x50 image with text component having stroke radius 3
    # Seed text core is 6px wide at x=20..26, y=20..30
    seed = np.zeros((50, 50), np.uint8)
    seed[20:30, 20:26] = 255

    # A protected edge is located 6px away at x=32
    protected_edges = np.zeros((50, 50), np.uint8)
    protected_edges[:, 32] = 255

    from app.mask_refiner import _refine_seed_mask
    refined = _refine_seed_mask(seed, protected_edges)

    # Adaptive dilation should expand the 6px seed beyond +1px (reaching at least x=27)
    assert refined.mask[25, 27] == 255, "Mask must expand by at least 2px to cover stroke and shadow"
    # But it must strictly respect the protected edge at x=32 (x>=32 must be 0)
    assert np.all(refined.mask[:, 32:] == 0), "Mask must not breach protected edges"


def test_paragraph_gap_closing_smoothes_notched_step() -> None:
    from app.mask_refiner import MaskRegion, close_paragraph_notches
    from app.schemas import PixelRect

    # 60x60 mask with a stepped 2-line paragraph:
    # Line 1: y=10..20, x=10..50 (width 40)
    # Line 2: y=25..35, x=10..25 (width 15, leaves an empty notch at y=25..35, x=26..50)
    mask = np.zeros((60, 60), np.uint8)
    mask[10:20, 10:50] = 255
    mask[25:35, 10:25] = 255

    envelope = np.zeros((60, 60), np.uint8)
    envelope[8:38, 8:52] = 255
    protected_edges = np.zeros((60, 60), np.uint8)

    region = MaskRegion(
        id="test_para",
        rect=PixelRect(x=10, y=10, width=40, height=25),
        component_ids=(1, 2),
        stroke_radius=3,
    )

    smoothed = close_paragraph_notches(mask, [region], envelope, protected_edges)

    # The vertical inter-line gap (y=21..24, x=15..20) between lines should be bridged
    assert np.all(smoothed[21:24, 15:20] == 255), "Inter-line vertical gap should be closed"
    # Protected edges must still be respected
    assert np.all(smoothed[protected_edges > 0] == 0)


def _image(height: int, width: int) -> np.ndarray:
    return np.full((height, width, 3), 255, np.uint8)


def _detection(
    probability: np.ndarray,
    evidence_regions: list[TextEvidenceRegion] | None = None,
    blocks: list[DetectedBlock] | None = None,
) -> DetectionResult:
    height, width = probability.shape[:2]
    return DetectionResult(
        mask_probability=probability,
        blocks=blocks or [],
        scale=LetterboxTransform(
            source_width=width,
            source_height=height,
            input_size=960,
            scale=1.0,
            pad_x=0,
            pad_y=0,
        ),
        evidence_regions=evidence_regions or [],
    )


def test_adaptive_threshold_captures_soft_contrast_text() -> None:
    # Stylised colored text often peaks around 0.15-0.30 in the detector
    # probability map, below the legacy 0.35 cut, so the seed used to come
    # out nearly empty. The adaptive cut must capture the glyph mass.
    probability = np.full((60, 120), 0.03, np.float32)
    probability[20:40, 10:50] = 0.28
    probability[20:40, 60:100] = 0.28
    blocks = [DetectedBlock(rect=PixelRect(x=0, y=0, width=120, height=60), confidence=0.9)]
    result = refine_mask(_image(60, 120), _detection(probability, blocks=blocks))
    caught = int(np.count_nonzero(result.mask[20:40, 10:50] > 0))
    assert caught > 0.5 * (20 * 40)


def test_adaptive_threshold_preserves_strong_contrast_mask() -> None:
    # Strong text mass (>= legacy cut) must keep the exact legacy mask.
    probability = np.full((60, 120), 0.03, np.float32)
    probability[20:40, 10:50] = 0.90
    probability[20:40, 60:100] = 0.90
    blocks = [DetectedBlock(rect=PixelRect(x=0, y=0, width=120, height=60), confidence=0.9)]
    detection = _detection(probability, blocks=blocks)
    image = _image(60, 120)
    adaptive = refine_mask(image, detection)
    legacy = refine_mask(image, detection, MaskRefinementConfig(threshold=0.35))
    np.testing.assert_array_equal(adaptive.mask, legacy.mask)


def test_text_supported_region_with_empty_seed_gets_full_rect_rescue() -> None:
    # Flat probability map (adaptive cannot split) but the detector asserted
    # text: the mask must not come out empty — the region gets a constrained
    # full-rect fill.
    probability = np.full((60, 120), 0.05, np.float32)
    evidence = [
        TextEvidenceRegion(
            id="ev1",
            rect=PixelRect(x=20, y=15, width=80, height=30),
            confidence=0.9,
            text_supported=True,
        ),
    ]
    result = refine_mask(_image(60, 120), _detection(probability, evidence_regions=evidence))
    rect_area = 80 * 30
    caught = int(np.count_nonzero(result.mask[15:45, 20:100] > 0))
    assert caught >= 0.8 * rect_area

def test_text_supported_region_with_glyphs_extracts_adaptive_contour_not_full_rect() -> None:
    # Flat probability map but image contains black text strokes on white.
    # Safe rescue must extract glyph contours rather than filling the entire rect block.
    probability = np.full((60, 120), 0.05, np.float32)
    evidence = [
        TextEvidenceRegion(
            id="ev2",
            rect=PixelRect(x=20, y=15, width=80, height=30),
            confidence=0.9,
            text_supported=True,
        ),
    ]
    image = _image(60, 120)
    # Draw dark strokes in the middle of the box (10x40 px stroke)
    image[25:35, 40:80] = 0

    result = refine_mask(image, _detection(probability, evidence_regions=evidence))
    rect_area = 80 * 30
    caught = int(np.count_nonzero(result.mask[15:45, 20:100] > 0))
    # It must rescue glyph strokes without blasting the entire 80x30 bounding box
    assert caught >= 400
    assert caught < 0.6 * rect_area


def _draw_closed_bubble(
    image: np.ndarray,
    prob: np.ndarray,
    rect: tuple[int, int, int, int],
    *,
    glyph_rects: list[tuple[int, int, int, int]],
) -> None:
    x, y, w, h = rect
    image[y - 3 : y + h + 3, x - 3 : x + w + 3] = 20
    image[y : y + h, x : x + w] = 250
    for gx, gy, gw, gh in glyph_rects:
        image[gy : gy + gh, gx : gx + gw] = 15
        prob[gy : gy + gh, gx : gx + gw] = 0.90


def test_concave_sfx_wrapping_closed_bubble_splits_with_disjoint_label_ownership() -> None:
    image = np.full((300, 300, 3), 240, np.uint8)
    prob = np.zeros((300, 300), np.float32)
    # Closed white speech bubble in the bottom-right corner of the L-shape.
    _draw_closed_bubble(
        image,
        prob,
        (130, 120, 90, 110),
        glyph_rects=[
            (148, 138, 18, 22),
            (178, 138, 20, 22),
            (148, 174, 20, 22),
            (178, 174, 18, 22),
        ],
    )
    # L-shaped SFX stroke wrapping left & top of the bubble (its bbox encloses the bubble!).
    image[70:255, 60:95] = 20
    image[70:98, 60:255] = 20
    prob[70:255, 60:95] = 0.90
    prob[70:98, 60:255] = 0.90

    result = refine_mask(image, _detection(prob))

    assert len(result.regions) == 2
    assert result.region_label_map is not None
    bubble_reg = next(r for r in result.regions if r.rect.x >= 120 and r.rect.y >= 110)
    sfx_reg = next(r for r in result.regions if r.id != bubble_reg.id)
    assert bubble_reg.label_id != sfx_reg.label_id
    # Bubble pixels inside the L-shape SFX bounding box must belong strictly to the bubble.
    assert np.all(result.region_label_map[138:160, 148:166] == bubble_reg.label_id)
    assert np.all(result.region_label_map[72:96, 62:92] == sfx_reg.label_id)


def test_speech_bubble_adjacent_to_sfx_within_12px_stays_separate() -> None:
    image = np.full((260, 300, 3), 240, np.uint8)
    prob = np.zeros((260, 300), np.float32)
    _draw_closed_bubble(
        image,
        prob,
        (60, 60, 90, 110),
        glyph_rects=[
            (78, 80, 18, 24),
            (108, 80, 18, 24),
            (78, 118, 18, 24),
            (108, 118, 18, 24),
        ],
    )
    # SFX positioned only 8px to the right of the bubble's outer black border.
    image[65:165, 161:190] = 20
    prob[65:165, 161:190] = 0.90

    result = refine_mask(image, _detection(prob))

    assert len(result.regions) == 2


def test_probability_bridge_across_bubble_outline_is_severed() -> None:
    image = np.full((260, 300, 3), 240, np.uint8)
    prob = np.zeros((260, 300), np.float32)
    _draw_closed_bubble(
        image,
        prob,
        (60, 60, 90, 110),
        glyph_rects=[
            (78, 80, 18, 24),
            (108, 80, 18, 24),
            (78, 118, 18, 24),
            (108, 118, 18, 24),
        ],
    )
    # Exterior SFX below the bubble connected by a soft CTD probability bridge across the wall.
    image[182:225, 65:145] = 20
    prob[182:225, 65:145] = 0.90
    prob[135:190, 102:114] = 0.45

    result = refine_mask(image, _detection(prob))

    assert len(result.regions) == 2
    assert not np.any(result.mask[170:172, 102:114])


def test_hollow_white_outlined_sfx_is_not_detected_as_closed_balloon() -> None:
    from app.mask_refiner_balloons import detect_closed_light_balloons

    image = np.full((240, 240, 3), 40, np.uint8)
    prob = np.zeros((240, 240), np.float32)
    # Thick black-outlined white hollow letter interior with zero dark glyphs inside.
    image[60:180, 70:170] = 10
    image[68:172, 78:162] = 250
    prob[60:180, 70:170] = 0.85

    balloon_map, wall_mask = detect_closed_light_balloons(image, prob)

    assert not np.any(balloon_map)
    assert not np.any(wall_mask)


def test_multiline_text_inside_same_closed_bubble_stays_one_region() -> None:
    image = np.full((600, 520, 3), 240, np.uint8)
    prob = np.zeros((600, 520), np.float32)
    # Two text lines separated by 45px (> max_gap 18px) inside the same closed balloon.
    _draw_closed_bubble(
        image,
        prob,
        (160, 140, 120, 190),
        glyph_rects=[
            (182, 165, 22, 22),
            (216, 165, 22, 22),
            (182, 232, 22, 22),
            (216, 232, 22, 22),
        ],
    )

    result = refine_mask(image, _detection(prob))

    assert len(result.regions) == 1
    assert len(result.regions[0].component_ids) == 4


