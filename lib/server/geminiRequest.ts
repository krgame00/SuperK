import {
  GeminiRequestError,
  TIMEOUT_MESSAGE,
  accumulateUsageMetadata,
  computeJitteredDelayMs,
  defaultKeyCooldowns,
  defaultModelCooldowns,
  defaultSleep,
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
  type GeminiRequestOptions,
  type GeminiRequestResult,
} from "@/lib/server/geminiRetryPolicy";
import { fetchGeminiAttempt } from "@/lib/server/geminiRouteRequest";

export {
  GeminiRequestError,
  computeJitteredDelayMs,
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

export { requestGeminiRoutes } from "@/lib/server/geminiRouteRequest";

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
  let accumulatedUsage: GeminiRequestResult<T>["meta"]["usageMetadata"];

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
          const attemptUsage = extractUsageMetadata(data);
          accumulatedUsage = accumulateUsageMetadata(
            accumulatedUsage,
            attemptUsage,
            validationHopCount > 0,
          );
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
                  usageMetadata: accumulatedUsage,
                  ladderStep: fallbackCount > 0 ? "hop" : "full",
                },
              );
            }
          }

          if (cooldownMap) {
            cooldownMap.delete(apiKey);
          }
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
              usageMetadata: accumulatedUsage,
              ladderStep: fallbackCount > 0 ? "hop" : "full",
            },
          };
        }

        const error = upstreamError(
          redactRouteKey(upstreamMessage(data, response.status), apiKey),
          response.status,
          retryAfterMsFromHeaders(response.headers, now()),
          model,
        );
        if (!firstHttpError || (firstHttpError.status === 404 && response.status !== 404)) {
          firstHttpError = error;
        }

        const rawMsg = upstreamMessage(data, response.status);
        if (isDailyQuotaExhausted(response.status, rawMsg)) {
          defaultModelCooldowns.set(model, now() + 30 * 60_000);
        } else if (isHighDemandError(response.status, rawMsg)) {
          defaultModelCooldowns.set(model, now() + 5 * 60_000);
        } else if (response.status === 404) {
          defaultModelCooldowns.set(model, now() + 60 * 60_000);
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
          await waitForGeminiRetry(
            sleep,
            computeJitteredDelayMs(1_000),
            totalBudgetMs - (now() - startedAt),
            signal,
          );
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
