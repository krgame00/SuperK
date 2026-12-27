import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/server/geminiRequest", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/geminiRequest")>();
  return {
    ...actual,
    requestGemini: vi.fn(),
  };
});

vi.mock("@/lib/server/geminiTranslationRouter", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/geminiTranslationRouter")>();
  return {
    ...actual,
    executeGeminiTranslation: vi.fn(),
  };
});

import { GeminiRequestError, requestGemini } from "@/lib/server/geminiRequest";
import { GeminiRoutingError } from "@/lib/server/geminiCatalog";
import { buildOrderedGeminiKeyPool } from "@/lib/server/geminiCatalogTypes";
import { executeGeminiTranslation } from "@/lib/server/geminiTranslationRouter";
import { POST as translateImage } from "@/src/app/api/translate/route";
import { POST as translateText } from "@/src/app/api/translate-text/route";

const requestGeminiMock = vi.mocked(requestGemini);
const executeMock = vi.mocked(executeGeminiTranslation);

function successResult(model = "gemini-3.5-flash-lite") {
  return {
    data: {
      candidates: [{ content: { parts: [{ text: '{"bubbles":[]}' }] } }],
    },
    keyIndex: 0,
    keyId: "key-user",
    keySlot: 1,
    model,
    meta: {
      provider: "gemini" as const,
      model,
      keyId: "key-user",
      keySlot: 1,
      keyOwner: "user" as const,
      attemptCount: 1,
      elapsedMs: 5,
      fallbackCount: 0,
      skippedRouteCount: 0,
    },
  };
}

const originalImageRouter = process.env.SUPERK_GEMINI_IMAGE_ROUTER;

describe("translation routes use shared Gemini routing for image workflow", () => {
  beforeEach(() => {
    requestGeminiMock.mockReset();
    executeMock.mockReset();
    executeMock.mockResolvedValue(successResult());
    requestGeminiMock.mockResolvedValue(successResult());
    delete process.env.SUPERK_TRANSLATE_BASE_URL;
    delete process.env.SUPERK_TRANSLATE_API_KEY;
    process.env.SUPERK_GEMINI_IMAGE_ROUTER = "dynamic";
    process.env.GEMINI_API_KEY = "server-a,server-b";
  });

  test("default image translation (without SUPERK_GEMINI_IMAGE_ROUTER=dynamic) uses verified fixed requestGemini baseline", async () => {
    delete process.env.SUPERK_GEMINI_IMAGE_ROUTER;

    const response = await translateImage(new Request("http://localhost/api/translate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        imageBase64: "valid-base64",
        mimeType: "image/png",
        targetLang: "Thai",
        modelPreference: "auto",
        apiKey: "user-a,user-b",
      }),
    }));

    expect(response.status).toBe(200);
    expect(requestGeminiMock).toHaveBeenCalledWith(expect.objectContaining({
      apiKeys: ["user-a", "user-b", "server-a", "server-b"],
      models: expect.arrayContaining(["gemini-3.5-flash-lite", "gemini-3.8-flash"]),
    }));
    expect(executeMock).not.toHaveBeenCalled();
    if (originalImageRouter === undefined) delete process.env.SUPERK_GEMINI_IMAGE_ROUTER;
    else process.env.SUPERK_GEMINI_IMAGE_ROUTER = originalImageRouter;
  });

  test("image translation passes ownership-scoped user and server pools to shared routing", async () => {
    const response = await translateImage(new Request("http://localhost/api/translate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        imageBase64: "valid-base64",
        mimeType: "image/png",
        targetLang: "Thai",
        modelPreference: "auto",
        apiKey: "user-a,user-b",
        allowPreview: true,
      }),
    }));

    expect(response.status).toBe(200);
    expect(executeMock).toHaveBeenCalledWith(expect.objectContaining({
      workflow: "image",
      userApiKeyRaw: "user-a,user-b",
      serverApiKeyRaw: "server-a,server-b",
      modelPreference: "auto",
      allowPreview: true,
      attemptTimeoutMs: 25_000,
      totalBudgetMs: 60_000,
    }));
    expect(requestGeminiMock).not.toHaveBeenCalled();
    const validateSuccess = executeMock.mock.calls[0][0].validateSuccess;
    expect(validateSuccess).toBeTypeOf("function");
    expect(validateSuccess?.({ promptFeedback: { blockReason: "SAFETY" } })).toBe(false);
    expect(validateSuccess?.({ candidates: [{ content: { parts: [{ text: "not json" }] } }] })).toBe(false);
    expect(validateSuccess?.({ candidates: [{ content: { parts: [{ text: '{"bubbles":[]}' }] } }] })).toBe(true);
  });

  test("text translation honors the request's user key and canonical model order", async () => {
    const response = await translateText(new Request("http://localhost/api/translate-text", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        bubbles: [{ t: "hello", box: [0, 0, 100, 100] }],
        targetLang: "Thai",
        modelPreference: "auto",
        apiKey: "user-text-key",
      }),
    }));

    expect(response.status).toBe(200);
    expect(requestGeminiMock).toHaveBeenCalledWith(expect.objectContaining({
      apiKeys: ["user-text-key", "server-a", "server-b"],
      models: expect.arrayContaining(["gemini-3.5-flash-lite", "gemini-3.8-flash"]),
    }));
    expect(requestGeminiMock.mock.calls[0][0].models.slice(0, 5)).toEqual([
      "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.8-flash", "gemini-4-hydrogen", "gemini-helium",
    ]);
    expect(executeMock).not.toHaveBeenCalled();
  });

  test("manual model selection stays on the requested model in shared image routing", async () => {
    executeMock.mockResolvedValueOnce(successResult("gemini-3.8-flash"));

    const response = await translateImage(new Request("http://localhost/api/translate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        imageBase64: "valid-base64",
        mimeType: "image/png",
        targetLang: "Thai",
        modelPreference: "gemini-3.8-flash",
        apiKey: "user-only",
      }),
    }));

    expect(response.status).toBe(200);
    expect(executeMock).toHaveBeenCalledWith(expect.objectContaining({
      workflow: "image",
      userApiKeyRaw: "user-only",
      serverApiKeyRaw: "server-a,server-b",
      modelPreference: "gemini-3.8-flash",
    }));
    expect(requestGeminiMock).not.toHaveBeenCalled();
  });

  test("buildOrderedGeminiKeyPool deduplicates, orders user keys first, and enforces key limit", () => {
    const manyUserKeys = Array.from({ length: 12 }, (_, i) => `user-k${i + 1}`).join(",");
    const pool = buildOrderedGeminiKeyPool(
      `user-k1,${manyUserKeys}`,
      "user-k2,server-1,server-2",
    );
    expect(pool.userKeys).toHaveLength(10);
    expect(pool.userKeys[0]).toBe("user-k1");
    expect(pool.apiKeys).toHaveLength(10);
    expect(pool.rotationLength).toBe(10);

    const mixed = buildOrderedGeminiKeyPool("u1,u2", "u2,s1,s2");
    expect(mixed.userKeys).toEqual(["u1", "u2"]);
    expect(mixed.serverKeys).toEqual(["u2", "s1", "s2"]);
    expect(mixed.apiKeys).toEqual(["u1", "u2", "s1", "s2"]);
    expect(mixed.rotationLength).toBe(2);

    const serverOnly = buildOrderedGeminiKeyPool("", "s1,s2,s1");
    expect(serverOnly.userKeys).toEqual([]);
    expect(serverOnly.apiKeys).toEqual(["s1", "s2"]);
    expect(serverOnly.rotationLength).toBe(2);
  });

  test("dynamic image routing redacts API keys on GeminiRequestError and GeminiRoutingError", async () => {
    executeMock.mockRejectedValueOnce(
      new GeminiRequestError(
        "upstream leaked user-secret-key and server-a",
        "GEMINI_UPSTREAM",
        502,
        false,
      ),
    );
    const reqErrRes = await translateImage(new Request("http://localhost/api/translate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        imageBase64: "valid-base64",
        mimeType: "image/png",
        targetLang: "Thai",
        apiKey: "user-secret-key",
      }),
    }));
    const reqErrBody = (await reqErrRes.json()) as { error: string };
    expect(reqErrRes.status).toBe(502);
    expect(reqErrBody.error).not.toContain("user-secret-key");
    expect(reqErrBody.error).not.toContain("server-a");
    expect(reqErrBody.error).toContain("[REDACTED]");

    executeMock.mockRejectedValueOnce(
      new GeminiRoutingError(
        "routing leaked user-secret-key and server-b",
        "GEMINI_ROUTE_UNAVAILABLE",
      ),
    );
    const routingErrRes = await translateImage(new Request("http://localhost/api/translate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        imageBase64: "valid-base64",
        mimeType: "image/png",
        targetLang: "Thai",
        apiKey: "user-secret-key",
      }),
    }));
    const routingErrBody = (await routingErrRes.json()) as { error: string };
    expect(routingErrBody.error).not.toContain("user-secret-key");
    expect(routingErrBody.error).not.toContain("server-b");
    expect(routingErrBody.error).toContain("[REDACTED]");
  });
});
