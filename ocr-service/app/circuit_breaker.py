from __future__ import annotations

import logging
import time
from collections.abc import Callable

from app.detector import RgbImage
from app.mask_refiner import BinaryMask

LOGGER = logging.getLogger(__name__)


class StageTimeoutError(RuntimeError):
    def __init__(self, stage: str, timeout_seconds: float, elapsed_seconds: float) -> None:
        super().__init__(
            f"Stage '{stage}' timed out after {elapsed_seconds:.1f}s (budget: {timeout_seconds:.1f}s)"
        )
        self.stage = stage
        self.timeout_seconds = timeout_seconds
        self.elapsed_seconds = elapsed_seconds


class NeuralCircuitBreaker:
    """Circuit breaker for neural inference steps (DirectML / LaMa / AOT).

    If neural inference fails consecutively or exceeds time budget, the breaker
    trips and forces fallback to deterministic non-neural cleaners (flat/gradient).
    After `cooldown_seconds` elapses, enters half-open state so a single probe
    can recover neural execution without restarting the service.
    """
    def __init__(
        self,
        failure_threshold: int = 2,
        cooldown_seconds: float = 60.0,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.failure_threshold = failure_threshold
        self.cooldown_seconds = max(0.0, float(cooldown_seconds))
        self._clock = clock
        self.consecutive_failures = 0
        self.is_open = False
        self.reason: str | None = None
        self.opened_at: float | None = None

    def trip(self, reason: str) -> None:
        self.is_open = True
        self.reason = reason
        self.opened_at = self._clock()
        LOGGER.warning("Neural circuit breaker TRIPPED: %s", reason)

    def record_success(self) -> None:
        self.consecutive_failures = 0
        self.is_open = False
        self.reason = None
        self.opened_at = None

    def record_failure(self, exc: Exception | None = None) -> None:
        self.consecutive_failures += 1
        if self.is_open or self.consecutive_failures >= self.failure_threshold:
            self.trip(f"{self.consecutive_failures} consecutive failures ({exc})")

    def can_execute(self) -> bool:
        if not self.is_open:
            return True
        if self.cooldown_seconds > 0 and self.opened_at is not None:
            if (self._clock() - self.opened_at) >= self.cooldown_seconds:
                return True
        return False


class _ZeroResidualProbe:
    def score(self, _crop: RgbImage, _mask: BinaryMask) -> float:
        return 0.0
