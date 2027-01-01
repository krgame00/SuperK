import {
  GeminiRequestError,
  TIMEOUT_MESSAGE,
  defaultSleep,
  errorMessage,
  errorName,
  extractOpenAIUsageMetadata,
  linkExternalAbort,
  retryAfterMsFromHeaders,
  throwIfRequestAborted,
  upstreamError,
  upstreamMessage,
  waitForGeminiRetry,
  type OpenAICompatibleResult,
} from "@/lib/server/geminiRetryPolicy";
import { getPinnedDispatcher, type PinnedRequestInit } from "@/lib/server/pinnedFetch";

function redactKey(message: string, apiKey: string): string {
  return apiKey ? message.replaceAll(apiKey, "[REDACTED]") : message;
}

export interface OpenAICompatibleOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  payload: Record<string, unknown>;
  attemptTimeoutMs?: number;
  totalBudgetMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (milliseconds: number) => Promise<void>;
  /** Aborts the in-flight upstream attempt and stops further attempts. */
  signal?: AbortSignal;
  /** Optional pre-validated hostname & resolved IPs for DNS-rebinding TOCTOU pinning. */
  pinnedHostname?: string;
  resolvedIps?: readonly string[];
}

export async function requestOpenAICompatible<T = unknown>(
  options: OpenAICompatibleOptions,
): Promise<OpenAICompatibleResult<T>> {
  const {
    baseUrl,
    apiKey,
    model,
    payload,
    attemptTimeoutMs = 60_000,
    totalBudgetMs = 180_000,
    fetchImpl = globalThis.fetch,
    now = Date.now,
    sleep = defaultSleep,
    signal,
    pinnedHostname,
    resolvedIps,
  } = options;

  const pinnedDispatcher =
    pinnedHostname && resolvedIps && resolvedIps.length > 0
      ? getPinnedDispatcher(pinnedHostname, resolvedIps)
      : undefined;

  const startedAt = now();
  const normalizedBase = baseUrl.replace(/\/+$/, "");
  const url = normalizedBase.endsWith("/chat/completions")
    ? normalizedBase
    : `${normalizedBase}/chat/completions`;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
  };

  let firstHttpError: GeminiRequestError | undefined;
  let sawTransportFailure = false;
  let retryAttempt = 0;
  let attemptCount = 0;

  while (now() - startedAt < totalBudgetMs) {
    const remaining = totalBudgetMs - (now() - startedAt);
    if (remaining <= 0) {
      throw new GeminiRequestError(
        TIMEOUT_MESSAGE,
        "GEMINI_TIMEOUT",
        504,
        true,
      );
    }
    throwIfRequestAborted(signal);

    attemptCount++;
    const controller = new AbortController();
    const detachAbort = linkExternalAbort(controller, signal);
    let timeoutFired = false;
    const timer = setTimeout(
      () => {
        timeoutFired = true;
        controller.abort();
      },
      Math.min(attemptTimeoutMs, remaining),
    );
    let response: Response;
    let data: unknown;

    try {
      const fetchInit: PinnedRequestInit = {
        method: "POST",
        headers,
        body: JSON.stringify({ ...payload, model }),
        signal: controller.signal,
        cache: "no-store",
        redirect: "error",
        ...(pinnedDispatcher ? { dispatcher: pinnedDispatcher } : {}),
      };
      response = await fetchImpl(url, fetchInit);

      try {
        data = await response.json();
      } catch (jsonErr: unknown) {
        if (timeoutFired || controller.signal.aborted) {
          throw jsonErr;
        }
        data = {
          error: {
            message: `OpenAI-compatible returned invalid JSON (${response.status})`,
          },
        };
      }
    } catch (fetchOrBodyErr: unknown) {
      sawTransportFailure = true;
      // An external (client) abort must surface as REQUEST_ABORTED, not be
      // misclassified as an upstream timeout and retried.
      throwIfRequestAborted(signal);
      const isTimeout =
        timeoutFired ||
        controller.signal.aborted ||
        errorName(fetchOrBodyErr) === "AbortError" ||
        errorName(fetchOrBodyErr) === "TimeoutError";
      if (isTimeout) {
        firstHttpError ??= new GeminiRequestError(
          TIMEOUT_MESSAGE,
          "GEMINI_TIMEOUT",
          504,
          true,
          undefined,
          undefined,
          undefined,
          undefined,
          true,
        );
      } else {
        firstHttpError ??= new GeminiRequestError(
          redactKey(errorMessage(fetchOrBodyErr) || "OpenAI-compatible network transport error", apiKey),
          "GEMINI_UPSTREAM",
          502,
          true,
          undefined,
          undefined,
          undefined,
          undefined,
          true,
        );
      }
      break;
    } finally {
      clearTimeout(timer);
      detachAbort();
    }

    if (response.ok) {
      return {
        data: data as T,
        model,
        meta: {
          provider: "openai_compatible",
          model,
          attemptCount,
          elapsedMs: now() - startedAt,
          fallbackCount: retryAttempt,
          usageMetadata: extractOpenAIUsageMetadata(data),
        },
      };
    }

    const error = upstreamError(
      redactKey(upstreamMessage(data, response.status), apiKey),
      response.status,
      retryAfterMsFromHeaders(response.headers, now()),
    );
    firstHttpError ??= error;

    // Retry on 429 (Rate Limit / Quota) and 5xx (Server Busy / Bad Gateway) with Exponential Backoff
    if (response.status === 429 || response.status >= 500) {
      retryAttempt++;
      if (retryAttempt <= 3) {
        const delayMs =
          response.status === 429
            ? Math.min(2000 * Math.pow(2, retryAttempt - 1), 8000)
            : 1000 * retryAttempt;
        await waitForGeminiRetry(sleep, delayMs, totalBudgetMs - (now() - startedAt), signal);
        continue;
      }
    }
    break;
  }

  if (firstHttpError) throw firstHttpError;
  if (sawTransportFailure) {
    throw new GeminiRequestError(
      TIMEOUT_MESSAGE,
      "GEMINI_TIMEOUT",
      504,
      true,
    );
  }
  throw upstreamError("OpenAI-compatible request could not be completed", 502);
}
