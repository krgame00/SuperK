from __future__ import annotations

import asyncio
import io
import json
import logging
from time import perf_counter
from typing import Annotated

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, Response, UploadFile
from fastapi.responses import JSONResponse
from PIL import Image

from app.api_helpers import RETRY_CLEANERS, _validated_upload
from app.api_schemas import (
    BubbleProfilesResponse,
    ReadinessResponse,
    TextlessPairResponse,
)
from app.jobs import JobStore, _decode_mask, _decode_rgb
from app.ort_utils import is_gpu_suspended
from app.protected import RETRY_CLEANER_ALIASES
from app.settings import Settings

LOGGER = logging.getLogger(__name__)
MAX_BUBBLE_BOXES = 500
CROP_ROI_PADDING_PX = 64


def register_tool_routes(
    app: FastAPI,
    *,
    store: JobStore,
    runtime_settings: Settings,
) -> None:
    @app.get("/v1/ready", response_model=ReadinessResponse)
    def readiness() -> Response:
        """Readiness probe separating SQLite/queue health from /health liveness (REL-F02)."""
        sqlite_ok = store.is_sqlite_ready()
        active_jobs = store.active_job_count()
        queue_saturated = active_jobs >= store.max_queued_jobs
        ready = sqlite_ok and not queue_saturated
        payload = {
            "ready": ready,
            "sqlite_ok": sqlite_ok,
            "queue_saturated": queue_saturated,
            "active_jobs": active_jobs,
            "max_queued_jobs": store.max_queued_jobs,
            "gpu_suspended": is_gpu_suspended(),
        }
        headers = {"Cache-Control": "no-store"}
        if not ready:
            headers["Retry-After"] = "5"
        return JSONResponse(
            status_code=200 if ready else 503,
            content=payload,
            headers=headers,
        )

    @app.post(
        "/v1/clean/crop",
        status_code=200,
    )
    async def clean_crop(
        image: Annotated[UploadFile, File()],
        mask: Annotated[UploadFile, File()],
        cleaner: Annotated[str, Form()] = "auto",
        dilation: Annotated[int, Form()] = 0,
        extend_hints: Annotated[bool, Form()] = False,
        feather_blend: Annotated[bool, Form()] = False,
    ) -> Response:
        """Fast-path synchronous inpainting for cropped regions."""
        if cleaner not in RETRY_CLEANERS:
            raise HTTPException(status_code=422, detail="Unknown cleaner.")
        max_bytes = runtime_settings.max_upload_mb * 1024 * 1024
        max_px = runtime_settings.max_image_megapixels * 1_000_000
        image_bytes = await _validated_upload(image, max_upload_bytes=max_bytes, max_pixels=max_px)
        mask_bytes = await _validated_upload(
            mask,
            max_upload_bytes=max_bytes,
            allowed_formats={"PNG"},
            allowed_media_types={"image/png"},
            max_pixels=max_px,
        )

        def _process() -> tuple[bytes, dict[str, str]]:
            store._worker_started()
            try:
                t0 = perf_counter()
                image_rgb = _decode_rgb(image_bytes)
                mask_l = _decode_mask(mask_bytes)
                if image_rgb.shape[:2] != mask_l.shape[:2]:
                    raise HTTPException(
                        status_code=400, detail="Image and mask dimensions do not match."
                    )

                binary_mask: np.ndarray = ((mask_l > 0).astype(np.uint8) * 255)

                if dilation > 0:
                    rad = min(max(1, int(dilation)), 32)
                    kernel = cv2.getStructuringElement(
                        cv2.MORPH_ELLIPSE, (rad * 2 + 1, rad * 2 + 1)
                    )
                    binary_mask = np.asarray(cv2.dilate(binary_mask, kernel, iterations=1), dtype=np.uint8)

                headers: dict[str, str] = {
                    "Cache-Control": "no-store",
                }

                if extend_hints and np.any(binary_mask):
                    from app.cleaners.stroke_hints import extend_mask_with_stroke_hints

                    binary_mask = extend_mask_with_stroke_hints(
                        image_rgb, binary_mask, dilation_px=max(3, dilation or 5)
                    )
                    headers["X-Stroke-Hints-Applied"] = "true"

                if not np.any(binary_mask):
                    headers["X-Inpaint-Tier"] = "solid"
                    headers["X-Inpaint-Latency-Ms"] = "0.0"
                    out_io = io.BytesIO()
                    Image.fromarray(image_rgb).save(out_io, format="PNG", compress_level=1)
                    return out_io.getvalue(), headers

                pipeline = store._pipeline()
                cleaners_map = getattr(pipeline, "cleaners", {})
                resolved_cleaner = RETRY_CLEANER_ALIASES.get(cleaner, cleaner)

                chosen_cleaner = None
                if cleaner in ("auto", "hybrid", "lama-large", "anime-lama"):
                    chosen_cleaner = cleaners_map.get("lama-large") or cleaners_map.get("anime-lama")
                elif resolved_cleaner in cleaners_map:
                    chosen_cleaner = cleaners_map[resolved_cleaner]
                elif cleaner in cleaners_map:
                    chosen_cleaner = cleaners_map[cleaner]

                if chosen_cleaner is None:
                    chosen_cleaner = (
                        cleaners_map.get("lama-large")
                        or cleaners_map.get("aot")
                        or next(iter(cleaners_map.values()), None)
                    )

                def _run_deep(img: np.ndarray, msk: np.ndarray) -> np.ndarray:
                    if chosen_cleaner is None:
                        return cv2.inpaint(img, msk, 5, cv2.INPAINT_NS)
                    # Prefer clean_full_image() over private _run() so DirectML
                    # dimension caps (SUPERK_DML_MAX_DIM) are always respected.
                    if hasattr(chosen_cleaner, "clean_full_image"):
                        return chosen_cleaner.clean_full_image(img, msk)
                    elif hasattr(chosen_cleaner, "_run"):
                        return chosen_cleaner._run(img, msk)
                    else:
                        from app.mask_refiner import MaskRegion
                        from app.schemas import PixelRect

                        h, w = msk.shape
                        dummy_region = MaskRegion(
                            id="crop",
                            rect=PixelRect(x=0, y=0, width=w, height=h),
                            component_ids=(),
                            stroke_radius=2,
                        )
                        return chosen_cleaner.clean(img, msk, dummy_region)

                # Crop to the active mask bounding box (+ context padding) so
                # full-page residue cleanups never run full-page neural inpainting
                # when only a small region is masked.
                ys, xs = np.nonzero(binary_mask)
                img_h, img_w = binary_mask.shape[:2]
                y0 = max(0, int(ys.min()) - CROP_ROI_PADDING_PX)
                y1 = min(img_h, int(ys.max()) + 1 + CROP_ROI_PADDING_PX)
                x0 = max(0, int(xs.min()) - CROP_ROI_PADDING_PX)
                x1 = min(img_w, int(xs.max()) + 1 + CROP_ROI_PADDING_PX)
                roi_img = np.ascontiguousarray(image_rgb[y0:y1, x0:x1])
                roi_mask = np.ascontiguousarray(binary_mask[y0:y1, x0:x1])

                if cleaner in ("auto", "hybrid"):
                    from app.cleaners.hybrid_inpainter import HybridInpainter

                    hybrid = HybridInpainter()
                    inpaint_res = hybrid.inpaint(roi_img, roi_mask, deep_cleaner_fn=_run_deep)
                    result = image_rgb.copy()
                    result[y0:y1, x0:x1] = inpaint_res.image_rgb
                    headers["X-Inpaint-Tier"] = inpaint_res.tier.value
                    headers["X-Inpaint-Latency-Ms"] = f"{inpaint_res.elapsed_ms:.2f}"
                    if inpaint_res.has_dominant_bg_color and inpaint_res.dominant_color_rgb:
                        r, g, b = inpaint_res.dominant_color_rgb
                        headers["X-Dominant-Bg-Color"] = f"{r},{g},{b}"
                else:
                    if chosen_cleaner is None:
                        raise HTTPException(status_code=503, detail="No cleaner available.")
                    repaired_roi = _run_deep(roi_img, roi_mask)
                    result = image_rgb.copy()
                    roi_target = result[y0:y1, x0:x1]
                    support = roi_mask > 0
                    roi_target[support] = repaired_roi[support]
                    headers["X-Inpaint-Tier"] = "deep"
                    headers["X-Inpaint-Latency-Ms"] = f"{(perf_counter() - t0) * 1000.0:.2f}"

                if feather_blend and np.any(binary_mask):
                    from app.cleaners.stroke_hints import apply_feather_blend

                    result = apply_feather_blend(result, image_rgb, binary_mask)
                    headers["X-Feather-Blend-Applied"] = "true"

                out_io = io.BytesIO()
                Image.fromarray(result).save(out_io, format="PNG", compress_level=1)
                return out_io.getvalue(), headers
            finally:
                store._worker_finished()

        try:
            output_png, headers = await asyncio.to_thread(_process)
        except HTTPException:
            raise
        except Exception as err:
            LOGGER.exception("clean_crop failed: %s", err)
            raise HTTPException(status_code=500, detail="Inpainting failed.") from None

        return Response(
            content=output_png,
            media_type="image/png",
            headers=headers,
        )

    @app.post(
        "/v1/detect/bubbles",
        status_code=200,
        response_model=BubbleProfilesResponse,
    )
    async def detect_bubbles(
        image: Annotated[UploadFile, File()],
        boxes: Annotated[str, Form()],
        num_slices: Annotated[int, Form()] = 20,
    ) -> dict[str, list[dict]]:
        """Extracts bubble contours and scanline chord ratios around OCR bounding boxes."""
        max_bytes = runtime_settings.max_upload_mb * 1024 * 1024
        max_px = runtime_settings.max_image_megapixels * 1_000_000
        image_bytes = await _validated_upload(image, max_upload_bytes=max_bytes, max_pixels=max_px)

        try:
            raw_boxes = json.loads(boxes)
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid JSON for boxes.") from None
        if not isinstance(raw_boxes, list):
            raise HTTPException(status_code=400, detail="boxes must be a JSON array.")
        if len(raw_boxes) > MAX_BUBBLE_BOXES:
            raise HTTPException(
                status_code=413,
                detail=f"Too many boxes (maximum {MAX_BUBBLE_BOXES}).",
            )

        def _parse_int(raw: object) -> int:
            if isinstance(raw, bool):
                raise ValueError("Boolean is not a valid box coordinate.")
            if isinstance(raw, (int, float, str)):
                return int(raw)
            raise ValueError("Box coordinate must be numeric.")

        parsed_boxes: list[tuple[int, int, int, int]] = []
        for b in raw_boxes:
            try:
                if isinstance(b, (list, tuple)) and len(b) == 4:
                    x, y, w, h = (_parse_int(b[0]), _parse_int(b[1]), _parse_int(b[2]), _parse_int(b[3]))
                elif isinstance(b, dict):
                    x = _parse_int(b.get("x", 0))
                    y = _parse_int(b.get("y", 0))
                    raw_w = b["width"] if "width" in b and b["width"] is not None else b.get("w", 0)
                    raw_h = b["height"] if "height" in b and b["height"] is not None else b.get("h", 0)
                    w = _parse_int(raw_w)
                    h = _parse_int(raw_h)
                else:
                    raise ValueError("Unsupported box format.")
            except (ValueError, TypeError):
                raise HTTPException(
                    status_code=400,
                    detail="Each box must contain integer coordinates [x, y, w, h] or {x, y, width, height}.",
                ) from None
            if w <= 0 or h <= 0:
                raise HTTPException(
                    status_code=400,
                    detail="Each box must have positive width and height.",
                )
            parsed_boxes.append((x, y, w, h))

        def _process() -> list[dict]:
            image_rgb = _decode_rgb(image_bytes)
            from app.bubble_contour import extract_bubble_profiles

            profiles = extract_bubble_profiles(
                image_rgb,
                parsed_boxes,
                num_slices=min(max(5, int(num_slices)), 64),
            )
            return [
                {
                    "text_box_id": p.text_box_id,
                    "bbox": list(p.bbox),
                    "polygon": [list(pt) for pt in p.polygon],
                    "scanline_ratios": p.scanline_ratios,
                    "category": p.category,
                    "shape_features": p.shape_features,
                }
                for p in profiles
            ]

        try:
            profiles_data = await asyncio.to_thread(_process)
        except Exception as err:
            LOGGER.exception("detect_bubbles failed: %s", err)
            raise HTTPException(status_code=500, detail="Bubble detection failed.") from None

        return {"profiles": profiles_data}

    @app.post(
        "/v1/detect/textless-pair",
        status_code=200,
        response_model=TextlessPairResponse,
    )
    async def detect_textless_pair(
        image_a: Annotated[UploadFile, File()],
        image_b: Annotated[UploadFile, File()],
    ) -> dict[str, object]:
        """Checks whether two adjacent uploaded pages form a with-text / textless pair."""
        max_bytes = runtime_settings.max_upload_mb * 1024 * 1024
        max_px = runtime_settings.max_image_megapixels * 1_000_000
        bytes_a = await _validated_upload(image_a, max_upload_bytes=max_bytes, max_pixels=max_px)
        bytes_b = await _validated_upload(image_b, max_upload_bytes=max_bytes, max_pixels=max_px)

        def _process() -> dict[str, object]:
            store._worker_started()
            try:
                import base64

                from app.textless_matcher import evaluate_textless_pair

                rgb_a = _decode_rgb(bytes_a)
                rgb_b = _decode_rgb(bytes_b)
                pipeline = store._pipeline()
                detector = getattr(pipeline, "detector", None)
                if detector is None:
                    raise RuntimeError("Pipeline detector is unavailable.")
                result = evaluate_textless_pair(
                    rgb_a,
                    rgb_b,
                    detector,
                    bytes_a=bytes_a,
                    bytes_b=bytes_b,
                )

                scaled_b64: str | None = None
                if result.is_match and result.needs_resize and result.scaled_textless_rgb is not None:
                    bgr = cv2.cvtColor(result.scaled_textless_rgb, cv2.COLOR_RGB2BGR)
                    ok, buf = cv2.imencode(".png", bgr)
                    if ok:
                        scaled_b64 = (
                            "data:image/png;base64," + base64.b64encode(buf.tobytes()).decode("ascii")
                        )

                return {
                    "is_match": result.is_match,
                    "text_role": result.text_role,
                    "background_variant": result.background_variant,
                    "needs_resize": result.needs_resize,
                    "similarity": round(result.similarity, 4),
                    "aspect_diff_ratio": round(result.aspect_diff_ratio, 4),
                    "text_blocks_a": result.text_blocks_a,
                    "text_blocks_b": result.text_blocks_b,
                    "detected_boxes": [
                        {"x": b.x, "y": b.y, "width": b.width, "height": b.height}
                        for b in (result.detected_boxes or [])
                    ],
                    "scaled_textless_base64": scaled_b64,
                }
            finally:
                store._worker_finished()

        try:
            return await asyncio.to_thread(_process)
        except Exception as err:
            LOGGER.exception("detect_textless_pair failed: %s", err)
            raise HTTPException(status_code=500, detail="Textless pair detection failed.") from None

