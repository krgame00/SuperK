"""Regression tests for Non-Text Artwork Filter v3 (`artwork_lineart_filters.py`)."""

from __future__ import annotations

import cv2
import numpy as np

from app.artwork_lineart_filters import (
    is_continuing_dark_bar_on_screentone,
    is_continuing_single_stroke_fragment,
    is_tiny_eye_or_oval_in_artwork,
)
from app.artwork_silhouette import is_non_text_artwork_region
from app.schemas import PixelRect


def _fill_screentone(img: np.ndarray, step: int = 4) -> None:
    """Fill an RGB canvas with a classic B&W manga halftone dot grid."""
    h, w = img.shape[:2]
    for y in range(0, h, step):
        offset = (step // 2) if ((y // step) % 2 == 1) else 0
        for x in range(offset, w, step):
            img[y : y + 2, x : x + 2] = (15, 15, 15)


def test_diagonal_dark_beam_with_white_highlight_on_screentone_is_filtered() -> None:
    """Matches screenshots #1 and #2: dark railing beam + white stripe over halftone."""
    img = np.full((240, 340, 3), 255, dtype=np.uint8)
    _fill_screentone(img, step=4)
    # Thick black diagonal architectural beam extending far outside the candidate box
    cv2.line(img, (0, 145), (340, 65), (10, 10, 10), 22)
    # Open white highlight stripe right below the black beam (not an enclosed glyph counter)
    cv2.line(img, (0, 158), (340, 78), (252, 252, 252), 5)

    rect = PixelRect(x=95, y=82, width=115, height=58)
    mask = np.zeros(img.shape[:2], dtype=np.uint8)
    mask[rect.y + 4 : rect.y + rect.height - 4, rect.x + 4 : rect.x + rect.width - 4] = 255

    assert is_continuing_dark_bar_on_screentone(img, rect, mask) is True
    assert is_non_text_artwork_region(img, rect, mask) is True


def test_white_text_on_dark_bar_over_screentone_is_not_filtered() -> None:
    """White-on-dark lettering has enclosed bright counters and must be preserved."""
    img = np.full((220, 300, 3), 255, dtype=np.uint8)
    _fill_screentone(img, step=4)
    cv2.rectangle(img, (10, 70), (290, 150), (12, 12, 12), -1)
    cv2.putText(img, "AB", (85, 132), cv2.FONT_HERSHEY_SIMPLEX, 1.8, (252, 252, 252), 5, cv2.LINE_AA)
    rect = PixelRect(x=75, y=74, width=130, height=70)

    assert is_continuing_dark_bar_on_screentone(img, rect) is False
    assert is_non_text_artwork_region(img, rect) is False


def test_single_stroke_of_manga_shock_burst_mark_is_filtered() -> None:
    """Matches screenshot #6: tiny box on 1 solid stroke of a shock-burst wedge."""
    img = np.full((180, 180, 3), 255, dtype=np.uint8)
    # Draw a 3px-thick manga shock-burst wedge polygon extending outside the tiny box
    pts = np.array([[50, 90], [95, 55], [108, 72], [65, 108]], dtype=np.int32)
    cv2.polylines(img, [pts], isClosed=True, color=(12, 12, 12), thickness=3)

    # Tiny box framing only one diagonal edge of the wedge
    rect = PixelRect(x=54, y=68, width=22, height=28)
    assert is_continuing_single_stroke_fragment(img, rect) is True
    assert is_non_text_artwork_region(img, rect) is True


def test_isolated_single_stroke_character_in_speech_bubble_is_not_filtered() -> None:
    """Real isolated single-stroke glyphs (e.g. '一', 'ノ', '/') must stay."""
    img = np.full((160, 160, 3), 255, dtype=np.uint8)
    cv2.line(img, (68, 70), (84, 90), (12, 12, 12), 3)
    rect = PixelRect(x=62, y=64, width=28, height=32)

    assert is_continuing_single_stroke_fragment(img, rect) is False
    assert is_non_text_artwork_region(img, rect) is False


def test_tiny_character_eye_in_dense_manga_face_is_filtered() -> None:
    """Matches screenshot #8: tiny oval pupil/iris surrounded by eyelid and screentone hair."""
    img = np.full((180, 180, 3), 255, dtype=np.uint8)
    # Screentone hair above/left of face
    _fill_screentone(img[:110, :150], step=3)
    # Clear face interior behind eye
    cv2.ellipse(img, (90, 105), (42, 48), 0, 0, 360, (255, 255, 255), -1)
    # Upper eyelid + lash arc entering the eye box and extending outside
    cv2.ellipse(img, (92, 96), (22, 10), 10, 190, 355, (10, 10, 10), 3)
    # Character pupil oval with white eye glint inside
    cv2.ellipse(img, (90, 102), (7, 10), 0, 0, 360, (12, 12, 12), -1)
    cv2.circle(img, (88, 99), 3, (252, 252, 252), -1)
    # Blush hatch lines below eye
    for x in range(68, 114, 8):
        cv2.line(img, (x, 120), (x - 3, 132), (20, 20, 20), 2)

    rect = PixelRect(x=78, y=88, width=26, height=28)
    assert is_tiny_eye_or_oval_in_artwork(img, rect) is True
    assert is_non_text_artwork_region(img, rect) is True


def test_isolated_small_letter_o_inside_white_speech_bubble_is_not_filtered() -> None:
    """A real small 'O' / '0' / '。' inside a white speech bubble must NOT be filtered."""
    img = np.full((180, 180, 3), 255, dtype=np.uint8)
    cv2.ellipse(img, (90, 90), (7, 9), 0, 0, 360, (12, 12, 12), 3)
    rect = PixelRect(x=76, y=76, width=28, height=28)

    assert is_tiny_eye_or_oval_in_artwork(img, rect) is False
    assert is_non_text_artwork_region(img, rect) is False


def test_white_haloed_o_on_screentone_artwork_is_not_filtered() -> None:
    """A small 'O' with a clean white halo over dense screentone SFX must NOT be filtered."""
    img = np.full((180, 180, 3), 255, dtype=np.uint8)
    _fill_screentone(img, step=3)
    # Thick white halo around the letter keeps the immediate 4px outer ring clean
    cv2.circle(img, (90, 90), 24, (255, 255, 255), -1)
    cv2.ellipse(img, (90, 90), (7, 9), 0, 0, 360, (12, 12, 12), 3)
    rect = PixelRect(x=76, y=76, width=28, height=28)

    assert is_tiny_eye_or_oval_in_artwork(img, rect) is False
    assert is_non_text_artwork_region(img, rect) is False
