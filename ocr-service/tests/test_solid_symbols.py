"""Unit tests for peeling solid non-text symbol blobs out of region masks."""

import cv2
import numpy as np

from app.solid_symbols import peel_solid_symbols


def _ink(mask: np.ndarray) -> np.ndarray:
    return (mask > 0).astype(np.uint8)


def _canvas() -> np.ndarray:
    return np.zeros((60, 60), np.uint8)


def _draw_ring(canvas: np.ndarray, cx: int, cy: int, radius: int) -> None:
    # Glyph-like shape: thick outline with a real counter (hole) inside.
    cv2.circle(canvas, (cx, cy), radius, 255, thickness=4, lineType=cv2.LINE_8)


def _draw_solid_blob(canvas: np.ndarray, cx: int, cy: int, rx: int, ry: int) -> None:
    cv2.ellipse(canvas, (cx, cy), (rx, ry), 0, 0, 360, 255, thickness=-1)


def test_glyph_with_counter_stays_in_text_mask() -> None:
    canvas = _canvas()
    _draw_ring(canvas, 20, 20, 10)

    text, symbols = peel_solid_symbols(canvas)

    assert _ink(symbols).sum() == 0
    assert np.array_equal(_ink(text), _ink(canvas))


def _draw_text_bars(canvas: np.ndarray, rows: int = 4) -> None:
    # Thin dialogue-like strokes so the region ink is text-dominated.
    for row in range(rows):
        y = 8 + row * 13
        canvas[y : y + 4, 6:46] = 255


def test_solid_note_head_is_peeled_to_symbols() -> None:
    canvas = _canvas()
    for row in range(3):
        y = 6 + row * 11
        canvas[y : y + 4, 6:50] = 255
    _draw_solid_blob(canvas, 30, 48, 13, 10)

    text, symbols = peel_solid_symbols(canvas)

    expected_note = _canvas()
    _draw_solid_blob(expected_note, 30, 48, 13, 10)
    assert np.array_equal(_ink(symbols), _ink(expected_note))
    assert np.array_equal(_ink(text), _ink(canvas) - _ink(symbols))


def test_thin_stroke_stays_in_text_mask() -> None:
    canvas = _canvas()
    canvas[10:40, 28:32] = 255  # 4x30 vertical bar: stroke-like, min side < 11

    text, symbols = peel_solid_symbols(canvas)

    assert _ink(symbols).sum() == 0
    assert np.array_equal(_ink(text), _ink(canvas))


def test_small_dot_stays_in_text_mask() -> None:
    canvas = _canvas()
    canvas[28:36, 28:36] = 255  # 8x8 blob: area below the symbol floor

    text, symbols = peel_solid_symbols(canvas)

    assert _ink(symbols).sum() == 0
    assert np.array_equal(_ink(text), _ink(canvas))


def test_partition_preserves_every_mask_pixel() -> None:
    canvas = _canvas()
    _draw_ring(canvas, 18, 20, 9)
    _draw_solid_blob(canvas, 42, 38, 12, 9)
    canvas[44:56, 8:12] = 255

    text, symbols = peel_solid_symbols(canvas)

    assert np.array_equal(
        np.maximum(_ink(text), _ink(symbols)),
        _ink(canvas),
    )


def test_rescued_zone_fill_is_never_peeled() -> None:
    canvas = _canvas()
    canvas[10:50, 10:50] = 255  # 40x40 rescue envelope fill: one solid blob
    keep = np.zeros_like(canvas)
    keep[10:50, 10:50] = 255

    text, symbols = peel_solid_symbols(canvas, keep_mask=keep)

    assert _ink(symbols).sum() == 0
    assert np.array_equal(_ink(text), _ink(canvas))


def test_rescued_pixels_stay_in_text_while_symbols_still_peel() -> None:
    canvas = _canvas()
    _draw_solid_blob(canvas, 16, 40, 10, 8)  # solid note head, not rescued
    canvas[8:30, 34:48] = 255  # rescued envelope fill on the right (14x22)
    keep = np.zeros_like(canvas)
    keep[8:30, 34:48] = 255

    text, symbols = peel_solid_symbols(canvas, keep_mask=keep)

    assert np.array_equal(_ink(symbols), _ink(_draw_note_only()))
    assert np.array_equal(_ink(text), _ink(canvas) - _ink(symbols))


def _draw_note_only() -> np.ndarray:
    canvas = _canvas()
    _draw_solid_blob(canvas, 16, 40, 10, 8)
    return canvas


def test_empty_region_yields_empty_masks() -> None:
    text, symbols = peel_solid_symbols(np.zeros((40, 40), np.uint8))
    assert _ink(text).sum() == 0
    assert _ink(symbols).sum() == 0


def test_elongated_dilated_text_column_is_not_peeled() -> None:
    canvas = np.zeros((350, 160), np.uint8)
    # Exact joined-balloon geometry from region-2: two dilated vertical columns.
    canvas[10:172, 85:146] = 255  # 61x162 (smaller column, share < 0.5)
    canvas[156:335, 8:71] = 255   # 63x179 (larger column)

    text, symbols = peel_solid_symbols(canvas)

    assert _ink(symbols).sum() == 0
    assert np.array_equal(_ink(text), _ink(canvas))


def test_compact_dilated_cjk_glyphs_are_not_peeled_when_image_provided() -> None:
    image = np.full((120, 140, 3), 255, dtype=np.uint8)
    mask = np.zeros((120, 140), dtype=np.uint8)
    # Smaller compact dilated blob (44x48, within MAX_AREA/MAX_SIDE/MAX_ASPECT)
    # covering multiple separate thin glyph strokes on white background.
    for row in range(3):
        y = 18 + row * 12
        for col in range(3):
            x = 20 + col * 12
            image[y : y + 3, x : x + 8] = 10
            image[y : y + 8, x + 3 : x + 5] = 10
    mask[12:60, 16:60] = 255
    # Larger second blob so the compact blob's region share is below 0.5.
    mask[10:110, 74:134] = 255

    text, symbols = peel_solid_symbols(mask, image_rgb=image)

    assert _ink(symbols).sum() == 0
    assert np.array_equal(_ink(text), _ink(mask))


def test_real_solid_heart_or_note_in_image_is_still_peeled() -> None:
    image = np.full((100, 120, 3), 255, dtype=np.uint8)
    mask = np.zeros((100, 120), dtype=np.uint8)
    # Real solid black ellipse (24x20) dilated by ~3px in region_mask.
    cv2.ellipse(image, (28, 45), (12, 10), 0, 0, 360, (10, 10, 10), thickness=-1)
    cv2.ellipse(mask, (28, 45), (15, 13), 0, 0, 360, 255, thickness=-1)
    expected_sym = mask.copy()
    # Adjacent text strokes so symbol share < 0.5.
    for row in range(4):
        y = 16 + row * 18
        image[y : y + 5, 58:110] = 15
        mask[y : y + 8, 56:112] = 255

    text, symbols = peel_solid_symbols(mask, image_rgb=image)

    assert np.array_equal(_ink(symbols), _ink(expected_sym))
    assert np.array_equal(_ink(text), _ink(mask) - _ink(expected_sym))


def test_hollow_ring_glyph_in_dilated_blob_is_not_peeled_with_image() -> None:
    image = np.full((100, 120, 3), 255, dtype=np.uint8)
    mask = np.zeros((100, 120), dtype=np.uint8)
    # Single glyph with an enclosed counter (e.g., bold 'O' / '口') whose mask was dilated solid.
    cv2.rectangle(image, (18, 22), (46, 52), (10, 10, 10), thickness=5)
    mask[16:58, 12:52] = 255
    # Larger second blob so the hollow glyph blob stays under 0.5 share.
    mask[10:94, 62:114] = 255

    text, symbols = peel_solid_symbols(mask, image_rgb=image)

    assert _ink(symbols).sum() == 0
    assert np.array_equal(_ink(text), _ink(mask))
