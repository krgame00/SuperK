"""Shared ONNX Runtime provider selection and session utilities.

Prefers GPU providers (CUDA/TensorRT/DirectML) when available, falls back to CPU.

Note: onnxruntime-gpu lists CUDA as "available" even when the CUDA
runtime DLLs are missing — session creation then fails.
Set SUPERK_FORCE_CPU=1 to skip GPU entirely (stable, slower).
"""

from __future__ import annotations

import logging
import os
import threading
from pathlib import Path

import onnxruntime as ort

logger = logging.getLogger(__name__)

_GPU_DEVICE_SUSPENDED = False
_INFERENCE_LOCK = threading.RLock()


def get_inference_lock() -> threading.RLock:
    '''Return the global reentrant lock used to serialize ONNX / DirectML inference across worker threads.'''
    return _INFERENCE_LOCK

_GPU_ERROR_SIGNATURES = (
    "887a0005",
    "887a0006",
    "887a0007",
    "887a0020",
    "getdeviceremovedreason",
    "device instance has been suspended",
    "dxgi_error_device_",
    "dmlexecutionprovider",
    "cuda error",
    "cudnn",
)


def is_gpu_device_error(exc: Exception | str | None) -> bool:
    """Return True if an exception message indicates a DirectML/CUDA GPU device hang or removal."""
    if exc is None:
        return False
    msg = str(exc).lower()
    return any(sig in msg for sig in _GPU_ERROR_SIGNATURES)


def is_gpu_suspended() -> bool:
    """Return True if the GPU device was suspended/removed during this process lifetime."""
    return _GPU_DEVICE_SUSPENDED


def mark_gpu_device_suspended(exc: Exception | str | None = None) -> None:
    """Mark the GPU provider as suspended so subsequent sessions and fallbacks use CPU."""
    global _GPU_DEVICE_SUSPENDED
    if not _GPU_DEVICE_SUSPENDED:
        _GPU_DEVICE_SUSPENDED = True
        logger.warning(
            "GPU device suspension detected (%s). Switching remaining ONNX sessions to CPUExecutionProvider.",
            exc,
        )


def reset_gpu_suspended() -> None:
    """Reset the GPU suspension flag (used by tests or manual re-initialization)."""
    global _GPU_DEVICE_SUSPENDED
    _GPU_DEVICE_SUSPENDED = False
_INFERENCE_LOCK = threading.RLock()


def _ensure_cuda_path() -> None:
    """Register bundled CUDA/cuDNN DLL directories (nvidia/*/bin) for ONNX Runtime.

    onnxruntime-gpu (CUDA 12) needs cublas64_12.dll / cudart64_12.dll / cudnn64_9.dll at
    runtime. We intentionally avoid importing ``torch`` before ``ort.preload_dlls()`` so
    PyTorch (e.g. cu130) cannot preload a mismatched cuDNN DLL into the process first.
    """
    added_dirs: list[Path] = []
    try:
        import sysconfig

        site_dir = Path(sysconfig.get_paths()["purelib"])
        nvidia_root = site_dir / "nvidia"
        if nvidia_root.is_dir():
            for bin_dir in sorted(nvidia_root.glob("*/bin")):
                if bin_dir.is_dir():
                    added_dirs.append(bin_dir)
    except Exception as exc:
        logger.debug("Could not scan nvidia/*/bin for CUDA DLLs: %s", exc)

    if not added_dirs:
        try:
            import importlib.util

            spec = importlib.util.find_spec("torch")
            if spec and spec.origin:
                lib_dir = Path(spec.origin).resolve().parent / "lib"
                if lib_dir.is_dir():
                    added_dirs.append(lib_dir)
        except Exception as exc:
            logger.debug("Could not locate torch/lib for CUDA DLLs: %s", exc)

    if added_dirs:
        existing_path = os.environ.get("PATH", "")
        prefix = os.pathsep.join(str(d) for d in added_dirs)
        os.environ["PATH"] = prefix + os.pathsep + existing_path
        if hasattr(os, "add_dll_directory"):
            for d in added_dirs:
                try:
                    os.add_dll_directory(str(d))
                except OSError:
                    pass
        logger.debug("Registered CUDA DLL directories: %s", added_dirs)

    preload = getattr(ort, "preload_dlls", None)
    if callable(preload):
        try:
            preload()
        except Exception as exc:
            logger.debug("ort.preload_dlls() skipped: %s", exc)


_ensure_cuda_path()


def _gpu_providers() -> list[str]:
    available = set(ort.get_available_providers())
    # Order of priority: CUDA -> DirectML (Windows AMD/Intel/NVIDIA)
    providers: list[str] = []
    if "CUDAExecutionProvider" in available:
        providers.append("CUDAExecutionProvider")
    if os.environ.get("SUPERK_ENABLE_TENSORRT") == "1" and "TensorrtExecutionProvider" in available:
        providers.append("TensorrtExecutionProvider")
    if "DmlExecutionProvider" in available:
        providers.append("DmlExecutionProvider")
    return providers


def preferred_providers() -> list[str]:
    """Return the best available execution providers, GPU first."""
    if os.environ.get("SUPERK_FORCE_CPU") == "1" or _GPU_DEVICE_SUSPENDED:
        return ["CPUExecutionProvider"]
    gpu = _gpu_providers()
    return gpu + ["CPUExecutionProvider"] if gpu else ["CPUExecutionProvider"]


def is_gpu_available() -> bool:
    if os.environ.get("SUPERK_FORCE_CPU") == "1" or _GPU_DEVICE_SUSPENDED:
        return False
    gpu = _gpu_providers()
    return len(gpu) > 0


def create_session_options(*, for_directml: bool | None = None) -> ort.SessionOptions:
    """Create high-performance tuned session options for ONNX Runtime.

    Note: Microsoft's DirectML execution provider requires ``enable_mem_pattern = False``
    and ``enable_cpu_mem_arena = False`` when running models with dynamic input shapes
    (such as LamaLarge and AOT crops). Leaving ``enable_mem_pattern = True`` on DirectML
    causes per-shape GPU memory retention across pages until WDDM triggers
    ``0x887A0005 (DXGI_ERROR_DEVICE_REMOVED)``.
    """
    options = ort.SessionOptions()
    options.enable_cpu_mem_arena = False
    if for_directml is None:
        providers = preferred_providers()
        for_directml = "DmlExecutionProvider" in providers and "CUDAExecutionProvider" not in providers
    options.enable_mem_pattern = not for_directml
    options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    options.intra_op_num_threads = int(
        os.getenv(
            "SUPERK_CPU_THREADS",
            str(min(8, max(4, (os.cpu_count() or 4) // 2))),
        ),
    )
    return options


def create_cpu_inference_session(
    model_path: str | Path,
    sess_options: ort.SessionOptions | None = None,
) -> ort.InferenceSession:
    """Create a fresh CPU-only session for execution-time GPU recovery."""
    options = sess_options or create_session_options(for_directml=False)
    return ort.InferenceSession(
        str(model_path),
        sess_options=options,
        providers=["CPUExecutionProvider"],
    )


def create_inference_session(
    model_path: str | Path,
    sess_options: ort.SessionOptions | None = None,
) -> ort.InferenceSession:
    """Create an InferenceSession with automatic fallback to CPU if GPU initialization fails."""
    providers = preferred_providers()
    use_dml = "DmlExecutionProvider" in providers and "CUDAExecutionProvider" not in providers
    options = sess_options or create_session_options(for_directml=use_dml)
    path_str = str(model_path)

    try:
        return ort.InferenceSession(
            path_str,
            sess_options=options,
            providers=providers,
        )
    except Exception as exc:
        if providers != ["CPUExecutionProvider"]:
            logger.warning(
                "GPU initialization failed for %s with %s (%s). Falling back to CPUExecutionProvider.",
                path_str,
                providers,
                exc,
            )
            return create_cpu_inference_session(path_str)
        raise
