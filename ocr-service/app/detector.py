from __future__ import annotations

import logging
from collections.abc import Callable, Sequence
from typing import Protocol, Self, cast

import numpy as np
from numpy.typing import NDArray

from app.artwork_silhouette import is_non_text_artwork_region
from app.detector_hybrid_stages import (
    _apply_corroborated_skin_tattoos,
    _apply_paddle_evidence,
    _precompute_paddle_page_det,
    _recover_uncovered_blocks,
    _stamp_ctd_block_evidence,
)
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
    _overlay_text_evidence,
    _restrict_to_seed_vicinity,
    _suppress_contained_blocks,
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
from app.text_verification_gate import TextVerificationGate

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


def _overlaps_any_rect(
    rect: PixelRect,
    candidates: Sequence[PixelRect],
    *,
    iou_threshold: float = 0.25,
    min_overlap_threshold: float = 0.60,
) -> bool:
    ax1, ay1 = rect.x, rect.y
    ax2, ay2 = rect.x + rect.width, rect.y + rect.height
    area_a = max(1, rect.width * rect.height)
    for other in candidates:
        bx1, by1 = other.x, other.y
        bx2, by2 = other.x + other.width, other.y + other.height
        ox1, oy1 = max(ax1, bx1), max(ay1, by1)
        ox2, oy2 = min(ax2, bx2), min(ay2, by2)
        if ox2 <= ox1 or oy2 <= oy1:
            continue
        inter = (ox2 - ox1) * (oy2 - oy1)
        area_b = max(1, other.width * other.height)
        iou = float(inter) / float(max(area_a + area_b - inter, 1))
        min_ratio = float(inter) / float(min(area_a, area_b))
        if iou >= iou_threshold or min_ratio >= min_overlap_threshold:
            return True
    return False


class HybridTextDetector:
    def __init__(
        self,
        ctd_detector: TextDetector,
        paddle_engine: object | None = None,
        enable_color_sweep: bool = True,
        verification_gate: TextVerificationGate | None = None,
    ) -> None:
        self.ctd_detector = ctd_detector
        self.paddle_engine = paddle_engine
        self.enable_color_sweep = enable_color_sweep
        self.verification_gate = verification_gate

    def unload(self) -> None:
        """Release detector sessions and engines."""
        if self.ctd_detector and hasattr(self.ctd_detector, "unload"):
            try:
                self.ctd_detector.unload()
            except Exception:
                pass
        if self.verification_gate is not None:
            try:
                self.verification_gate.unload()
            except Exception:
                pass
        self.paddle_engine = None
        self.verification_gate = None

    @classmethod
    def from_model_store(
        cls,
        model_store: ModelStore,
        input_size: int = 1024,
        enable_paddle: bool = True,
        enable_verification_gate: bool | None = None,
    ) -> Self:
        ctd = TextDetector(model_store, input_size=input_size)
        paddle = None
        if enable_paddle:
            try:
                from paddleocr import PaddleOCR
                paddle = PaddleOCR(use_gpu=False, use_angle_cls=True, lang="en", show_log=False)
            except (ImportError, RuntimeError, OSError):
                paddle = None
        use_gate = enable_paddle if enable_verification_gate is None else enable_verification_gate
        gate = (
            TextVerificationGate.from_paddle_engines(
                en_engine=paddle,
                model_dir=model_store.model_dir,
                model_store=model_store,
            )
            if use_gate
            else None
        )
        return cls(ctd_detector=ctd, paddle_engine=paddle, verification_gate=gate)

    def detect(self, image_rgb: RgbImage) -> DetectionResult:
        if image_rgb.ndim != 3 or image_rgb.shape[2] != 3:
            raise ValueError(f"expected HxWx3 RGB image, got {image_rgb.shape}")

        ctd_res = self.ctd_detector.detect(image_rgb)
        h, w = image_rgb.shape[:2]

        combined_prob = np.zeros((h, w), dtype=np.float32)

        # Drop obvious non-text artwork fragments (specular highlights, thin hair/chin linework)
        # before merging so they cannot fuse into nearby title or dialogue blocks.
        pre_filtered_blocks = [
            b for b in ctd_res.blocks if not is_non_text_artwork_region(image_rgb, b.rect)
        ]
        ctd_yolo_rects = [b.rect for b in pre_filtered_blocks]

        # First merge vertically adjacent blocks to prevent inter-line gaps from dropping dialogue lines
        merged_blocks = _merge_adjacent_blocks(pre_filtered_blocks, max_gap=40)

        recovered_blocks = _recover_uncovered_blocks(image_rgb, ctd_res.mask_probability, merged_blocks)
        if recovered_blocks:
            merged_blocks = _merge_adjacent_blocks(merged_blocks + recovered_blocks, max_gap=30)

        # Precompute page-level Paddle det once so TextVerificationGate can reuse it
        # without duplicating full-page DBNet work in `_apply_paddle_evidence`.
        precomputed_det_res: object | None = None
        page_det_boxes: list[PixelRect] = []
        if self.paddle_engine is not None and self.verification_gate is not None:
            precomputed_det_res, page_det_boxes = _precompute_paddle_page_det(
                self.paddle_engine,
                image_rgb,
            )

        # Filter blocks with almost zero text seed, solid dark artwork silhouettes,
        # or at-risk candidates that fail OCR text verification.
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
            if is_non_text_artwork_region(image_rgb, b.rect):
                continue
            if self.verification_gate is not None:
                from_ctd_yolo = _overlaps_any_rect(b.rect, ctd_yolo_rects)
                if not self.verification_gate.should_keep_block(
                    image_rgb,
                    ctd_res.mask_probability,
                    b,
                    from_ctd_yolo=from_ctd_yolo,
                    page_det_boxes=page_det_boxes,
                ):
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

        _stamp_ctd_block_evidence(image_rgb, ctd_res.mask_probability, merged_blocks, combined_prob)

        if self.paddle_engine is not None:
            _apply_paddle_evidence(
                self.paddle_engine,
                image_rgb,
                ctd_res.mask_probability,
                combined_prob,
                evidence_regions,
                combined_blocks,
                precomputed_det_res=precomputed_det_res,
            )

        combined_prob = _apply_corroborated_skin_tattoos(image_rgb, combined_prob, combined_blocks)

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
