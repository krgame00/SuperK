import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  GeminiRequestError,
  requestGemini,
  requestGeminiRoutes,
  requestOpenAICompatible,
  clearKeyCooldowns,
  defaultModelCooldowns,
  isDailyQuotaExhausted,
  isKeyInCooldown,
  markKeyCooldown,
} from "@/lib/server/geminiRequest";
import { FIXED_IMAGE_MODELS } from "@/lib/translation/imageModelChoices";

const successBody = {
  candidates: [
    {
      content: {
        parts: [{ text: '{"bubbles":[]}' }],
      },
    },
  ],
};

function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function abortError(): DOMException {
  return new DOMException("The operation was aborted", "AbortError");
}

describe("requestGemini", () => {
  beforeEach(() => {
    clearKeyCooldowns();
  });
  test("transport timeout moves to the next model", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(abortError())
      .mockResolvedValueOnce(jsonResponse(successBody));

    const result = await requestGemini({
      apiKeys: ["key-a"],
      models: ["model-a", "model-b"],
      payload: { contents: [] },
      fetchImpl,
    });

    expect(result.model).toBe("model-b");
    expect(String(fetchImpl.mock.calls[1][0])).toContain(
      "/models/model-b:generateContent",
    );
  });

  test("429 rotates to the next API key on the same model", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: "quota" } }, 429),
      )
      .mockResolvedValueOnce(jsonResponse(successBody));

    const result = await requestGemini({
      apiKeys: ["key-a", "key-b"],
      models: ["model-a"],
      payload: { contents: [] },
      fetchImpl,
    });

    expect(result.keyIndex).toBe(1);
    // The API key must travel in the x-goog-api-key header, never the URL
    const headerOf = (index: number): string => {
      const headers = fetchImpl.mock.calls[index][1]?.headers as Record<string, string>;
      return headers["x-goog-api-key"];
    };
    expect(headerOf(0)).toBe("key-a");
    expect(headerOf(1)).toBe("key-b");
    expect(
      fetchImpl.mock.calls.every(([url]) => !String(url).includes("key-a") && !String(url).includes("key-b")),
    ).toBe(true);
    expect(fetchImpl.mock.calls.every(([url]) =>
      String(url).includes("/models/model-a:generateContent"),
    )).toBe(true);
  });

  test("503 retries once before moving to the next model", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: "busy" } }, 503),
      )
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: "still busy" } }, 503),
      )
      .mockResolvedValueOnce(jsonResponse(successBody));

    const result = await requestGemini({
      apiKeys: ["key-a"],
      models: ["model-a", "model-b"],
      payload: { contents: [] },
      fetchImpl,
      sleep: async () => undefined,
    });

    expect(result.model).toBe("model-b");
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(String(fetchImpl.mock.calls[0][0])).toContain(
      "/models/model-a:generateContent",
    );
    expect(String(fetchImpl.mock.calls[1][0])).toContain(
      "/models/model-a:generateContent",
    );
    expect(String(fetchImpl.mock.calls[2][0])).toContain(
      "/models/model-b:generateContent",
    );
  });

  test("503 rotates to next API key immediately without sleeping when multiple keys exist", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: "busy" } }, 503),
      )
      .mockResolvedValueOnce(jsonResponse(successBody));

    const sleepMock = vi.fn().mockResolvedValue(undefined);

    const result = await requestGemini({
      apiKeys: ["key-a", "key-b"],
      models: ["model-a"],
      payload: { contents: [] },
      fetchImpl,
      sleep: sleepMock,
    });

    expect(result.keyIndex).toBe(1);
    expect(sleepMock).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test("503 high demand skips immediately to next model without burning remaining keys", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { message: "This model is currently experiencing high demand. Spikes in demand are usually temporary." } },
          503,
        ),
      )
      .mockResolvedValueOnce(jsonResponse(successBody));

    const result = await requestGemini({
      apiKeys: ["key-a", "key-b", "key-c"],
      models: ["model-overloaded", "model-next"],
      payload: { contents: [] },
      fetchImpl,
      sleep: vi.fn().mockResolvedValue(undefined),
    });

    expect(result.model).toBe("model-next");
    expect(result.keyIndex).toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(String(fetchImpl.mock.calls[0][0])).toContain("/models/model-overloaded:generateContent");
    expect(String(fetchImpl.mock.calls[1][0])).toContain("/models/model-next:generateContent");
  });

  test("transport timeout tries the next key before abandoning Flash Lite", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(abortError())
      .mockResolvedValueOnce(jsonResponse(successBody));

    const result = await requestGemini({
      apiKeys: ["key-a", "key-b"],
      models: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
      payload: { contents: [] },
      fetchImpl,
    });

    expect(result.model).toBe("gemini-3.5-flash-lite");
    expect(result.keyIndex).toBe(1);
    expect(result.meta.attemptCount).toBe(2);
    expect(String(fetchImpl.mock.calls[1][0])).toContain(
      "/models/gemini-3.5-flash-lite:generateContent",
    );
  });

  test("429 on two keys does not skip another project's usable key", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: "quota" } }, 429),
      )
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: "quota" } }, 429),
      )
      .mockResolvedValueOnce(jsonResponse(successBody));

    const result = await requestGemini({
      apiKeys: ["project-a-key", "project-b-key", "project-c-key"],
      models: ["model-exhausted", "model-next"],
      payload: { contents: [] },
      fetchImpl,
    });

    expect(result.model).toBe("model-exhausted");
    expect(result.keyIndex).toBe(2);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(String(fetchImpl.mock.calls[2][0])).toContain(
      "/models/model-exhausted:generateContent",
    );
  });

  test("all transport attempts return a structured timeout error", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValue(abortError());

    const operation = requestGemini({
      apiKeys: ["key-a"],
      models: ["model-a", "model-b"],
      payload: { contents: [] },
      fetchImpl,
    });

    await expect(operation).rejects.toMatchObject({
      code: "GEMINI_TIMEOUT",
      status: 504,
      retryable: true,
    });
    await expect(operation).rejects.not.toThrow("Internal Server Error");
  });

  test("one explicit model never falls back to another model", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValue(abortError());

    await expect(
      requestGemini({
        apiKeys: ["key-a"],
        models: ["chosen-model"],
        payload: { contents: [] },
        fetchImpl,
      }),
    ).rejects.toBeInstanceOf(GeminiRequestError);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String(fetchImpl.mock.calls[0][0])).toContain(
      "/models/chosen-model:generateContent",
    );
  });

  test("the runner never starts an attempt after the total budget", async () => {
    let now = 0;
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => {
      now = 90_000;
      throw abortError();
    });

    await expect(
      requestGemini({
        apiKeys: ["key-a"],
        models: ["model-a", "model-b"],
        payload: { contents: [] },
        fetchImpl,
        now: () => now,
        totalBudgetMs: 90_000,
      }),
    ).rejects.toMatchObject({
      code: "GEMINI_TIMEOUT",
      status: 504,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test("route failures are reported per attempted model-key route", async () => {
    const onRouteFailure = vi.fn();
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ error: { message: "quota" } }, 429))
      .mockResolvedValueOnce(jsonResponse({ error: { message: "unsupported input" } }, 400))
      .mockResolvedValueOnce(jsonResponse(successBody));

    await requestGeminiRoutes({
      routes: [
        { model: "model-a", apiKey: "secret-a", keyId: "key-aaa", keyIndex: 0, keySlot: 1 },
        { model: "model-a", apiKey: "secret-b", keyId: "key-bbb", keyIndex: 1, keySlot: 2 },
        { model: "model-b", apiKey: "secret-a", keyId: "key-aaa", keyIndex: 0, keySlot: 1 },
      ],
      payload: { contents: [] },
      fetchImpl,
      onRouteFailure,
    });

    expect(onRouteFailure).toHaveBeenNthCalledWith(1, expect.objectContaining({ model: "model-a", keyId: "key-aaa" }), expect.objectContaining({ status: 429 }));
    expect(onRouteFailure).toHaveBeenNthCalledWith(2, expect.objectContaining({ model: "model-a", keyId: "key-bbb" }), expect.objectContaining({ status: 400 }));
  });

  test("a route attempt ends at its deadline even when provider fetch ignores abort", async () => {
    vi.useFakeTimers();
    try {
      const fetchImpl = vi.fn<typeof fetch>().mockImplementation(
        () => new Promise<Response>(() => undefined),
      );
      const request = requestGeminiRoutes({
        routes: [{ model: "model-a", apiKey: "secret-a", keyId: "key-aaa", keyIndex: 0, keySlot: 1 }],
        payload: { contents: [] },
        fetchImpl,
        attemptTimeoutMs: 25_000,
        totalBudgetMs: 60_000,
      });
      const outcome = expect(request).rejects.toMatchObject({
        code: "GEMINI_TIMEOUT",
        status: 504,
      });

      await vi.advanceTimersByTimeAsync(25_000);
      await outcome;
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  test("an expired budget releases a claimed recovery trial before provider work", async () => {
    let now = 0;
    const onRouteFailure = vi.fn();
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(requestGeminiRoutes({
      routes: [{ model: "model-a", apiKey: "secret-a", keyId: "key-aaa", keyIndex: 0, keySlot: 1, recoveryTrial: true }],
      payload: { contents: [] },
      fetchImpl,
      now: () => now,
      totalBudgetMs: 60,
      beforeRoute: () => { now = 60; },
      onRouteFailure,
    })).rejects.toMatchObject({ code: "GEMINI_TIMEOUT" });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(onRouteFailure).toHaveBeenCalledWith(
      expect.objectContaining({ recoveryTrial: true }),
      expect.objectContaining({ code: "GEMINI_TIMEOUT" }),
    );
  });

  test("a model-wide capability failure skips the remaining keys for that model", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ error: { message: "model does not support this request" } }, 404))
      .mockResolvedValueOnce(jsonResponse(successBody));

    const result = await requestGeminiRoutes({
      routes: [
        { model: "model-a", apiKey: "secret-a", keyId: "key-aaa", keyIndex: 0, keySlot: 1 },
        { model: "model-a", apiKey: "secret-b", keyId: "key-bbb", keyIndex: 1, keySlot: 2 },
        { model: "model-b", apiKey: "secret-a", keyId: "key-aaa", keyIndex: 0, keySlot: 1 },
      ],
      payload: { contents: [] },
      fetchImpl,
      onRouteFailure: async (_route, error) => error.status === 404 ? "skip-model" : undefined,
    });

    expect(result.model).toBe("model-b");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(String(fetchImpl.mock.calls[0][0])).toContain("/models/model-a:generateContent");
    expect(String(fetchImpl.mock.calls[1][0])).toContain("/models/model-b:generateContent");
  });

  test("a clear high-demand failure skips every remaining key for that model without retrying it", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: "The model is currently experiencing high demand" } }, 503),
      )
      .mockResolvedValueOnce(jsonResponse(successBody));

    const result = await requestGeminiRoutes({
      routes: [
        { model: "model-a", apiKey: "secret-a", keyId: "key-aaa", keyIndex: 0, keySlot: 1 },
        { model: "model-a", apiKey: "secret-b", keyId: "key-bbb", keyIndex: 1, keySlot: 2 },
        { model: "model-b", apiKey: "secret-a", keyId: "key-aaa", keyIndex: 0, keySlot: 1 },
      ],
      payload: { contents: [] },
      fetchImpl,
      sleep: async () => undefined,
      onRouteFailure: async (_route, error) =>
        error.status === 503 ? "skip-model" : undefined,
    });

    expect(result.model).toBe("model-b");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(String(fetchImpl.mock.calls[0][0])).toContain("/models/model-a:generateContent");
    expect(String(fetchImpl.mock.calls[1][0])).toContain("/models/model-b:generateContent");
    expect(result.meta).toMatchObject({
      fallbackCount: 1,
      skippedRouteCount: 1,
    });
  });

  test("reports a real model switch only when the next model attempt begins", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ error: { message: "high demand" } }, 503))
      .mockResolvedValueOnce(jsonResponse(successBody));
    const switches: Array<{ model: string; fallbackCount: number }> = [];

    await requestGeminiRoutes({
      routes: [
        { model: "model-a", apiKey: "secret-a", keyId: "key-aaa", keyIndex: 0, keySlot: 1 },
        { model: "model-a", apiKey: "secret-b", keyId: "key-bbb", keyIndex: 1, keySlot: 2 },
        { model: "model-b", apiKey: "secret-a", keyId: "key-aaa", keyIndex: 0, keySlot: 1 },
      ],
      payload: { contents: [] },
      fetchImpl,
      onRouteFailure: (_route, error) => error.status === 503 ? "skip-model" : undefined,
      onModelSwitch: (event) => switches.push(event),
    });

    expect(switches).toEqual([{ model: "model-b", fallbackCount: 1 }]);
  });

  test("model-wide skip also excludes separated server routes for the overloaded model", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ error: { message: "high demand" } }, 503))
      .mockResolvedValueOnce(jsonResponse({ error: { message: "quota" } }, 429))
      .mockResolvedValueOnce(jsonResponse(successBody));

    const result = await requestGeminiRoutes({
      routes: [
        { model: "model-a", apiKey: "user-a", keyId: "key-aaa", keyIndex: 0, keySlot: 1, keyOwner: "user" },
        { model: "model-b", apiKey: "user-b", keyId: "key-bbb", keyIndex: 1, keySlot: 2, keyOwner: "user" },
        { model: "model-a", apiKey: "server-a", keyId: "key-ccc", keyIndex: 2, keySlot: 3, keyOwner: "server" },
        { model: "model-c", apiKey: "server-c", keyId: "key-ddd", keyIndex: 3, keySlot: 4, keyOwner: "server" },
      ],
      payload: { contents: [] },
      fetchImpl,
      onRouteFailure: (_route, error) => error.status === 503 ? "skip-model" : undefined,
    });

    expect(result.model).toBe("model-c");
    expect(result.meta.skippedRouteCount).toBe(1);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  test("a generic 502 retries the same route once before falling back", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ error: { message: "bad gateway" } }, 502))
      .mockResolvedValueOnce(jsonResponse(successBody));
    const result = await requestGeminiRoutes({
      routes: [
        { model: "model-a", apiKey: "secret-a", keyId: "key-aaa", keyIndex: 0, keySlot: 1 },
        { model: "model-b", apiKey: "secret-b", keyId: "key-bbb", keyIndex: 1, keySlot: 2 },
      ],
      payload: { contents: [] },
      fetchImpl,
      sleep: async () => undefined,
    });
    expect(result.model).toBe("model-a");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test("provider and transport errors never echo the route's raw key", async () => {
    const route = { model: "model-a", apiKey: "secret-credential-value", keyId: "key-aaa", keyIndex: 0, keySlot: 1 };
    const providerFetch = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({ error: { message: "key secret-credential-value exhausted" } }, 429),
    );
    let providerError: unknown;
    try {
      await requestGeminiRoutes({ routes: [route], payload: { contents: [] }, fetchImpl: providerFetch });
    } catch (error) {
      providerError = error;
    }
    expect(JSON.stringify(providerError)).not.toContain(route.apiKey);
    expect(String(providerError)).not.toContain(route.apiKey);

    const transportFetch = vi.fn<typeof fetch>().mockRejectedValue(
      new Error(`transport failed for ${route.apiKey}`),
    );
    let transportError: unknown;
    try {
      await requestGeminiRoutes({ routes: [route], payload: { contents: [] }, fetchImpl: transportFetch });
    } catch (error) {
      transportError = error;
    }
    expect(JSON.stringify(transportError)).not.toContain(route.apiKey);
    expect(String(transportError)).not.toContain(route.apiKey);
  });

  test("explicit catalog routes preserve model-key order and return safe route diagnostics", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ error: { message: "quota" } }, 429))
      .mockResolvedValueOnce(jsonResponse(successBody));

    const result = await requestGeminiRoutes({
      routes: [
        { model: "model-a", apiKey: "secret-a", keyId: "key-aaa", keyIndex: 0, keySlot: 1 },
        { model: "model-a", apiKey: "secret-b", keyId: "key-bbb", keyIndex: 1, keySlot: 2 },
        { model: "model-b", apiKey: "secret-a", keyId: "key-aaa", keyIndex: 0, keySlot: 1 },
      ],
      payload: { contents: [] },
      fetchImpl,
    });

    expect(result).toMatchObject({ model: "model-a", keyIndex: 1, keyId: "key-bbb", keySlot: 2 });
    expect(result.meta).toMatchObject({ model: "model-a", keySlot: 2, attemptCount: 2, fallbackCount: 1 });
    expect(fetchImpl.mock.calls.map(([url]) => String(url))).toEqual([
      expect.stringContaining("/models/model-a:generateContent"),
      expect.stringContaining("/models/model-a:generateContent"),
    ]);
    expect(JSON.stringify(result)).not.toContain("secret-a");
    expect(JSON.stringify(result)).not.toContain("secret-b");
  });

  test("successful-route latency excludes time spent on earlier failed routes", async () => {
    let now = 0;
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => {
      if (fetchImpl.mock.calls.length === 1) {
        now = 100;
        return jsonResponse({ error: { message: "quota" } }, 429);
      }
      now = 105;
      return jsonResponse(successBody);
    });

    const result = await requestGeminiRoutes({
      routes: [
        { model: "model-a", apiKey: "secret-a", keyId: "key-aaa", keyIndex: 0, keySlot: 1 },
        { model: "model-b", apiKey: "secret-b", keyId: "key-bbb", keyIndex: 1, keySlot: 2 },
      ],
      payload: { contents: [] },
      fetchImpl,
      now: () => now,
    });

    expect(result.meta).toMatchObject({ elapsedMs: 105, routeElapsedMs: 5, fallbackCount: 1 });
  });

  test("terminal quota failure carries safe diagnostics without raw credentials", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({ error: { message: "quota" } }, 429),
    );

    let thrown: unknown;
    try {
      await requestGeminiRoutes({
        routes: [
          { model: "model-a", apiKey: "secret-a", keyId: "key-aaa", keyIndex: 0, keySlot: 1, keyOwner: "user" },
        ],
        payload: { contents: [] },
        fetchImpl,
      });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toMatchObject({
      code: "GEMINI_QUOTA",
      meta: expect.objectContaining({
        model: "model-a",
        keyId: "key-aaa",
        keyOwner: "user",
        attemptCount: 1,
        fallbackCount: 1,
        cooldownReason: "quota",
        finalErrorCode: "quota",
      }),
    });
    expect(JSON.stringify(thrown)).not.toContain("secret-a");
  });
});

describe("requestOpenAICompatible", () => {
  const openAiSuccessBody = {
    choices: [
      {
        message: {
          content: '{"bubbles":[]}',
        },
        finish_reason: "stop",
      },
    ],
  };

  test("retries on 429 rate limit and succeeds on recovery", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: "Rate limit exceeded" } }, 429),
      )
      .mockResolvedValueOnce(jsonResponse(openAiSuccessBody));

    const result = await requestOpenAICompatible({
      baseUrl: "http://localhost:20128/v1",
      apiKey: "test-key",
      model: "11asd",
      payload: { messages: [] },
      fetchImpl,
      sleep: async () => undefined,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.data).toEqual(openAiSuccessBody);
  });
});

describe("key cooldown circuit breaker", () => {
  test("isKeyInCooldown and markKeyCooldown manage cooldown expiry", () => {
    const cooldowns = new Map<string, number>();
    expect(isKeyInCooldown("key-1", 1000, cooldowns)).toBe(false);

    markKeyCooldown("key-1", 5000, cooldowns);
    expect(isKeyInCooldown("key-1", 1000, cooldowns)).toBe(true);
    expect(isKeyInCooldown("key-1", 4999, cooldowns)).toBe(true);
    expect(isKeyInCooldown("key-1", 5000, cooldowns)).toBe(false);
    expect(isKeyInCooldown("key-1", 6000, cooldowns)).toBe(false);

    markKeyCooldown("key-2", 10000, cooldowns);
    clearKeyCooldowns(cooldowns);
    expect(isKeyInCooldown("key-2", 1000, cooldowns)).toBe(false);
  });

  test("skips keys in cooldown when healthy keys are available", async () => {
    const cooldowns = new Map<string, number>();
    markKeyCooldown("key-a", 100_000, cooldowns);

    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(successBody));

    const result = await requestGemini({
      apiKeys: ["key-a", "key-b"],
      models: ["model-a"],
      payload: { contents: [] },
      fetchImpl,
      keyCooldowns: cooldowns,
      now: () => 1000,
    });

    expect(result.keyIndex).toBe(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const headers = fetchImpl.mock.calls[0][1]?.headers as Record<string, string>;
    expect(headers["x-goog-api-key"]).toBe("key-b");
  });

  test("falls back to cooldown keys if all keys are currently in cooldown (no deadlock)", async () => {
    const cooldowns = new Map<string, number>();
    markKeyCooldown("key-a", 100_000, cooldowns);
    markKeyCooldown("key-b", 100_000, cooldowns);

    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(successBody));

    const result = await requestGemini({
      apiKeys: ["key-a", "key-b"],
      models: ["model-a"],
      payload: { contents: [] },
      fetchImpl,
      keyCooldowns: cooldowns,
      now: () => 1000,
    });

    expect(result.keyIndex).toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const headers = fetchImpl.mock.calls[0][1]?.headers as Record<string, string>;
    expect(headers["x-goog-api-key"]).toBe("key-a");
  });

  test("marks key in cooldown on 503 error", async () => {
    const cooldowns = new Map<string, number>();
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ error: { message: "high demand" } }, 503))
      .mockResolvedValueOnce(jsonResponse(successBody));

    const result = await requestGemini({
      apiKeys: ["key-a", "key-b"],
      models: ["model-a"],
      payload: { contents: [] },
      fetchImpl,
      keyCooldowns: cooldowns,
      now: () => 1000,
    });

    expect(result.keyIndex).toBe(1);
    expect(isKeyInCooldown("key-a", 1500, cooldowns)).toBe(true);
  });

  test("marks key in cooldown on transport timeout", async () => {
    const cooldowns = new Map<string, number>();
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(abortError())
      .mockResolvedValueOnce(jsonResponse(successBody));

    const result = await requestGemini({
      apiKeys: ["key-a", "key-b"],
      models: ["model-a"],
      payload: { contents: [] },
      fetchImpl,
      keyCooldowns: cooldowns,
      now: () => 1000,
    });

    expect(result.keyIndex).toBe(1);
    expect(isKeyInCooldown("key-a", 1500, cooldowns)).toBe(true);
  });

  test("clears key cooldown on successful request", async () => {
    const cooldowns = new Map<string, number>();
    markKeyCooldown("key-a", 100_000, cooldowns);
    markKeyCooldown("key-b", 100_000, cooldowns);

    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(successBody));

    const result = await requestGemini({
      apiKeys: ["key-a"],
      models: ["model-a"],
      payload: { contents: [] },
      fetchImpl,
      keyCooldowns: cooldowns,
      now: () => 1000,
    });

    expect(result.keyIndex).toBe(0);
    expect(isKeyInCooldown("key-a", 1500, cooldowns)).toBe(false);
  });
});

test("a pre-aborted signal stops requestGemini before any upstream call", async () => {
  const controller = new AbortController();
  controller.abort();
  const fetchImpl = vi.fn();

  await expect(
    requestGemini({
      apiKeys: ["key-a"],
      models: ["gemini-test"],
      payload: {},
      signal: controller.signal,
      fetchImpl,
    }),
  ).rejects.toMatchObject({ code: "REQUEST_ABORTED", status: 499 });
  expect(fetchImpl).not.toHaveBeenCalled();
});

test("a mid-flight abort stops requestOpenAICompatible with REQUEST_ABORTED", async () => {
  const controller = new AbortController();
  const hungFetch = vi.fn(
    (_url: string, init: RequestInit): Promise<unknown> =>
      new Promise((_resolve, reject) => {
        (init.signal as AbortSignal).addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      }),
  ) as unknown as typeof fetch;

  const pending = requestOpenAICompatible({
    baseUrl: "https://proxy.test",
    apiKey: "key-a",
    model: "test-model",
    payload: {},
    signal: controller.signal,
    fetchImpl: hungFetch,
    sleep: vi.fn().mockResolvedValue(undefined),
  });
  await Promise.resolve();
  controller.abort();

  await expect(pending).rejects.toMatchObject({
    code: "REQUEST_ABORTED",
    status: 499,
  });
  // Only the first attempt ran — the abort stopped the retry loop.
  expect(hungFetch).toHaveBeenCalledTimes(1);
});

test("immediately fast-falls back to next model on 429 daily quota without looping through all keys", async () => {
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      jsonResponse(
        {
          error: {
            message:
              "Generate content requests per day limit exceeded on Free Tier (limit: 20).",
            status: "RESOURCE_EXHAUSTED",
          },
        },
        429,
      ),
    )
    .mockResolvedValueOnce(jsonResponse(successBody));

  const result = await requestGemini({
    apiKeys: ["key-1", "key-2", "key-3", "key-4", "key-5"],
    models: ["gemini-3.8-flash", "gemini-3.5-flash-lite"],
    payload: { contents: [] },
    fetchImpl,
  });

  expect(result.model).toBe("gemini-3.5-flash-lite");
  expect(result.meta.attemptCount).toBe(2);
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  expect(String(fetchImpl.mock.calls[0][0])).toContain("/models/gemini-3.8-flash:");
  expect(String(fetchImpl.mock.calls[1][0])).toContain("/models/gemini-3.5-flash-lite:");
});

test("standard 15 RPM quota error rotates to next key on same model and does not trigger daily model cooldown", async () => {
  defaultModelCooldowns.clear();
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      jsonResponse(
        {
          error: {
            message:
              "Resource has been exhausted (e.g. check quota). Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_requests, limit: 15",
          },
        },
        429,
      ),
    )
    .mockResolvedValueOnce(jsonResponse(successBody));

  const result = await requestGemini({
    apiKeys: ["key-1", "key-2"],
    models: ["gemini-3.5-flash-lite", "gemini-3.8-flash"],
    payload: { contents: [] },
    fetchImpl,
    sleep: async () => undefined,
  });

  expect(result.model).toBe("gemini-3.5-flash-lite");
  expect(result.keyIndex).toBe(1);
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  expect(defaultModelCooldowns.has("gemini-3.5-flash-lite")).toBe(false);
});

test("HTTP 401 rotates to next key on the same model instead of aborting key loop", async () => {
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      jsonResponse(
        {
          error: {
            message: "API key not valid. Please pass a valid API key.",
            status: "UNAUTHENTICATED",
          },
        },
        401,
      ),
    )
    .mockResolvedValueOnce(jsonResponse(successBody));

  const result = await requestGemini({
    apiKeys: ["invalid-key", "valid-key"],
    models: ["gemini-3.5-flash-lite", "gemini-3.8-flash"],
    payload: { contents: [] },
    fetchImpl,
    sleep: async () => undefined,
  });

  expect(result.model).toBe("gemini-3.5-flash-lite");
  expect(result.keyIndex).toBe(1);
  expect(fetchImpl).toHaveBeenCalledTimes(2);
});

test("tries all keys in multi-key pool before considering model fallback", async () => {
  const cooldowns = new Map<string, number>();
  markKeyCooldown("key-1", 100_000, cooldowns);
  markKeyCooldown("key-2", 100_000, cooldowns);

  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(jsonResponse(successBody));

  const result = await requestGemini({
    apiKeys: ["key-1", "key-2", "key-3"],
    models: ["gemini-3.5-flash-lite", "gemini-3.8-flash"],
    payload: { contents: [] },
    fetchImpl,
    keyCooldowns: cooldowns,
    now: () => 1000,
  });

  expect(result.model).toBe("gemini-3.5-flash-lite");
  expect(result.keyIndex).toBe(2);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

test("HTTP 503 high demand sets a 5-minute model cooldown and falls back to next model", async () => {
  defaultModelCooldowns.clear();
  const startTime = 1_000_000;
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      jsonResponse(
        {
          error: {
            message:
              "This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.",
            code: 503,
            status: "UNAVAILABLE",
          },
        },
        503,
      ),
    )
    .mockResolvedValueOnce(jsonResponse(successBody));

  const result = await requestGemini({
    apiKeys: ["key-1"],
    models: ["gemini-3.5-flash-lite", "gemini-3.8-flash"],
    payload: { contents: [] },
    fetchImpl,
    now: () => startTime,
    sleep: async () => undefined,
  });

  expect(result.model).toBe("gemini-3.8-flash");
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  expect(defaultModelCooldowns.get("gemini-3.5-flash-lite")).toBe(
    startTime + 5 * 60_000,
  );
});

test("Phase 1: model-hop when first model is blocked by safety filter", async () => {
  const modelSwitches: Array<{ model: string; fallbackCount: number }> = [];
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      jsonResponse({
        promptFeedback: { blockReason: "OTHER" },
      }),
    )
    .mockResolvedValueOnce(
      jsonResponse({
        candidates: [
          {
            content: {
              parts: [{ text: '{"bubbles":[{"t":"สวัสดี","box":[10,10,50,50]}]}' }],
            },
          },
        ],
        usageMetadata: {
          promptTokenCount: 150,
          candidatesTokenCount: 30,
          totalTokenCount: 180,
        },
      }),
    );

  const result = await requestGemini({
    apiKeys: ["key-1"],
    models: ["gemini-3.8-flash", "gemini-3.5-flash-lite"],
    payload: { contents: [] },
    fetchImpl,
    maxValidationHops: 3,
    onModelSwitch: (evt) => modelSwitches.push(evt),
    validateResponse: (data) => {
      const resp = data as { promptFeedback?: { blockReason?: string } };
      if (resp.promptFeedback?.blockReason) {
        return { valid: false, reason: "safety", blockReason: resp.promptFeedback.blockReason };
      }
      return { valid: true };
    },
  });

  expect(result.model).toBe("gemini-3.5-flash-lite");
  expect(result.meta.attemptCount).toBe(2);
  expect(result.meta.fallbackCount).toBe(1);
  expect(result.meta.ladderStep).toBe("hop");
  expect(result.meta.usageMetadata).toEqual({
    promptTokenCount: 150,
    candidatesTokenCount: 30,
    totalTokenCount: 180,
  });
  expect(modelSwitches).toEqual([
    { model: "gemini-3.5-flash-lite", fallbackCount: 1 },
  ]);
});

test("Phase 1: throws SAFETY_BLOCKED with status 400 when all models are blocked up to maxValidationHops", async () => {
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockImplementation(async () =>
      jsonResponse({
        promptFeedback: { blockReason: "OTHER" },
      }),
    );

  await expect(
    requestGemini({
      apiKeys: ["key-1"],
      models: ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.7-flash", "gemini-3.6-flash"],
      payload: { contents: [] },
      fetchImpl,
      maxValidationHops: 3,
      validateResponse: (data) => {
        const resp = data as { promptFeedback?: { blockReason?: string } };
        if (resp.promptFeedback?.blockReason) {
          return { valid: false, reason: "safety", blockReason: resp.promptFeedback.blockReason };
        }
        return { valid: true };
      },
    }),
  ).rejects.toMatchObject({
    code: "SAFETY_BLOCKED",
    status: 400,
  });

  // Hops are bounded by maxValidationHops (3 attempts), does not exhaust 4th model
  expect(fetchImpl).toHaveBeenCalledTimes(3);
});

test("Phase 0: unblocked first-attempt returns ladderStep full", async () => {
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      jsonResponse({
        candidates: [{ content: { parts: [{ text: '{"bubbles":[]}' }] } }],
        usageMetadata: { promptTokenCount: 80, candidatesTokenCount: 5, totalTokenCount: 85 },
      }),
    );

  const result = await requestGemini({
    apiKeys: ["key-1"],
    models: ["gemini-3.5-flash-lite"],
    payload: { contents: [] },
    fetchImpl,
    validateResponse: () => ({ valid: true }),
  });

  expect(result.meta.ladderStep).toBe("full");
  expect(result.meta.fallbackCount).toBe(0);
  expect(result.meta.usageMetadata?.totalTokenCount).toBe(85);
});

test("HTTP 404 sets a 60-minute model cooldown and skips that model on subsequent calls", async () => {
  defaultModelCooldowns.clear();
  const startTime = 2_000_000;
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      jsonResponse(
        { error: { message: "models/dead-model is no longer available" } },
        404,
      ),
    )
    .mockResolvedValueOnce(jsonResponse(successBody))
    .mockResolvedValueOnce(jsonResponse(successBody));

  const first = await requestGemini({
    apiKeys: ["key-1"],
    models: ["dead-model", "live-model"],
    payload: { contents: [] },
    fetchImpl,
    now: () => startTime,
    sleep: async () => undefined,
  });

  expect(first.model).toBe("live-model");
  expect(defaultModelCooldowns.get("dead-model")).toBe(startTime + 60 * 60_000);

  const second = await requestGemini({
    apiKeys: ["key-1"],
    models: ["dead-model", "live-model"],
    payload: { contents: [] },
    fetchImpl,
    now: () => startTime + 1_000,
    sleep: async () => undefined,
  });

  expect(second.model).toBe("live-model");
  expect(fetchImpl).toHaveBeenCalledTimes(3);
  expect(String(fetchImpl.mock.calls[2][0])).toContain("/models/live-model:");
});

test("HTTP 404 on an earlier model does not mask a later 429 quota error", async () => {
  defaultModelCooldowns.clear();
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      jsonResponse(
        { error: { message: "models/dead-model is no longer available" } },
        404,
      ),
    )
    .mockResolvedValueOnce(
      jsonResponse(
        { error: { message: "Quota exceeded for metric" } },
        429,
      ),
    );

  await expect(
    requestGemini({
      apiKeys: ["key-1"],
      models: ["dead-model", "model-quota"],
      payload: { contents: [] },
      fetchImpl,
      sleep: async () => undefined,
    }),
  ).rejects.toMatchObject({
    status: 429,
    code: "GEMINI_QUOTA",
    retryable: true,
    model: "model-quota",
  });
});

test("FIXED_IMAGE_MODELS prioritizes 500-RPD Flash Lite pair, includes active 20-RPD models, excludes gemini-4-argon, and demotes 0/0 models", () => {
  expect(FIXED_IMAGE_MODELS.slice(0, 2)).toEqual([
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
  ]);
  expect(FIXED_IMAGE_MODELS).toContain("gemini-helium");
  expect(FIXED_IMAGE_MODELS).toContain("gemini-3-flash-preview");
  expect(FIXED_IMAGE_MODELS).not.toContain("gemini-4-argon");
  const unstableIdx = FIXED_IMAGE_MODELS.indexOf("gemini-3.6-flash");
  expect(FIXED_IMAGE_MODELS.indexOf("gemini-4-carbon")).toBeGreaterThan(unstableIdx);
  expect(FIXED_IMAGE_MODELS.indexOf("gemini-3.1-pro-preview")).toBeGreaterThan(unstableIdx);
});

test("free-tier 15 RPM error rotates keys on same model without triggering 30-minute model cooldown", async () => {
  clearKeyCooldowns();
  defaultModelCooldowns.clear();
  const msg =
    "Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 15";
  expect(isDailyQuotaExhausted(429, msg)).toBe(false);

  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(jsonResponse({ error: { message: msg } }, 429))
    .mockResolvedValueOnce(jsonResponse(successBody));

  const result = await requestGemini({
    apiKeys: ["key-1", "key-2"],
    models: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
    payload: { contents: [] },
    fetchImpl,
    sleep: async () => undefined,
  });

  expect(result.model).toBe("gemini-3.5-flash-lite");
  expect(result.keyIndex).toBe(1);
  expect(defaultModelCooldowns.has("gemini-3.5-flash-lite")).toBe(false);
});

test("free-tier limit: 0 error triggers 30-minute model cooldown and fast-falls back", async () => {
  clearKeyCooldowns();
  defaultModelCooldowns.clear();
  const startTime = 3_000_000;
  const msg =
    "Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0";
  expect(isDailyQuotaExhausted(429, msg)).toBe(true);

  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(jsonResponse({ error: { message: msg } }, 429))
    .mockResolvedValueOnce(jsonResponse(successBody));

  const result = await requestGemini({
    apiKeys: ["key-1", "key-2", "key-3"],
    models: ["gemini-4-carbon", "gemini-3.5-flash-lite"],
    payload: { contents: [] },
    fetchImpl,
    now: () => startTime,
    sleep: async () => undefined,
  });

  expect(result.model).toBe("gemini-3.5-flash-lite");
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  expect(defaultModelCooldowns.get("gemini-4-carbon")).toBe(startTime + 30 * 60_000);
});

test("isDailyQuotaExhausted distinguishes daily/RPD metrics from per-minute and token limits", () => {
  expect(
    isDailyQuotaExhausted(429, "Quota exceeded: GenerateRequestsPerDayPerProjectPerModel-FreeTier"),
  ).toBe(true);
  expect(
    isDailyQuotaExhausted(429, "Quota exceeded for metric: generate_content_free_tier_requests, limit: 500"),
  ).toBe(true);
  expect(
    isDailyQuotaExhausted(429, "Quota exceeded: GenerateRequestsPerMinutePerProjectPerModel-FreeTier, limit: 20"),
  ).toBe(false);
  expect(
    isDailyQuotaExhausted(429, "Quota exceeded for metric: generate_content_free_tier_input_token_count, limit: 250000"),
  ).toBe(false);
});




