import { normalizeTranslationErrorCode } from "@/lib/translation/requestError";
import { isValidGeminiModelId } from "@/lib/translation/modelPreference";
import type { GeminiRoute } from "@/lib/server/geminiCatalog";
import {
  GeminiRequestError,
  TIMEOUT_MESSAGE,
  accumulateUsageMetadata,
  computeJitteredDelayMs,
  defaultSleep,
  errorMessage,
  errorName,
  extractUsageMetadata,
  isHighDemandError,
  redactRouteKey,
  retryAfterMsFromHeaders,
  throwIfRequestAborted,
  upstreamError,
  upstreamMessage,
  waitForGeminiRetry,
  withGeminiDeadline,
  type GeminiRequestResult,
  type GeminiRouteRequestOptions,
} from "@/lib/server/geminiRetryPolicy";

export async function fetchGeminiAttempt(
  fetchImpl: typeof fetch,
  model: string,
  apiKey: string,
  payload: unknown,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ response: Response; data: unknown }> {
  if (!isValidGeminiModelId(model)) {
    throw new GeminiRequestError("Invalid Gemini model ID", "GEMINI_UPSTREAM", 400, false);
  }
  return withGeminiDeadline(async (attemptSignal) => {
    const response = await fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.trim())}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify(payload),
        signal: attemptSignal,
        cache: "no-store",
      },
    );
    let data: unknown;
    try {
      data = await response.json();
    } catch (error) {
      if (attemptSignal.aborted) throw error;
      data = { error: { message: `Gemini returned invalid JSON (${response.status})` } };
    }
    return { response, data };
  }, timeoutMs, signal);
}

export async function requestGeminiRoutes<T = unknown>(
  options: GeminiRouteRequestOptions,
): Promise<GeminiRequestResult<T>> {
  const {
    routes,
    payload,
    attemptTimeoutMs = 30_000,
    totalBudgetMs = 90_000,
    fetchImpl = globalThis.fetch,
    now = Date.now,
    sleep = defaultSleep,
    beforeRoute,
    onRouteFailure,
    onModelSwitch,
    signal,
    maxValidationHops = 3,
  } = options;
  const startedAt = options.startedAt ?? now();
  let lastError: GeminiRequestError | undefined;
  let validationHopCount = 0;
  let attemptCount = 0;
  let fallbackCount = 0;
  let skippedRouteCount = 0;
  let lastCooldownReason: "quota" | "overload" | undefined;
  const skippedModels = new Set<string>();
  let lastAttemptedModel: string | undefined;
  let accumulatedUsage: GeminiRequestResult<T>["meta"]["usageMetadata"];
  const reportFailure = async (route: GeminiRoute, error: GeminiRequestError) => {
    throwIfRequestAborted(signal);
    try {
      const directive = await withGeminiDeadline(
        async () => onRouteFailure?.(route, error),
        Math.max(0, totalBudgetMs - (now() - startedAt)),
        signal,
      );
      throwIfRequestAborted(signal);
      return directive;
    } catch (callbackError) {
      throwIfRequestAborted(signal);
      if (errorName(callbackError) === "TimeoutError") {
        throw new GeminiRequestError(TIMEOUT_MESSAGE, "GEMINI_TIMEOUT", 504, true, undefined, route);
      }
      throw callbackError;
    }
  };

  for (let routeIndex = 0; routeIndex < routes.length; routeIndex++) {
    throwIfRequestAborted(signal);
    const route = routes[routeIndex];
    if (skippedModels.has(route.model)) {
      skippedRouteCount++;
      continue;
    }
    if (totalBudgetMs - (now() - startedAt) <= 0) {
      throw new GeminiRequestError(TIMEOUT_MESSAGE, "GEMINI_TIMEOUT", 504, true, undefined, route);
    }
    const startDirective = await beforeRoute?.(route);
    throwIfRequestAborted(signal);
    if (totalBudgetMs - (now() - startedAt) <= 0) {
      const timeout = new GeminiRequestError(
        TIMEOUT_MESSAGE, "GEMINI_TIMEOUT", 504, true, undefined, route,
      );
      if (route.recoveryTrial && startDirective !== "skip-model") {
        await reportFailure(route, timeout);
      }
      throw timeout;
    }
    if (startDirective === "skip-model") {
      skippedRouteCount++;
      skippedModels.add(route.model);
      fallbackCount++;
      continue;
    }

    let serverRetry = 0;
    while (serverRetry <= 1) {
      throwIfRequestAborted(signal);
      const remaining = totalBudgetMs - (now() - startedAt);
      if (remaining <= 0) {
        throw new GeminiRequestError(
          TIMEOUT_MESSAGE,
          "GEMINI_TIMEOUT",
          504,
          true,
          undefined,
          route,
        );
      }

      if (lastAttemptedModel !== undefined && lastAttemptedModel !== route.model) {
        onModelSwitch?.({ model: route.model, fallbackCount });
      }
      lastAttemptedModel = route.model;
      throwIfRequestAborted(signal);
      attemptCount++;
      const routeAttemptStartedAt = now();
      let response: Response;
      let data: unknown;
      try {
        ({ response, data } = await fetchGeminiAttempt(
          fetchImpl, route.model, route.apiKey, payload, Math.min(attemptTimeoutMs, remaining), signal,
        ));
        throwIfRequestAborted(signal);
      } catch (fetchOrBodyErr: unknown) {
        // An external (client) abort must surface as REQUEST_ABORTED, not be
        // misclassified as an upstream timeout and retried.
        throwIfRequestAborted(signal);
        const isTimeout =
          errorName(fetchOrBodyErr) === "AbortError" ||
          errorName(fetchOrBodyErr) === "TimeoutError";
        const error = isTimeout
          ? new GeminiRequestError(
              TIMEOUT_MESSAGE,
              "GEMINI_TIMEOUT",
              504,
              true,
              undefined,
              route,
            )
          : new GeminiRequestError(
              redactRouteKey(
                errorMessage(fetchOrBodyErr) || "Gemini network transport error",
                route.apiKey,
              ),
              "GEMINI_UPSTREAM",
              502,
              true,
              undefined,
              route,
            );
        lastError = error;
        lastCooldownReason = undefined;
        const directive = await reportFailure(route, error);
        fallbackCount++;
        if (directive === "skip-model") {
          skippedModels.add(route.model);
        }
        break;
      }

      if (response.ok) {
        const attemptUsage = extractUsageMetadata(data);
        accumulatedUsage = accumulateUsageMetadata(
          accumulatedUsage,
          attemptUsage,
          validationHopCount > 0,
        );
        if (options.validateResponse) {
          const validation = options.validateResponse(data);
          const isValid =
            typeof validation === "boolean" ? validation : validation.valid;
          if (!isValid) {
            const reason =
              typeof validation === "object" ? validation.reason : undefined;
            const blockReason =
              typeof validation === "object"
                ? validation.blockReason
                : undefined;
            const isSafety = reason === "safety" || Boolean(blockReason);
            const validationError = new GeminiRequestError(
              isSafety
                ? `ภาพนี้ถูกปฏิเสธโดยระบบคัดกรองของ Google (เหตุผล: ${blockReason || "OTHER"})`
                : "Gemini returned invalid or empty translation response across all models",
              isSafety ? "SAFETY_BLOCKED" : "PROVIDER_RESPONSE_INVALID",
              isSafety ? 400 : 500,
              false,
              undefined,
              route,
              {
                provider: "gemini",
                model: route.model,
                keyId: route.keyId,
                keySlot: route.keySlot,
                keyOwner: route.keyOwner,
                attemptCount,
                elapsedMs: now() - startedAt,
                routeElapsedMs: now() - routeAttemptStartedAt,
                fallbackCount,
                skippedRouteCount,
                usageMetadata: accumulatedUsage,
                ladderStep: fallbackCount > 0 ? "hop" : "full",
              },
            );
            lastError = validationError;
            validationHopCount++;
            if (
              validationHopCount < maxValidationHops &&
              routeIndex < routes.length - 1
            ) {
              fallbackCount++;
              skippedModels.add(route.model);
              await reportFailure(route, validationError);
              break;
            }
            if (!options.returnInvalidOnLastRoute) {
              throw validationError;
            }
          }
        }

        return {
          data: data as T,
          keyIndex: route.keyIndex,
          keyId: route.keyId,
          keySlot: route.keySlot,
          model: route.model,
          meta: {
            provider: "gemini",
            model: route.model,
            keyId: route.keyId,
            keySlot: route.keySlot,
            keyOwner: route.keyOwner,
            attemptCount,
            elapsedMs: now() - startedAt,
            routeElapsedMs: now() - routeAttemptStartedAt,
            fallbackCount,
            skippedRouteCount,
            usageMetadata: accumulatedUsage,
            ladderStep: fallbackCount > 0 ? "hop" : "full",
          },
        };
      }

      const message = redactRouteKey(
        upstreamMessage(data, response.status),
        route.apiKey,
      );
      const retryAfterMs = retryAfterMsFromHeaders(response.headers, now());
      const error = new GeminiRequestError(
        message,
        response.status === 429 ? "GEMINI_QUOTA" : "GEMINI_UPSTREAM",
        response.status,
        response.status === 429 || response.status >= 500,
        retryAfterMs,
        route,
      );
      lastError = error;
      const highDemand = isHighDemandError(response.status, message);
      lastCooldownReason =
        response.status === 429 ? "quota" : highDemand ? "overload" : undefined;

      if (
        (response.status === 500 || response.status === 502 || response.status === 503) &&
        !highDemand &&
        serverRetry === 0
      ) {
        serverRetry += 1;
        const retryRemaining = totalBudgetMs - (now() - startedAt);
        if (retryRemaining <= 0) {
          throw new GeminiRequestError(
            TIMEOUT_MESSAGE,
            "GEMINI_TIMEOUT",
            504,
            true,
            undefined,
            route,
          );
        }
        await waitForGeminiRetry(sleep, computeJitteredDelayMs(1_000), retryRemaining, signal, route);
        continue;
      }

      const directive = await reportFailure(route, error);
      fallbackCount++;
      if (directive === "skip-model") {
        skippedModels.add(route.model);
      }
      break;
    }
  }

  throwIfRequestAborted(signal);
  if (lastError) {
    const route = lastError.model && lastError.keyId && lastError.keySlot !== undefined
      ? {
          model: lastError.model,
          keyId: lastError.keyId,
          keySlot: lastError.keySlot,
          keyOwner: lastError.keyOwner,
        }
      : undefined;
    throw new GeminiRequestError(
      lastError.message,
      lastError.code,
      lastError.status,
      lastError.retryable,
      lastError.retryAfterMs,
      route,
      {
        provider: "gemini",
        model: lastError.model ?? "unknown",
        keyId: lastError.keyId,
        keySlot: lastError.keySlot,
        keyOwner: lastError.keyOwner,
        attemptCount,
        elapsedMs: now() - startedAt,
        fallbackCount,
        skippedRouteCount,
        cooldownReason: lastCooldownReason,
        finalErrorCode: normalizeTranslationErrorCode(lastError.code),
      },
    );
  }
  throw upstreamError("Gemini request could not be completed", 502);
}
