from __future__ import annotations

import cv2
import numpy as np

from app.artwork_silhouette import (
    is_connected_artwork_silhouette,
    is_low_contrast_flat_artwork,
    is_non_text_artwork_region,
    is_non_text_mask_component,
    is_thin_artwork_linework,
    is_unoutlined_specular_highlight,
)
from app.detector import DetectedBlock, DetectionResult, HybridTextDetector, LetterboxTransform
from app.mask_refiner import MaskRegion
from app.page_context import PageContext, PageFeatures
from app.protection import ProtectionResult
from app.schemas import AutomaticAction, PageRole, PixelRect, TextRole
from app.text_eligibility import classify_eligibility


def _make_utility_pole_scene() -> tuple[np.ndarray, PixelRect]:
    """Synthetic scene matching a black utility-pole insulator on a crossarm against white sky."""
    img = np.full((240, 320, 3), 255, dtype=np.uint8)
    # Thick horizontal black crossarm + vertical utility pole extending far outside the insulator box
    cv2.rectangle(img, (10, 120), (310, 140), (10, 10, 10), -1)
    cv2.rectangle(img, (200, 20), (235, 235), (10, 10, 10), -1)
    # Thin power lines
    cv2.line(img, (0, 88), (320, 72), (20, 20, 20), 2)
    # Chunky black vertical insulator mounted on the crossarm
    cv2.rectangle(img, (72, 68), (94, 122), (8, 8, 8), -1)
    cv2.rectangle(img, (68, 80), (98, 92), (8, 8, 8), -1)
    cv2.rectangle(img, (68, 98), (98, 110), (8, 8, 8), -1)
    insulator_rect = PixelRect(x=62, y=62, width=42, height=64)
    return img, insulator_rect


def _page() -> PageContext:
    return PageContext(
        role=PageRole.COMIC,
        confidence=0.95,
        features=PageFeatures(0.1, 0.1, 0.1, 0.1, 0),
    )


def _protection(shape: tuple[int, int]) -> ProtectionResult:
    return ProtectionResult(
        np.zeros(shape, np.uint8),
        np.zeros(shape, np.uint8),
        [],
    )


def test_utility_pole_insulator_is_detected_as_connected_artwork_silhouette() -> None:
    img, rect = _make_utility_pole_scene()
    assert is_connected_artwork_silhouette(img, rect) is True


def test_hybrid_detector_drops_connected_artwork_silhouette_and_keeps_white_on_dark_text() -> None:
    img, insulator_rect = _make_utility_pole_scene()
    # Add white-filled outlined text on dark background (like #4 in real manga)
    cv2.rectangle(img, (150, 155), (305, 225), (15, 15, 15), -1)
    cv2.putText(img, "AB", (165, 210), cv2.FONT_HERSHEY_SIMPLEX, 1.8, (250, 250, 250), 5, cv2.LINE_AA)
    text_rect = PixelRect(x=158, y=162, width=130, height=58)

    prob = np.zeros(img.shape[:2], dtype=np.float32)
    prob[insulator_rect.y + 4 : insulator_rect.y + insulator_rect.height - 4,
         insulator_rect.x + 6 : insulator_rect.x + insulator_rect.width - 6] = 0.88
    prob[text_rect.y + 4 : text_rect.y + text_rect.height - 4,
         text_rect.x + 4 : text_rect.x + text_rect.width - 4] = 0.90

    insulator_block = DetectedBlock(rect=insulator_rect, confidence=0.82)
    text_block = DetectedBlock(rect=text_rect, confidence=0.91)

    class _StubCTD:
        def detect(self, image_rgb: np.ndarray) -> DetectionResult:
            h, w = image_rgb.shape[:2]
            return DetectionResult(
                mask_probability=prob.copy(),
                blocks=[insulator_block, text_block],
                scale=LetterboxTransform(w, h, 1024, min(1024 / w, 1024 / h), 0, 0),
            )

    hybrid = HybridTextDetector(ctd_detector=_StubCTD(), paddle_engine=None)  # type: ignore[arg-type]
    result = hybrid.detect(img)

    assert len(result.blocks) == 1
    assert result.blocks[0].rect == text_rect


def test_eligibility_preserves_connected_artwork_silhouette_on_white_sky() -> None:
    img, rect = _make_utility_pole_scene()
    mask = np.zeros(img.shape[:2], dtype=np.uint8)
    mask[rect.y + 6 : rect.y + rect.height - 2, rect.x + 6 : rect.x + rect.width - 6] = 255
    region = MaskRegion(
        id="insulator-1",
        rect=rect,
        component_ids=(1,),
        stroke_radius=3,
    )
    decision = classify_eligibility(
        img,
        mask,
        region,
        _page(),
        _protection(img.shape[:2]),
    )
    assert decision.action is AutomaticAction.PRESERVE
    assert decision.text_role is TextRole.REVIEW


def test_isolated_single_black_glyph_on_white_sky_is_not_filtered() -> None:
    img = np.full((240, 240, 3), 255, dtype=np.uint8)
    # Isolated thick black single character (no external connection)
    cv2.rectangle(img, (100, 90), (132, 138), (10, 10, 10), -1)
    rect = PixelRect(x=92, y=82, width=48, height=64)
    assert is_connected_artwork_silhouette(img, rect) is False


def test_black_glyph_with_enclosed_counter_touching_dark_bar_is_not_filtered() -> None:
    img = np.full((240, 280, 3), 255, dtype=np.uint8)
    # Dark bar below
    cv2.rectangle(img, (10, 130), (270, 150), (10, 10, 10), -1)
    # Bold 'O' / '口' with white interior counter touching the dark bar
    cv2.rectangle(img, (90, 82), (132, 132), (10, 10, 10), -1)
    cv2.rectangle(img, (100, 92), (122, 120), (255, 255, 255), -1)
    rect = PixelRect(x=84, y=76, width=54, height=58)
    assert is_connected_artwork_silhouette(img, rect) is False


def test_multi_glyph_text_touching_dark_bar_is_not_filtered() -> None:
    img = np.full((240, 280, 3), 255, dtype=np.uint8)
    cv2.rectangle(img, (10, 140), (270, 158), (10, 10, 10), -1)
    # Three separate dark glyphs, one touching the bar
    cv2.rectangle(img, (70, 95), (86, 142), (10, 10, 10), -1)
    cv2.rectangle(img, (96, 95), (112, 132), (10, 10, 10), -1)
    cv2.rectangle(img, (122, 95), (138, 132), (10, 10, 10), -1)
    rect = PixelRect(x=64, y=88, width=82, height=56)
    assert is_connected_artwork_silhouette(img, rect) is False


def test_uniform_dark_panel_region_is_not_filtered() -> None:
    img = np.full((240, 240, 3), 40, dtype=np.uint8)
    rect = PixelRect(x=40, y=40, width=48, height=40)
    assert is_connected_artwork_silhouette(img, rect) is False


def test_anime_hair_specular_highlights_are_filtered_as_non_text() -> None:
    img = np.full((200, 240, 3), (198, 191, 186), dtype=np.uint8)
    # Thin hair outline on left + unoutlined white specular highlight blobs
    cv2.line(img, (24, 10), (16, 190), (20, 20, 20), 2)
    cv2.ellipse(img, (85, 95), (28, 12), -8, 0, 360, (255, 255, 255), -1)
    cv2.ellipse(img, (150, 95), (22, 10), 6, 0, 360, (255, 255, 255), -1)
    rect = PixelRect(x=20, y=40, width=160, height=110)
    assert is_unoutlined_specular_highlight(img, rect) is True
    assert is_non_text_artwork_region(img, rect) is True


def test_white_outlined_and_colored_text_are_not_filtered_as_specular_highlight() -> None:
    # White text with black outline on pastel hair -> must stay
    outlined = np.full((120, 180, 3), (198, 191, 186), dtype=np.uint8)
    cv2.putText(outlined, "SFX!", (18, 78), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (20, 20, 20), 8)
    cv2.putText(outlined, "SFX!", (18, 78), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (255, 255, 255), 3)
    assert is_unoutlined_specular_highlight(outlined, PixelRect(x=8, y=10, width=160, height=96)) is False

    # White text on dark background -> must stay
    white_dark = np.full((120, 180, 3), (30, 30, 35), dtype=np.uint8)
    cv2.putText(white_dark, "HELLO", (12, 75), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (252, 252, 252), 3)
    assert is_unoutlined_specular_highlight(white_dark, PixelRect(x=8, y=10, width=160, height=96)) is False

    # Red SFX on white bubble -> must stay
    red_white = np.full((120, 180, 3), (255, 255, 255), dtype=np.uint8)
    cv2.putText(red_white, "BAM", (20, 78), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (220, 40, 40), 4)
    assert is_unoutlined_specular_highlight(red_white, PixelRect(x=8, y=10, width=160, height=96)) is False


def test_thin_eyebrow_linework_on_skin_is_filtered_while_bubble_text_is_kept() -> None:
    # Thin dark eyebrow curve on anime skin touching box border -> filtered
    skin_img = np.full((120, 120, 3), (248, 214, 200), dtype=np.uint8)
    cv2.line(skin_img, (20, 60), (95, 68), (25, 25, 25), 2)
    assert is_thin_artwork_linework(skin_img, PixelRect(x=30, y=35, width=55, height=50)) is True

    # Thin single glyph inside a white speech bubble -> must NOT be filtered
    bubble_img = np.full((120, 120, 3), (255, 255, 255), dtype=np.uint8)
    cv2.line(bubble_img, (35, 60), (85, 60), (15, 15, 15), 2)
    assert is_thin_artwork_linework(bubble_img, PixelRect(x=30, y=35, width=55, height=50)) is False

    # Micro-box (16x16) on a single 1px diagonal shirt-fold hairline -> filtered
    fold_img = np.full((80, 80, 3), (252, 252, 252), dtype=np.uint8)
    cv2.line(fold_img, (10, 10), (70, 70), (20, 20, 20), 1)
    assert is_thin_artwork_linework(fold_img, PixelRect(x=30, y=30, width=16, height=16)) is True

    # Anti-aliased broken 1px diagonal shirt-fold hairline (grey beads 120-150 on white) -> filtered
    aa_fold = np.full((80, 80, 3), (250, 250, 250), dtype=np.uint8)
    for offset in range(18):
        if offset % 3 != 1:
            aa_fold[30 + offset, 30 + offset] = (135, 135, 135)
    assert is_thin_artwork_linework(aa_fold, PixelRect(x=30, y=30, width=18, height=18)) is True

    # Isolated punctuation dot inside a tiny box (touches 0 edges) -> must NOT be filtered
    dot_img = np.full((80, 80, 3), (255, 255, 255), dtype=np.uint8)
    cv2.circle(dot_img, (38, 38), 2, (15, 15, 15), -1)
    assert is_thin_artwork_linework(dot_img, PixelRect(x=30, y=30, width=16, height=16)) is False


def test_left_edge_hair_highlight_with_exterior_white_canvas_is_filtered() -> None:
    """Case #2: white exterior canvas + black hair contour + interior white hair highlight."""
    img = np.full((140, 140, 3), (198, 191, 186), dtype=np.uint8)
    # Exterior white canvas in top-left corner separated by diagonal black hair contour
    pts = np.array([[0, 0], [55, 0], [20, 100], [0, 100]], dtype=np.int32)
    cv2.fillPoly(img, [pts], (255, 255, 255))
    cv2.line(img, (55, 0), (20, 100), (15, 15, 15), 2)
    # Interior unoutlined white specular hair highlight inside the beige hair
    cv2.ellipse(img, (68, 56), (16, 10), -12, 0, 360, (255, 255, 255), -1)
    rect = PixelRect(x=20, y=20, width=80, height=70)
    assert is_unoutlined_specular_highlight(img, rect) is True
    assert is_non_text_artwork_region(img, rect) is True


def test_low_contrast_flat_hair_strand_is_filtered_while_colored_text_is_kept() -> None:
    """Case #3: faint anti-aliased hair strand on flat beige hair vs colored text on flat art."""
    hair = np.full((100, 100, 3), (198, 191, 186), dtype=np.uint8)
    cv2.line(hair, (66, 10), (62, 90), (138, 132, 128), 1, cv2.LINE_AA)
    rect = PixelRect(x=30, y=25, width=40, height=50)
    assert is_low_contrast_flat_artwork(hair, rect) is True
    assert is_non_text_artwork_region(hair, rect) is True

    # Colored pastel/pink SFX on the same beige background -> must stay
    colored = np.full((100, 100, 3), (198, 191, 186), dtype=np.uint8)
    cv2.putText(colored, "A", (38, 66), cv2.FONT_HERSHEY_SIMPLEX, 1.1, (220, 60, 120), 3)
    assert is_low_contrast_flat_artwork(colored, rect) is False


def test_pre_merge_filter_prevents_chin_linework_from_merging_into_title_block() -> None:
    """Case #4: chin/eyebrow thin linework above a title block is dropped before merging."""
    img = np.full((260, 300, 3), (255, 255, 255), dtype=np.uint8)
    # Anime skin chin region above title with thin dark jawline/mouth line
    cv2.rectangle(img, (70, 20), (210, 95), (248, 214, 200), -1)
    cv2.line(img, (70, 62), (210, 66), (25, 25, 25), 2)
    chin_rect = PixelRect(x=105, y=40, width=70, height=48)

    # Bold colored title block 22px below the chin box (within _merge_adjacent_blocks max_gap=40)
    cv2.putText(img, "TITLE", (55, 165), cv2.FONT_HERSHEY_SIMPLEX, 2.0, (225, 55, 90), 8)
    title_rect = PixelRect(x=48, y=110, width=204, height=70)

    prob = np.zeros(img.shape[:2], dtype=np.float32)
    prob[chin_rect.y + 4 : chin_rect.y + chin_rect.height - 4,
         chin_rect.x + 4 : chin_rect.x + chin_rect.width - 4] = 0.80
    prob[title_rect.y + 4 : title_rect.y + title_rect.height - 4,
         title_rect.x + 4 : title_rect.x + title_rect.width - 4] = 0.92

    class _StubCTD:
        def detect(self, image_rgb: np.ndarray) -> DetectionResult:
            h, w = image_rgb.shape[:2]
            return DetectionResult(
                mask_probability=prob.copy(),
                blocks=[
                    DetectedBlock(rect=chin_rect, confidence=0.75),
                    DetectedBlock(rect=title_rect, confidence=0.94),
                ],
                scale=LetterboxTransform(w, h, 1024, min(1024 / w, 1024 / h), 0, 0),
            )

    hybrid = HybridTextDetector(ctd_detector=_StubCTD(), paddle_engine=None)  # type: ignore[arg-type]
    result = hybrid.detect(img)
    assert len(result.blocks) == 1
    assert result.blocks[0].rect == title_rect


def test_tiny_7x7_fold_box_and_hair_corner_highlight_and_chin_blob_are_filtered() -> None:
    # 7x7 micro-box (area 49 < 64) on anti-aliased 1px diagonal shirt-fold line -> filtered
    tiny_fold = np.full((60, 60, 3), (250, 250, 250), dtype=np.uint8)
    for offset in range(7):
        tiny_fold[20 + offset, 20 + offset] = (130, 130, 130)
    assert is_thin_artwork_linework(tiny_fold, PixelRect(x=20, y=20, width=7, height=7)) is True

    # Flat beige hair with tiny unoutlined white highlight in top-left corner + faint hair strand -> filtered
    hair = np.full((100, 100, 3), (198, 191, 186), dtype=np.uint8)
    cv2.circle(hair, (33, 28), 6, (255, 255, 255), -1)
    cv2.line(hair, (64, 25), (60, 75), (130, 125, 120), 1, cv2.LINE_AA)
    assert is_low_contrast_flat_artwork(hair, PixelRect(x=30, y=25, width=40, height=50)) is True

    # Chin/mouth pale skin blob inside a mask component -> filtered; bold red title letter -> kept
    face = np.full((140, 180, 3), (255, 240, 232), dtype=np.uint8)
    cv2.ellipse(face, (70, 50), (14, 5), 0, 0, 360, (225, 165, 160), -1)
    cv2.line(face, (30, 78), (70, 92), (30, 30, 30), 1)
    chin_rect = PixelRect(x=40, y=42, width=60, height=48)
    chin_mask = np.zeros((48, 60), dtype=np.uint8)
    cv2.ellipse(chin_mask, (30, 24), (24, 18), 0, 0, 360, 255, -1)
    assert is_non_text_mask_component(face, chin_rect, chin_mask) is True

    # Bold saturated red letter on the same pale skin -> must NOT be filtered
    title = np.full((140, 180, 3), (255, 240, 232), dtype=np.uint8)
    cv2.putText(title, "T", (52, 82), cv2.FONT_HERSHEY_SIMPLEX, 1.8, (235, 55, 85), 8)
    t_rect = PixelRect(x=46, y=38, width=48, height=52)
    t_mask = ((title[38:90, 46:94, 0] < 245) & (title[38:90, 46:94, 1] < 120)).astype(np.uint8) * 255
    assert is_non_text_mask_component(title, t_rect, t_mask) is False
