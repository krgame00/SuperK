import { normalizeTranslationErrorCode } from "@/lib/translation/requestError";
import type { GeminiRoute } from "@/lib/server/geminiCatalog";
import {
  GeminiRequestError,
  TIMEOUT_MESSAGE,
  defaultKeyCooldowns,
  defaultModelCooldowns,
  defaultSleep,
  errorMessage,
  errorName,
  extractUsageMetadata,
  isDailyQuotaExhausted,
  isHighDemandError,
  isKeyInCooldown,
  markKeyCooldown,
  redactRouteKey,
  retryAfterMsFromHeaders,
  shouldFastFallbackModel,
  throwIfRequestAborted,
  upstreamError,
  upstreamMessage,
  waitForGeminiRetry,
  withGeminiDeadline,
  type GeminiRequestOptions,
  type GeminiRequestResult,
  type GeminiRouteRequestOptions,
} from "@/lib/server/geminiRetryPolicy";

export {
  GeminiRequestError,
  defaultKeyCooldowns,
  defaultModelCooldowns,
  throwIfRequestAborted,
  withGeminiDeadline,
  markKeyCooldown,
  isKeyInCooldown,
  clearKeyCooldowns,
  extractUsageMetadata,
  isDailyQuotaExhausted,
  shouldFastFallbackModel,
  type GeminiErrorCode,
  type GeminiRequestResult,
  type GeminiRouteFailureDirective,
  type GeminiRouteRequestOptions,
  type OpenAICompatibleResult,
  type GeminiResponseValidationResult,
  type GeminiRequestOptions,
} from "@/lib/server/geminiRetryPolicy";

export {
  requestOpenAICompatible,
  type OpenAICompatibleOptions,
} from "@/lib/server/openAiCompatibleRequest";

async function fetchGeminiAttempt(
  fetchImpl: typeof fetch,
  model: string,
  apiKey: string,
  payload: unknown,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ response: Response; data: unknown }> {
  return withGeminiDeadline(async (attemptSignal) => {
    const response = await fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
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

export async function requestGemini<T = unknown>(
  options: GeminiRequestOptions,
): Promise<GeminiRequestResult<T>> {
  const {
    apiKeys,
    models,
    payload,
    initialKeyIndex = 0,
    attemptTimeoutMs = 30_000,
    totalBudgetMs = 90_000,
    fetchImpl = globalThis.fetch,
    now = Date.now,
    sleep = defaultSleep,
    keyCooldowns,
    defaultCooldownMs,
    signal,
    validateResponse,
    maxValidationHops = 3,
    onModelSwitch,
  } = options;
  const cooldownMap =
    keyCooldowns === false ? undefined : (keyCooldowns ?? defaultKeyCooldowns);
  const defaultCooldownDuration = defaultCooldownMs ?? 30_000;
  const startedAt = now();
  let firstHttpError: GeminiRequestError | undefined;
  let lastValidationFailure:
    | { reason?: string; blockReason?: string; model?: string }
    | undefined;
  let validationHopCount = 0;
  let sawTransportFailure = false;
  let attemptCount = 0;
  let fallbackCount = 0;

  for (let modelIdx = 0; modelIdx < models.length; modelIdx++) {
    const model = models[modelIdx];
    const modelCooldownExpiry = defaultModelCooldowns.get(model);
    if (modelCooldownExpiry && now() < modelCooldownExpiry) {
      const hasOtherModels = models.slice(modelIdx + 1).some((m) => {
        const exp = defaultModelCooldowns.get(m);
        return !exp || now() >= exp;
      });
      if (hasOtherModels) {
        fallbackCount++;
        continue;
      }
    }
    let keyOffset = 0;

    keyLoop: while (keyOffset < apiKeys.length) {
      const keyIndex =
        ((initialKeyIndex + keyOffset) % apiKeys.length + apiKeys.length) %
        apiKeys.length;
      const apiKey = apiKeys[keyIndex];

      if (cooldownMap && isKeyInCooldown(apiKey, now(), cooldownMap)) {
        const hasHealthyKey = apiKeys.some(
          (k) => !isKeyInCooldown(k, now(), cooldownMap),
        );
        if (hasHealthyKey) {
          keyOffset += 1;
          continue keyLoop;
        }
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
          );
        }
        attemptCount++;
        let response: Response;
        let data: unknown;

        try {
          ({ response, data } = await fetchGeminiAttempt(
            fetchImpl, model, apiKey, payload, Math.min(attemptTimeoutMs, remaining), signal,
          ));
          throwIfRequestAborted(signal);
        } catch {
          throwIfRequestAborted(signal);
          sawTransportFailure = true;
          if (cooldownMap) {
            markKeyCooldown(
              apiKey,
              now() + defaultCooldownDuration,
              cooldownMap,
            );
          }
          keyOffset += 1;
          fallbackCount++;
          if (keyOffset >= 2 && modelIdx < models.length - 1) {
            break keyLoop;
          }
          continue keyLoop;
        }

        if (response.ok) {
          if (validateResponse) {
            const validation = validateResponse(data);
            const isValid =
              typeof validation === "boolean" ? validation : validation.valid;
            if (!isValid) {
              const reason =
                typeof validation === "object" ? validation.reason : undefined;
              const blockReason =
                typeof validation === "object"
                  ? validation.blockReason
                  : undefined;
              lastValidationFailure = { reason, blockReason, model };
              validationHopCount++;
              if (
                validationHopCount < maxValidationHops &&
                modelIdx < models.length - 1
              ) {
                fallbackCount++;
                const nextModel = models[modelIdx + 1];
                onModelSwitch?.({ model: nextModel, fallbackCount });
                break keyLoop;
              }
              const isSafety = reason === "safety" || Boolean(blockReason);
              throw new GeminiRequestError(
                isSafety
                  ? `ภาพนี้ถูกปฏิเสธโดยระบบคัดกรองของ Google (เหตุผล: ${blockReason || "OTHER"})`
                  : "Gemini returned invalid or empty translation response across all models",
                isSafety ? "SAFETY_BLOCKED" : "PROVIDER_RESPONSE_INVALID",
                isSafety ? 400 : 500,
                false,
                undefined,
                undefined,
                {
                  provider: "gemini",
                  model,
                  attemptCount,
                  elapsedMs: now() - startedAt,
                  fallbackCount,
                  usageMetadata: extractUsageMetadata(data),
                  ladderStep: fallbackCount > 0 ? "hop" : "full",
                },
              );
            }
          }

          if (cooldownMap) {
            cooldownMap.delete(apiKey);
          }
          const usage = extractUsageMetadata(data);
          return {
            data: data as T,
            keyIndex,
            model,
            meta: {
              provider: "gemini",
              model,
              attemptCount,
              elapsedMs: now() - startedAt,
              fallbackCount,
              usageMetadata: usage,
              ladderStep: fallbackCount > 0 ? "hop" : "full",
            },
          };
        }

        const error = upstreamError(
          redactRouteKey(upstreamMessage(data, response.status), apiKey),
          response.status,
          retryAfterMsFromHeaders(response.headers, now()),
        );
        firstHttpError ??= error;

        const rawMsg = upstreamMessage(data, response.status);
        if (isDailyQuotaExhausted(response.status, rawMsg)) {
          defaultModelCooldowns.set(model, now() + 30 * 60_000);
        } else if (isHighDemandError(response.status, rawMsg)) {
          defaultModelCooldowns.set(model, now() + 5 * 60_000);
        }

        if (shouldFastFallbackModel(response.status, rawMsg, modelIdx, models.length)) {
          fallbackCount++;
          break keyLoop;
        }

        if (
          (response.status === 500 || response.status === 503) &&
          serverRetry === 0 &&
          apiKeys.length === 1
        ) {
          serverRetry += 1;
          await waitForGeminiRetry(sleep, 1_000, totalBudgetMs - (now() - startedAt), signal);
          continue;
        }

        if (
          response.status === 400 ||
          response.status === 401 ||
          response.status === 403 ||
          response.status === 429 ||
          response.status === 500 ||
          response.status === 503
        ) {
          if (cooldownMap) {
            if (response.status === 401) {
              // 401 indicates invalid or revoked API key; mark in long cooldown so neither
              // this nor fallback models retry it.
              markKeyCooldown(
                apiKey,
                now() + 24 * 60 * 60_000,
                cooldownMap,
              );
            } else if (response.status === 429) {
              markKeyCooldown(
                apiKey,
                now() + (error.retryAfterMs ?? 60_000),
                cooldownMap,
              );
            } else if (response.status === 500 || response.status === 503) {
              markKeyCooldown(
                apiKey,
                now() + (error.retryAfterMs ?? defaultCooldownDuration),
                cooldownMap,
              );
            }
          }
          keyOffset += 1;
          fallbackCount++;
          continue keyLoop;
        }

        fallbackCount++;
        break keyLoop;
      }
    }
  }

  if (lastValidationFailure) {
    const isSafety =
      lastValidationFailure.reason === "safety" ||
      Boolean(lastValidationFailure.blockReason);
    throw new GeminiRequestError(
      isSafety
        ? `ภาพนี้ถูกปฏิเสธโดยระบบคัดกรองของ Google (เหตุผล: ${lastValidationFailure.blockReason || "OTHER"})`
        : "Gemini returned invalid or empty translation response across all models",
      isSafety ? "SAFETY_BLOCKED" : "PROVIDER_RESPONSE_INVALID",
      isSafety ? 400 : 500,
      false,
      undefined,
      undefined,
      {
        provider: "gemini",
        model:
          lastValidationFailure.model ||
          (models[models.length - 1] ?? "unknown"),
        attemptCount,
        elapsedMs: now() - startedAt,
        fallbackCount,
        ladderStep: fallbackCount > 0 ? "hop" : "full",
      },
    );
  }

  if (firstHttpError) {
    throw firstHttpError;
  }
  if (sawTransportFailure) {
    throw new GeminiRequestError(
      TIMEOUT_MESSAGE,
      "GEMINI_TIMEOUT",
      504,
      true,
    );
  }
  throw upstreamError("Gemini request could not be completed", 502);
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
                usageMetadata: extractUsageMetadata(data),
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
            throw validationError;
          }
        }

        const usage = extractUsageMetadata(data);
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
            usageMetadata: usage,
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
        await waitForGeminiRetry(sleep, 1_000, retryRemaining, signal, route);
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
