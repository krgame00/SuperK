import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  InMemoryEphemeralStore,
  _resetServerEphemeralStoreForTest,
  setServerEphemeralStore,
} from "@/lib/server/ephemeralStore";
import {
  getSyncedExtensionSettings,
  updateSyncedExtensionSettings,
} from "@/lib/server/extensionSettingsStore";
import { getOrCreatePairingToken } from "@/lib/server/pairing";
import { createPageTargetIdentity } from "@/lib/extension/strictParity";
import { withReviewIdentity } from "@/lib/translation/qualityReview";
import {
  inspectedBackgroundEvidence,
  TEST_CLEAN_DATA_URL,
} from "../helpers/extensionBackgroundEvidence";
import { resolveEffectiveTranslationContext } from "@/lib/server/geminiDispatch";
import {
  GET as getHandoff,
  POST as postHandoff,
} from "@/src/app/api/extension/workspace/append/handler";
import {
  GET as getPublishBack,
  POST as postPublishBack,
} from "@/src/app/api/extension/publish-back/handler";
import { POST as postTranslationReview } from "@/src/app/api/translation-review/route";

describe("Architecture Remediation (ARCH-01..ARCH-04)", () => {
  afterEach(() => {
    _resetServerEphemeralStoreForTest();
  });

  it("shares extension settings, handoff, and publish-back across a pluggable ServerEphemeralStore", async () => {
    const sharedStore = new InMemoryEphemeralStore();
    setServerEphemeralStore(sharedStore);

    updateSyncedExtensionSettings((current) => ({
      ...current,
      glossary: [{ source: "Hero", target: "ผู้กล้า" }],
      modelPreference: "gemini-2.5-flash",
    }));
    expect(getSyncedExtensionSettings().glossary).toEqual([
      { source: "Hero", target: "ผู้กล้า" },
    ]);
    expect(getSyncedExtensionSettings().modelPreference).toBe("gemini-2.5-flash");

    const pairingToken = getOrCreatePairingToken();
    const handoffReq = new NextRequest("http://127.0.0.1:3000/api/extension/workspace/append", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-superk-pairing-token": pairingToken,
      },
      body: JSON.stringify({
        pageUrl: "https://example.com/ch1/p1.png",
        name: "ch1-p1.png",
      }),
    });
    const postRes = await postHandoff(handoffReq);
    expect(postRes.status).toBe(200);
    const { handoffId } = (await postRes.json()) as { handoffId: string };
    expect(handoffId).toMatch(/^hnd_[a-f0-9]{32}$/);

    // Simulate a second serverless instance wired to the same backing store
    setServerEphemeralStore(sharedStore);
    const getRes = await getHandoff(
      new NextRequest(
        `http://127.0.0.1:3000/api/extension/workspace/append?id=${handoffId}`,
        { headers: { "x-superk-pairing-token": pairingToken } },
      ),
    );
    expect(getRes.status).toBe(200);
    const loaded = (await getRes.json()) as { pageUrl: string; name?: string };
    expect(loaded.pageUrl).toBe("https://example.com/ch1/p1.png");

    // One-shot consumption: second read returns 404
    const secondGetRes = await getHandoff(
      new NextRequest(
        `http://127.0.0.1:3000/api/extension/workspace/append?id=${handoffId}`,
        { headers: { "x-superk-pairing-token": pairingToken } },
      ),
    );
    expect(secondGetRes.status).toBe(404);

    // Publish-back round-trip through the same shared store
    const sourceRevision = "a".repeat(64);
    const pubRes = await postPublishBack(
      new NextRequest("http://127.0.0.1:3000/api/extension/publish-back", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-superk-pairing-token": pairingToken,
        },
        body: JSON.stringify({
          pageUrl: "https://example.com/ch1/p1.png",
          originUrl: "https://example.com/ch1",
          targetIdentity: createPageTargetIdentity("en"),
          sourceRevision,
          ...inspectedBackgroundEvidence(sourceRevision),
          cleanUrl: TEST_CLEAN_DATA_URL,
          bubbles: [
            {
              t: "Translated text",
              original_text: "Original text",
              box: [100, 100, 300, 300],
              translationReview: withReviewIdentity(
                { status: "ok", sourceText: "Original text", reviewedText: "Translated text" },
                "en",
                sourceRevision,
              ),
            },
          ],
        }),
      }),
    );
    expect(pubRes.status).toBe(200);

    const pollRes = await getPublishBack(
      new NextRequest("http://127.0.0.1:3000/api/extension/publish-back?since=0", {
        headers: { "x-superk-pairing-token": pairingToken },
      }),
    );
    expect(pollRes.status).toBe(200);
    const polled = (await pollRes.json()) as { updates: Array<{ pageUrl: string }> };
    expect(polled.updates).toHaveLength(1);
    expect(polled.updates[0]?.pageUrl).toBe("https://example.com/ch1/p1.png");
  });

  it("enforces streamed 1 MiB body limit on /api/translation-review even without Content-Length", async () => {
    const oversizedPayload = JSON.stringify({
      bubbles: [{ id: "b1", text: "x".repeat(1_150_000) }],
    });
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const bytes = encoder.encode(oversizedPayload);
        const chunkSize = 64 * 1024;
        for (let i = 0; i < bytes.length; i += chunkSize) {
          controller.enqueue(bytes.subarray(i, i + chunkSize));
        }
        controller.close();
      },
    });

    const req = new NextRequest("http://127.0.0.1:3000/api/translation-review", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half",
    });

    const res = await postTranslationReview(req);
    expect(res.status).toBe(413);
  });

  it("resolves effective translation context with explicit request values taking precedence over synced settings", () => {
    updateSyncedExtensionSettings((current) => ({
      ...current,
      glossary: [{ source: "Synced", target: "ซิงค์" }],
      modelPreference: "gemini-2.5-pro",
      allowPreviewModels: true,
      geminiApiKey: "synced-key",
    }));

    const merged = resolveEffectiveTranslationContext({
      glossary: [{ source: "Req", target: "คำขอ" }],
      modelPreference: "gemini-2.5-flash",
    });
    expect(merged.effectiveGlossary).toEqual([{ source: "Req", target: "คำขอ" }]);
    expect(merged.effectiveModelPreference).toBe("gemini-2.5-flash");
    expect(merged.effectiveAllowPreview).toBe(true);
    expect(merged.effectiveUserApiKey).toBe("synced-key");
  });
});
