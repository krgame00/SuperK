from __future__ import annotations

import json
from pathlib import Path

import cv2
import numpy as np

from app.detector import DetectedBlock, DetectionResult, LetterboxTransform
from app.schemas import PixelRect
from scripts.benchmark_detector import evaluate_boxes
from scripts.export_golden_draft import (
    boxes_from_detection,
    export_golden_drafts,
    render_preview_image,
)


class _StubDetector:
    def __init__(self, blocks_by_width: dict[int, list[DetectedBlock]]) -> None:
        self._blocks_by_width = blocks_by_width
        self.calls = 0

    def detect(self, rgb: np.ndarray) -> DetectionResult:
        self.calls += 1
        h, w = rgb.shape[:2]
        blocks = self._blocks_by_width.get(w, [])
        return DetectionResult(
            mask_probability=np.zeros((h, w), dtype=np.float32),
            blocks=blocks,
            scale=LetterboxTransform(w, h, 1024, min(1024 / w, 1024 / h), 0, 0),
        )


def _write_test_png(path: Path, width: int, height: int) -> None:
    img = np.full((height, width, 3), 245, dtype=np.uint8)
    cv2.imwrite(str(path), img)


def test_boxes_from_detection_sorts_deterministically_and_filters_min_conf() -> None:
    det = DetectionResult(
        mask_probability=np.zeros((200, 200), dtype=np.float32),
        blocks=[
            DetectedBlock(rect=PixelRect(x=10, y=80, width=40, height=20), confidence=0.92),
            DetectedBlock(rect=PixelRect(x=120, y=20, width=50, height=30), confidence=0.88),
            DetectedBlock(rect=PixelRect(x=20, y=20, width=30, height=25), confidence=0.35),
        ],
        scale=LetterboxTransform(200, 200, 1024, 1.0, 0, 0),
    )

    boxes, confs = boxes_from_detection(det, min_conf=0.5)
    assert boxes == [[120, 20, 170, 50], [10, 80, 50, 100]]
    assert confs == [0.88, 0.92]


def test_export_golden_drafts_writes_benchmark_compatible_json_and_preview(tmp_path: Path) -> None:
    _write_test_png(tmp_path / "01_dialogue.png", 320, 400)
    _write_test_png(tmp_path / "02_text_free.png", 300, 400)

    detector = _StubDetector(
        {
            320: [
                DetectedBlock(rect=PixelRect(x=40, y=50, width=100, height=60), confidence=0.95),
            ],
            300: [],
        }
    )

    rows = export_golden_drafts(tmp_path, detector=detector)
    assert len(rows) == 2
    assert detector.calls == 2

    json_1 = tmp_path / "01_dialogue.json"
    json_2 = tmp_path / "02_text_free.json"
    assert json_1.exists()
    assert json_2.exists()

    payload_1 = json.loads(json_1.read_text(encoding="utf-8"))
    assert payload_1["status"] == "draft"
    assert payload_1["image"] == "01_dialogue.png"
    assert payload_1["width"] == 320
    assert payload_1["height"] == 400
    assert payload_1["boxes"] == [[40, 50, 140, 110]]
    assert payload_1["draft_confidences"] == [0.95]

    # Compatible with benchmark_detector.py ground-truth evaluation
    gt_boxes = [tuple(int(v) for v in box[:4]) for box in payload_1["boxes"]]
    assert evaluate_boxes(gt_boxes, gt_boxes) == (1.0, 1.0, 1.0)

    payload_2 = json.loads(json_2.read_text(encoding="utf-8"))
    assert payload_2["boxes"] == []

    preview_1 = tmp_path / "_previews" / "01_dialogue_preview.png"
    preview_2 = tmp_path / "_previews" / "02_text_free_preview.png"
    assert preview_1.exists()
    assert preview_2.exists()
    loaded_preview = cv2.imread(str(preview_1))
    assert loaded_preview is not None
    assert loaded_preview.shape == (400, 320, 3)


def test_export_golden_drafts_preserves_existing_json_unless_overwrite(tmp_path: Path) -> None:
    _write_test_png(tmp_path / "01_page.png", 320, 400)
    existing_json = tmp_path / "01_page.json"
    reviewed_payload = {"status": "reviewed", "boxes": [[10, 10, 80, 90]]}
    existing_json.write_text(json.dumps(reviewed_payload), encoding="utf-8")

    detector = _StubDetector(
        {
            320: [
                DetectedBlock(rect=PixelRect(x=100, y=100, width=50, height=50), confidence=0.9),
            ]
        }
    )

    rows_preserved = export_golden_drafts(tmp_path, detector=detector, overwrite=False)
    assert len(rows_preserved) == 1
    assert rows_preserved[0].skipped_existing_json is True
    assert detector.calls == 0
    assert json.loads(existing_json.read_text(encoding="utf-8")) == reviewed_payload
    assert (tmp_path / "_previews" / "01_page_preview.png").exists()

    rows_overwritten = export_golden_drafts(tmp_path, detector=detector, overwrite=True)
    assert len(rows_overwritten) == 1
    assert rows_overwritten[0].skipped_existing_json is False
    assert detector.calls == 1
    assert json.loads(existing_json.read_text(encoding="utf-8"))["boxes"] == [[100, 100, 150, 150]]


def test_render_preview_image_does_not_mutate_input() -> None:
    rgb = np.full((240, 200, 3), 255, dtype=np.uint8)
    before = rgb.copy()
    rendered = render_preview_image(rgb, [[20, 20, 120, 80]], [0.91])
    assert np.array_equal(rgb, before)
    assert rendered.shape == rgb.shape
    assert not np.array_equal(rendered, before)
