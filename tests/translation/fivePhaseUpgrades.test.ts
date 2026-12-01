import { describe, expect, it, vi } from "vitest";
import {
  OPENAI_COMPATIBLE_PRESETS,
  isVisionModelName,
  parseModelPreference,
} from "@/lib/translation/modelPreference";
import { probeLocalEngine } from "@/lib/server/localEngine";
import { computeStopwatchSnapshot } from "@/lib/translation/stopwatch";
import { canvasToBase64Async, canvasToDataUrlAsync } from "@/lib/translation/canvasEncode";

describe("5-Phase Upgrade v2: Provider, Stopwatch, and Safe Canvas Encoding", () => {
  it("parses custom OpenAI-compatible baseUrl and optional apiKey in ModelPreference", () => {
    const parsed = parseModelPreference({
      engine: "local",
      baseUrl: "https://openrouter.ai/api/v1/chat/completions",
      model: "google/gemma-4-31b-it:free",
      apiKey: "sk-or-test-123",
    });
    expect(parsed).toEqual({
      engine: "local",
      baseUrl: "https://openrouter.ai/api/v1",
      model: "google/gemma-4-31b-it:free",
      apiKey: "sk-or-test-123",
    });
    expect(OPENAI_COMPATIBLE_PRESETS.some((p) => p.id === "openrouter")).toBe(true);
    expect(OPENAI_COMPATIBLE_PRESETS.some((p) => p.id === "oneai" && p.baseUrl === "https://api.oneaiapikey.com/v1")).toBe(true);
    expect(isVisionModelName("google/gemma-4-31b-it:free")).toBe(true);
    expect(isVisionModelName("grok-4.7")).toBe(true);
    expect(isVisionModelName("glm-4.6v-flash:free")).toBe(true);
    expect(isVisionModelName("step-5:free")).toBe(true);
  });

  it("sends Authorization Bearer header when probing OpenAI-compatible /models with apiKey", async () => {
    const mockFetch = vi.fn(async () =>
      new Response(JSON.stringify({ data: [{ id: "google/gemma-4-31b-it:free" }] }), { status: 200 }),
    ) as unknown as typeof fetch;

    const res = await probeLocalEngine({
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: "sk-or-secret",
      fetchImpl: mockFetch,
    });
    expect(res.ok).toBe(true);
    expect(mockFetch).toHaveBeenCalledWith(
      "https://openrouter.ai/api/v1/models",
      expect.objectContaining({
        headers: { Authorization: "Bearer sk-or-secret" },
      }),
    );
  });

  it("computes deterministic stopwatch snapshots with optional lastPageDurationMs", () => {
    const snap = computeStopwatchSnapshot(
      {
        batchStartedAt: 1000,
        pageStartedAt: 2000,
        pagePausedAt: null,
        pageExcludedMs: 500,
      },
      5000,
    );
    expect(snap).toEqual({
      elapsedMs: 4000,
      pageElapsedMs: 2500,
      lastPageDurationMs: undefined,
    });
  });

  it("falls back to toDataURL immediately in jsdom and never hangs on silent toBlob", async () => {
    const fakeCanvas = {
      toBlob: vi.fn(() => {
        // Deliberately never calls callback (simulates jsdom without native canvas)
      }),
      toDataURL: vi.fn(() => "data:image/jpeg;base64,FALLBACK_OK"),
    } as unknown as HTMLCanvasElement;

    const dataUrl = await canvasToDataUrlAsync(fakeCanvas, "image/jpeg", 0.9, 20);
    expect(dataUrl).toBe("data:image/jpeg;base64,FALLBACK_OK");

    const base64 = await canvasToBase64Async(fakeCanvas, "image/jpeg", 0.9, 20);
    expect(base64).toBe("FALLBACK_OK");
  });
});
