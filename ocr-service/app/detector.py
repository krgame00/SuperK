from __future__ import annotations

import logging
from collections.abc import Callable, Sequence
from typing import Protocol, Self, cast

import cv2
import numpy as np
from numpy.typing import NDArray

from app.detector_postprocess import (
    MAX_CLASS_OFFSET,
    BinaryMask,
    DetectedBlock,
    DetectionResult,
    FloatMask,
    LetterboxTransform,
    RgbImage,
    _binary_text_seed,
    _candidate_support_from_seed,
    _detect_skin_tattoos,
    _estimate_candidate_growth_radius,
    _extract_glow_and_chromatic,
    _extract_strokes_from_crop,
    _filter_paddle_only_components,
    _fuse_strokes_with_text_seed,
    _greedy_nms,
    _has_glyph_support,
    _is_plausible_text_block,
    _merge_adjacent_blocks,
    _suppress_contained_blocks,
    _overlay_text_evidence,
    _restrict_to_seed_vicinity,
    _xywh_to_xyxy,
    decode_yolo_blocks,
    non_max_suppression,
    prepare_input,
    restore_mask,
)
from app.model_store import ModelStore
from app.ort_utils import (
    create_cpu_inference_session,
    create_inference_session,
    get_inference_lock,
    is_gpu_device_error,
    is_gpu_suspended,
    mark_gpu_device_suspended,
)
from app.schemas import EvidenceSource, PixelRect, TextEvidenceRegion

__all__ = [
    "BinaryMask",
    "DetectedBlock",
    "DetectionResult",
    "FloatMask",
    "HybridTextDetector",
    "LOGGER",
    "LetterboxTransform",
    "MAX_CLASS_OFFSET",
    "RgbImage",
    "TextDetector",
    "_binary_text_seed",
    "_candidate_support_from_seed",
    "_detect_skin_tattoos",
    "_estimate_candidate_growth_radius",
    "_extract_glow_and_chromatic",
    "_extract_strokes_from_crop",
    "_filter_paddle_only_components",
    "_fuse_strokes_with_text_seed",
    "_greedy_nms",
    "_has_glyph_support",
    "_is_plausible_text_block",
    "_merge_adjacent_blocks",
    "_overlay_text_evidence",
    "_restrict_to_seed_vicinity",
    "_xywh_to_xyxy",
    "decode_yolo_blocks",
    "non_max_suppression",
    "prepare_input",
    "restore_mask",
]

LOGGER = logging.getLogger(__name__)


class _SessionInput(Protocol):
    name: str


class _Session(Protocol):
    def get_inputs(self) -> Sequence[_SessionInput]: ...

    def run(
        self,
        output_names: None,
        input_feed: dict[str, NDArray[np.float32]],
    ) -> Sequence[np.ndarray]: ...


class TextDetector:
    def __init__(self, model_store: ModelStore, input_size: int = 1024) -> None:
        fp16_path = model_store.model_dir / "ctd-fp16.onnx"
        if fp16_path.exists() and fp16_path.stat().st_size > 1000:
            model_path = fp16_path
        else:
            model_path = model_store.ensure("ctd-onnx")
        session = create_inference_session(model_path)
        self._set_session(
            cast("_Session", session),
            input_size,
            cpu_session_factory=lambda: cast(
                "_Session",
                create_cpu_inference_session(model_path),
            ),
        )

    @classmethod
    def from_session(
        cls,
        session: _Session,
        input_size: int = 1024,
        *,
        cpu_session_factory: Callable[[], _Session] | None = None,
    ) -> Self:
        detector = cls.__new__(cls)
        detector._set_session(session, input_size, cpu_session_factory=cpu_session_factory)
        return detector

    def _set_session(
        self,
        session: _Session,
        input_size: int,
        *,
        cpu_session_factory: Callable[[], _Session] | None = None,
    ) -> None:
        self.session = session
        self.input_size = input_size
        self.input_name = session.get_inputs()[0].name
        self._cpu_session_factory = cpu_session_factory
        self._cpu_fallback_used = False

    def unload(self) -> None:
        """Release ONNX session and DirectML D3D12 allocations."""
        self.session = None
        self._cpu_session_factory = None
        self._cpu_fallback_used = False

    @property
    def providers(self) -> list[str]:
        get_providers = getattr(self.session, "get_providers", None)
        if callable(get_providers):
            try:
                return list(get_providers())
            except Exception:
                return []
        return []

    def detect(self, image_rgb: RgbImage) -> DetectionResult:
        if image_rgb.ndim != 3 or image_rgb.shape[2] != 3:
            raise ValueError(f"expected HxWx3 RGB image, got {image_rgb.shape}")
        tensor, transform = prepare_input(image_rgb, self.input_size)
        if (
            is_gpu_suspended()
            and not self._cpu_fallback_used
            and self._cpu_session_factory is not None
            and any(p != "CPUExecutionProvider" for p in self.providers)
        ):
            self._cpu_fallback_used = True
            self.session = self._cpu_session_factory()
            self.input_name = self.session.get_inputs()[0].name

        try:
            with get_inference_lock():
                raw_boxes, raw_mask = self.session.run(
                None,
                {self.input_name: tensor},
            )
        except Exception as err:
            providers = self.providers
            can_fallback = (
                self._cpu_session_factory is not None
                and not self._cpu_fallback_used
                and (not providers or any(p != "CPUExecutionProvider" for p in providers))
            )
            if not can_fallback:
                raise
            if is_gpu_device_error(err):
                mark_gpu_device_suspended(err)
            LOGGER.warning(
                "TextDetector execution failed on providers %s (%s). Retrying on CPUExecutionProvider.",
                providers,
                err,
            )
            self._cpu_fallback_used = True
            self.session = self._cpu_session_factory()
            self.input_name = self.session.get_inputs()[0].name
            with get_inference_lock():
                raw_boxes, raw_mask = self.session.run(
                None,
                {self.input_name: tensor},
            )
        model_mask = np.asarray(raw_mask, dtype=np.float32).squeeze()
        if model_mask.ndim != 2:
            raise ValueError(f"expected 2D CTD mask, got {model_mask.shape}")
        probability = restore_mask(model_mask, transform)
        detections = non_max_suppression(
            np.asarray(raw_boxes, dtype=np.float32),
        )[0]
        blocks = decode_yolo_blocks(detections, transform)
        evidence_regions = [
            TextEvidenceRegion(
                id=f"ctd-{i}",
                rect=b.rect,
                polygon=None,
                source=EvidenceSource.CTD,
                confidence=b.confidence,
            )
            for i, b in enumerate(blocks)
        ]
        return DetectionResult(
            mask_probability=probability,
            blocks=blocks,
            scale=transform,
            evidence_regions=evidence_regions,
        )


class HybridTextDetector:
    def __init__(
        self,
        ctd_detector: TextDetector,
        paddle_engine: object | None = None,
        enable_color_sweep: bool = True,
    ) -> None:
        self.ctd_detector = ctd_detector
        self.paddle_engine = paddle_engine
        self.enable_color_sweep = enable_color_sweep

    def unload(self) -> None:
        """Release detector sessions and engines."""
        if self.ctd_detector and hasattr(self.ctd_detector, "unload"):
            try:
                self.ctd_detector.unload()
            except Exception:
                pass
        self.paddle_engine = None

    @classmethod
    def from_model_store(
        cls,
        model_store: ModelStore,
        input_size: int = 1024,
        enable_paddle: bool = True,
    ) -> Self:
        ctd = TextDetector(model_store, input_size=input_size)
        paddle = None
        if enable_paddle:
            try:
                from paddleocr import PaddleOCR
                paddle = PaddleOCR(use_gpu=False, use_angle_cls=True, lang="en", show_log=False)
            except (ImportError, RuntimeError, OSError):
                paddle = None
        return cls(ctd_detector=ctd, paddle_engine=paddle)

    def detect(self, image_rgb: RgbImage) -> DetectionResult:
        if image_rgb.ndim != 3 or image_rgb.shape[2] != 3:
            raise ValueError(f"expected HxWx3 RGB image, got {image_rgb.shape}")

        ctd_res = self.ctd_detector.detect(image_rgb)
        h, w = image_rgb.shape[:2]

        combined_prob = np.zeros((h, w), dtype=np.float32)

        # First merge vertically adjacent blocks to prevent inter-line gaps from dropping dialogue lines
        merged_blocks = _merge_adjacent_blocks(ctd_res.blocks, max_gap=40)

        # Recover unassigned high-confidence text clusters from segmentation probability
        prob = ctd_res.mask_probability
        seed_uncovered = (prob >= 0.25).astype(np.uint8) * 255
        for b in merged_blocks:
            seed_uncovered[b.rect.y : b.rect.y + b.rect.height, b.rect.x : b.rect.x + b.rect.width] = 0

        close_k = cv2.getStructuringElement(cv2.MORPH_RECT, (15, 25))
        uncovered_closed = cv2.morphologyEx(seed_uncovered, cv2.MORPH_CLOSE, close_k)
        num_cc, labels, stats, _ = cv2.connectedComponentsWithStats(uncovered_closed, connectivity=8)
        recovered_blocks: list[DetectedBlock] = []
        for i in range(1, num_cc):
            bx, by, bw, bh, area = stats[i]
            if area < 100 or min(bw, bh) < 8:
                continue
            crop = image_rgb[by : by + bh, bx : bx + bw]
            if crop.size == 0:
                continue
            crop_gray = cv2.cvtColor(crop, cv2.COLOR_RGB2GRAY)
            lap_var = float(cv2.Laplacian(crop_gray, cv2.CV_64F).var())
            crop_edges = cv2.Canny(crop_gray, 80, 160)
            edge_density = float(np.count_nonzero(crop_edges)) / max(crop_edges.size, 1)

            # Compute probability on the actual connected component mask rather than whole bounding box
            comp_mask = (labels[by : by + bh, bx : bx + bw] == i)
            if np.any(comp_mask):
                comp_prob = float(np.mean(prob[by : by + bh, bx : bx + bw][comp_mask]))
            else:
                comp_prob = float(np.mean(prob[by : by + bh, bx : bx + bw]))

            # Guard against face/skin false positives (blush hatching, eyes, lips)
            crop_ycrcb = cv2.cvtColor(crop, cv2.COLOR_RGB2YCrCb)
            crop_cr = crop_ycrcb[:, :, 1]
            crop_cb = crop_ycrcb[:, :, 2]
            crop_skin = (crop_cr >= 135) & (crop_cr <= 170) & (crop_cb >= 85) & (crop_cb <= 125)
            skin_ratio = float(np.count_nonzero(crop_skin)) / max(crop_skin.size, 1)

            is_valid_uncovered = lap_var > 120 and edge_density > 0.02 and comp_prob >= 0.25
            if skin_ratio > 0.25:
                is_valid_uncovered = is_valid_uncovered and lap_var > 2000.0 and edge_density > 0.08
            else:
                is_valid_uncovered = is_valid_uncovered and lap_var > 300.0

            if is_valid_uncovered:
                pad = 6
                rx = max(0, bx - pad)
                ry = max(0, by - pad)
                rw = min(w - rx, bw + pad * 2)
                rh = min(h - ry, bh + pad * 2)
                candidate_block = DetectedBlock(
                    rect=PixelRect(x=rx, y=ry, width=rw, height=rh),
                    confidence=comp_prob,
                )
                if _has_glyph_support(prob, candidate_block):
                    recovered_blocks.append(candidate_block)


        if recovered_blocks:
            merged_blocks = _merge_adjacent_blocks(merged_blocks + recovered_blocks, max_gap=30)

        # Filter low-confidence blocks with almost zero text seed (e.g. spurious character line/hair detections)
        filtered_blocks: list[DetectedBlock] = []
        for b in merged_blocks:
            pad = 6
            bx1 = max(0, b.rect.x - pad)
            by1 = max(0, b.rect.y - pad)
            bx2 = min(w, b.rect.x + b.rect.width + pad)
            by2 = min(h, b.rect.y + b.rect.height + pad)
            local_prob = ctd_res.mask_probability[by1:by2, bx1:bx2]
            local_seed = _binary_text_seed(local_prob, threshold=0.25)
            if not np.any(local_seed):
                continue
            filtered_blocks.append(b)
        merged_blocks = filtered_blocks

        combined_blocks = list(merged_blocks)
        evidence_regions: list[TextEvidenceRegion] = [
            TextEvidenceRegion(
                id=f"ctd-{i}",
                rect=b.rect,
                polygon=None,
                source=EvidenceSource.CTD,
                confidence=b.confidence,
                text_supported=_has_glyph_support(ctd_res.mask_probability, b),
            )
            for i, b in enumerate(merged_blocks)
        ]

        # Process all blocks with seed-anchored stroke extraction and artwork leak protection
        for b in merged_blocks:
            pad = 6
            bx1 = max(0, b.rect.x - pad)
            by1 = max(0, b.rect.y - pad)
            bx2 = min(w, b.rect.x + b.rect.width + pad)
            by2 = min(h, b.rect.y + b.rect.height + pad)
            crop = image_rgb[by1:by2, bx1:bx2]
            if crop.size > 0:
                local_prob = ctd_res.mask_probability[by1:by2, bx1:bx2]
                # Tightened from 0.18 → 0.25 to reduce artwork noise inside blocks
                seed = _binary_text_seed(local_prob, threshold=0.25)

                # Edge-density pre-filter: heavy artwork crops use seed-only mode
                crop_gray = cv2.cvtColor(crop, cv2.COLOR_RGB2GRAY)
                crop_edges = cv2.Canny(crop_gray, 80, 160)
                crop_edge_density = float(np.count_nonzero(crop_edges)) / max(crop_edges.size, 1)

                if crop_edge_density > 0.45:
                    # High edge density → artwork region, use conservative seed-only
                    if np.count_nonzero(seed) > 0:
                        radius = min(2, _estimate_candidate_growth_radius(seed))
                        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (radius * 2 + 1, radius * 2 + 1))
                        grown = cv2.dilate(seed, kernel, iterations=1)
                        combined_prob[by1:by2, bx1:bx2] = np.maximum(
                            combined_prob[by1:by2, bx1:bx2],
                            (grown > 0).astype(np.float32) * 0.90,
                        )
                    continue

                if np.count_nonzero(seed) >= 0.10 * seed.size:
                    # CTD already seeds this crop densely; trust its probability
                    # instead of stamping extracted strokes over it.
                    combined_prob[by1:by2, bx1:bx2] = np.maximum(
                        combined_prob[by1:by2, bx1:bx2],
                        local_prob,
                    )
                    continue

                candidate = _extract_strokes_from_crop(crop)

                # Check for bright text core and colored glow (e.g. cyan, magenta, warm gold)
                crop_border = np.concatenate([crop_gray[0, :], crop_gray[-1, :], crop_gray[:, 0], crop_gray[:, -1]])
                ctd_bg_val = float(np.median(crop_border))
                glow_raw = _extract_glow_and_chromatic(crop, ctd_bg_val)

                # Restrict glow candidate to within 8px of seed pixels
                glow_candidate = _restrict_to_seed_vicinity(glow_raw, seed, max_distance=8.0)
                candidate = np.maximum(candidate, glow_candidate)

                fused = _fuse_strokes_with_text_seed(candidate, seed, support_radius=3)

                # SAFETY CHECK: Tightened from 55% → 40% — artwork leaks earlier
                if np.count_nonzero(fused) > 0:
                    if np.count_nonzero(fused) / fused.size > 0.40:
                        # Stroke fusion saturated the crop, so the strokes carry
                        # no trustworthy shape; keep the CTD seed plus glow.
                        fused = np.maximum(seed, glow_candidate)
                        combined_prob[by1:by2, bx1:bx2] = np.maximum(
                            combined_prob[by1:by2, bx1:bx2],
                            local_prob,
                        )
                        _overlay_text_evidence(
                            combined_prob,
                            by1,
                            by2,
                            bx1,
                            bx2,
                            glow_candidate,
                            local_prob,
                        )
                    else:
                        radius = min(3, _estimate_candidate_growth_radius(fused))
                        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (radius * 2 + 1, radius * 2 + 1))
                        grown = cv2.dilate(fused, kernel, iterations=1)
                        combined_prob[by1:by2, bx1:bx2] = np.maximum(
                            combined_prob[by1:by2, bx1:bx2],
                            local_prob,
                        )
                        _overlay_text_evidence(
                            combined_prob,
                            by1,
                            by2,
                            bx1,
                            bx2,
                            grown,
                            local_prob,
                        )
                elif np.count_nonzero(seed) > 0:
                    combined_prob[by1:by2, bx1:bx2] = np.maximum(
                        combined_prob[by1:by2, bx1:bx2],
                        local_prob,
                    )

        # PaddleOCR multi-angle text line recognition (conservative, supporting evidence)
        if self.paddle_engine is not None:
            try:
                paddle_res = self.paddle_engine.ocr(image_rgb, cls=True)
                if paddle_res and paddle_res[0]:
                    for line in paddle_res[0]:
                        box, (_text, conf) = line
                        pts = np.array(box, dtype=np.int32)
                        bx, by, bw, bh = cv2.boundingRect(pts)
                        pad = 6
                        bx1 = max(0, bx - pad)
                        by1 = max(0, by - pad)
                        bx2 = min(w, bx + bw + pad)
                        by2 = min(h, by + bh + pad)

                        # Covered boxes only corroborate existing evidence. Stamping and
                        # re-blocking them flooded blocks 23->96 with paddle on (2026-11-18
                        # page sweep) and flipped a user-repaired region back to review.
                        # Uncovered areas keep the additive stamps, regions, and blocks below.
                        box_area = max((bx2 - bx1) * (by2 - by1), 1)
                        covered = 0
                        for ev in evidence_regions:
                            ox1 = max(bx1, ev.rect.x)
                            oy1 = max(by1, ev.rect.y)
                            ox2 = min(bx2, ev.rect.x + ev.rect.width)
                            oy2 = min(by2, ev.rect.y + ev.rect.height)
                            if ox2 > ox1 and oy2 > oy1:
                                ev.source = EvidenceSource.BOTH
                                ev.confidence = max(ev.confidence, float(conf))
                                covered += (ox2 - ox1) * (oy2 - oy1)
                        if covered * 2 >= box_area:
                            continue

                        crop = image_rgb[by1:by2, bx1:bx2]
                        if crop.size > 0:
                            local_prob = ctd_res.mask_probability[by1:by2, bx1:bx2]
                            seed = _binary_text_seed(local_prob, threshold=0.35)
                            candidate = _extract_strokes_from_crop(crop)
                            crop_gray = cv2.cvtColor(crop, cv2.COLOR_RGB2GRAY)
                            crop_border = np.concatenate(
                                [
                                    crop_gray[0, :],
                                    crop_gray[-1, :],
                                    crop_gray[:, 0],
                                    crop_gray[:, -1],
                                ]
                            )
                            paddle_bg_val = float(np.median(crop_border))
                            glow_raw = _extract_glow_and_chromatic(crop, paddle_bg_val)
                            candidate = np.maximum(candidate, glow_raw)
                            if np.count_nonzero(seed) > 0:
                                fused = _fuse_strokes_with_text_seed(candidate, seed, support_radius=3)
                                if np.count_nonzero(fused) > 0:
                                    radius = _estimate_candidate_growth_radius(fused)
                                    k_size = radius * 2 + 1
                                    kernel = cv2.getStructuringElement(
                                        cv2.MORPH_ELLIPSE, (k_size, k_size)
                                    )
                                    grown = cv2.dilate(fused, kernel, iterations=1)
                                    combined_prob[by1:by2, bx1:bx2] = np.maximum(
                                        combined_prob[by1:by2, bx1:bx2],
                                        local_prob,
                                    )
                                    _overlay_text_evidence(
                                        combined_prob,
                                        by1,
                                        by2,
                                        bx1,
                                        bx2,
                                        grown,
                                        local_prob,
                                    )
                            else:
                                filtered = _filter_paddle_only_components(candidate)
                                if np.count_nonzero(filtered) >= 3:
                                    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
                                    grown = cv2.dilate(filtered, kernel, iterations=1)
                                    combined_prob[by1:by2, bx1:bx2] = np.maximum(
                                        combined_prob[by1:by2, bx1:bx2],
                                        (grown > 0).astype(np.float32) * 0.95,
                                    )

                        poly = [(int(p[0]), int(p[1])) for p in pts] if pts is not None and len(pts) > 0 else None
                        if float(conf) >= 0.35:
                            evidence_regions.append(
                                TextEvidenceRegion(
                                    id=f"paddle-{len(evidence_regions)}",
                                    rect=PixelRect(x=bx1, y=by1, width=bx2 - bx1, height=by2 - by1),
                                    polygon=poly,
                                    source=EvidenceSource.PADDLE,
                                    confidence=float(conf),
                                    text_supported=float(conf) >= 0.85 and any(c.isalnum() for c in str(_text)),
                                )
                            )

                        combined_blocks.append(
                            DetectedBlock(
                                rect=PixelRect(x=bx1, y=by1, width=bx2 - bx1, height=by2 - by1),
                                confidence=float(conf),
                            )
                        )
            except Exception:
                LOGGER.debug("PaddleOCR text detection failed", exc_info=True)

        # Skin-tone marks are supporting evidence only. Eyes, mouths, hairlines,
        # and garment seams can look identical to dark text strokes on skin, so
        # never promote them without CTD/Paddle evidence nearby.
        tattoo_mask = _detect_skin_tattoos(image_rgb)
        text_evidence = _binary_text_seed(combined_prob, threshold=0.35)
        corroborated_tattoos = _fuse_strokes_with_text_seed(
            tattoo_mask,
            text_evidence,
            support_radius=3,
        )
        if np.count_nonzero(corroborated_tattoos) > 0:
            combined_prob = np.maximum(
                combined_prob,
                (corroborated_tattoos > 0).astype(np.float32) * 0.90,
            )
            num_t, _, t_stats, _ = cv2.connectedComponentsWithStats(
                corroborated_tattoos,
                connectivity=8,
            )
            for t_id in range(1, num_t):
                tx = int(t_stats[t_id, cv2.CC_STAT_LEFT])
                ty = int(t_stats[t_id, cv2.CC_STAT_TOP])
                tw = int(t_stats[t_id, cv2.CC_STAT_WIDTH])
                th = int(t_stats[t_id, cv2.CC_STAT_HEIGHT])
                if t_stats[t_id, cv2.CC_STAT_AREA] >= 30:
                    combined_blocks.append(
                        DetectedBlock(
                            rect=PixelRect(x=tx, y=ty, width=tw, height=th),
                            confidence=0.75,
                        )
                    )


        combined_blocks = _suppress_contained_blocks(
            combined_blocks,
            containment_threshold=0.90,
        )

        return DetectionResult(
            mask_probability=combined_prob,
            blocks=combined_blocks,
            scale=ctd_res.scale,
            evidence_regions=evidence_regions,
        )
