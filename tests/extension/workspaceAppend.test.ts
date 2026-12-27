import "fake-indexeddb/auto";
import { describe, it, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  clearProjectSession,
  saveProjectSession,
  loadProjectSession,
  appendPageToProjectSession,
} from "@/lib/projectStore";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import { SOURCE_OUTLINE_VERSION } from "@/lib/colorMatching/sourceOutlineEvidence";
import { TEXT_RENDER_POLICY_VERSION } from "@/lib/colorMatching/resolveTextStyle";
import { openDB, requestResult, STORE_NAME, type SessionData } from "@/lib/storage/projectStoreDb";
import {
  POST as appendEndpoint,
  GET as handoffEndpoint,
  _resetHandoffsForTest,
  _setHandoffTtlForTest,
} from "@/src/app/api/extension/workspace/append/handler";
import { _resetPairingTokenForTest } from "@/lib/server/pairing";

const readStoredSession = async (): Promise<SessionData | undefined> => {
  const db = await openDB();
  try {
    return await requestResult<SessionData | undefined>(
      db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get("latest_session"),
    );
  } finally {
    db.close();
  }
};

// A page using automatic source fill is the kind the loader re-renders when the
// stored session does not claim the current render policy.
const AUTO_FILL_PROFILE: NonNullable<TranslatedBubble["styleProfile"]> = {
  source: "auto",
  fill: "#159f9d",
  outline: "#ffffff",
  evidenceState: "admitted",
  fillConfidence: 0.95,
  sourceOutlineVersion: SOURCE_OUTLINE_VERSION,
};

describe("Workspace Handoff & Session Append Protocol (Ticket 04)", () => {
  beforeEach(async () => {
    await clearProjectSession();
    _resetHandoffsForTest();
    _resetPairingTokenForTest("test-token");
  });

  describe("projectStore.appendPageToProjectSession", () => {
    it("appends to an existing 40-page session without destroying existing pages", async () => {
      // Setup existing 40 pages
      const existingPages = Array.from({ length: 40 }, (_, i) => ({
        url: `data:image/png;base64,page${i}`,
        name: `Page ${i + 1}`,
      }));
      const bubbleCache = new Map<string, any[]>();
      bubbleCache.set(existingPages[0].url, [{ t: "คำพูดหน้า 1", box: [10, 10, 50, 50] }]);

      await saveProjectSession({
        pages: existingPages,
        currentPage: 0,
        bubbleCache,
        translatedImageCache: new Map(),
      });

      // Now append a new page from extension
      const appendResult = await appendPageToProjectSession({
        pageUrl: "data:image/png;base64,YQ==",
        cleanUrl: "data:image/png;base64,Y2xlYW5lZDQx",
        bubbles: [{ t: "คำพูดหน้าใหม่จาก Extension", box: [20, 20, 100, 100] }],
        originUrl: "https://manga.test/read/ch1",
        readerImageUrl: "https://manga.test/ch1/page41.jpg",
      });

      expect(appendResult.totalPages).toBe(41);
      expect(appendResult.pageIndex).toBe(40);

      // Load session and verify all 41 pages exist
      const session = await loadProjectSession();
      expect(session).not.toBeNull();
      expect(session?.pages.length).toBe(41);
      expect(session?.pages[0].url).toBe(existingPages[0].url);
      expect(session?.pages[40].url).toBe("data:image/png;base64,YQ==");
      expect(session?.pages[40].readerImageUrl).toBe("https://manga.test/ch1/page41.jpg");
      expect(session?.currentPage).toBe(40);

      // Check bubble cache preserved for both old and new
      expect(session?.bubbleCache.get(existingPages[0].url)?.[0].t).toBe("คำพูดหน้า 1");
      expect(session?.bubbleCache.get("data:image/png;base64,YQ==")?.[0].t).toBe("คำพูดหน้าใหม่จาก Extension");
    });

    it("appends to an existing session without invalidating its rendered pages", async () => {
      const source = "data:image/png;base64,c291cmNl";
      const rendered = "data:image/png;base64,cmVuZGVyZWQ=";
      const bubbleCache = new Map<string, TranslatedBubble[]>([[source, [{
        translated_text: "text",
        styleProfile: AUTO_FILL_PROFILE,
      }]]]);

      await saveProjectSession({
        pages: [{ id: "auto", url: source, name: "auto.png" }],
        currentPage: 0,
        bubbleCache,
        translatedImageCache: new Map([[source, rendered]]),
      });
      await appendPageToProjectSession({
        pageUrl: "https://manga.test/appended.png",
        bubbles: [{ t: "text", box: [20, 20, 100, 100] }],
      });

      const session = await loadProjectSession();
      expect(session?.pages.length).toBe(2);
      expect(session?.translatedImageCache.get(source)).toBe(rendered);
      expect((await readStoredSession())?.renderPolicyVersion).toBe(TEXT_RENDER_POLICY_VERSION);
    });

    it("creates a new session when no session previously exists", async () => {
      const appendResult = await appendPageToProjectSession({
        pageUrl: "https://manga.test/single.png",
        bubbles: [{ t: "หน้าแรก", box: [0, 0, 50, 50] }],
      });

      expect(appendResult.totalPages).toBe(1);
      expect(appendResult.pageIndex).toBe(0);

      const session = await loadProjectSession();
      expect(session?.pages.length).toBe(1);
      expect(session?.pages[0].url).toBe("https://manga.test/single.png");
      expect((await readStoredSession())?.renderPolicyVersion).toBe(TEXT_RENDER_POLICY_VERSION);
    });

    it("keeps the image handed off by the extension through the next load", async () => {
      const pageUrl = "https://manga.test/fresh.png";
      const cleanImage = "data:image/png;base64,Y2xlYW4=";

      await appendPageToProjectSession({
        pageUrl,
        cleanUrl: cleanImage,
        bubbles: [{ t: "text", box: [20, 20, 100, 100], styleProfile: AUTO_FILL_PROFILE }],
      });

      const session = await loadProjectSession();
      // Only presence is asserted. A Blob cloned by fake-indexeddb is not the
      // window's Blob here, so the load path's bytes differ from the input.
      expect(session?.translatedImageCache.get(pageUrl)).toMatch(/^data:image\/png;base64,/);
    });
  });

  describe("API /api/extension/workspace/append & /handoff", () => {
    it("accepts handoff payload and allows fetching via handoff endpoint", async () => {
      const appendReq = new NextRequest("http://127.0.0.1:3000/api/extension/workspace/append", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          host: "127.0.0.1:3000",
          origin: "chrome-extension://abcdefg",
          authorization: "Bearer test-token",
        },
        body: JSON.stringify({
          pageUrl: "https://manga.test/p1.png",
          cleanUrl: "data:image/png;base64,clean123",
          bubbles: [{ t: "แปลแล้ว", box: [0, 0, 100, 100] }],
          originUrl: "https://manga.test/chapter/1",
        }),
      });

      const appendRes = await appendEndpoint(appendReq);
      expect(appendRes.status).toBe(200);
      const appendData = await appendRes.json();
      expect(appendData).toHaveProperty("handoffId");
      expect(appendData).toHaveProperty("editUrl");

      // Now query handoff endpoint
      const handoffReq = new NextRequest(`http://127.0.0.1:3000/api/extension/workspace/append?id=${appendData.handoffId}`, {
        method: "GET",
        headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", authorization: "Bearer test-token" },
      });

      const handoffRes = await handoffEndpoint(handoffReq);
      expect(handoffRes.status).toBe(200);
      expect(handoffRes.headers.get("cache-control")).toBe("no-store");
      const handoffData = await handoffRes.json();
      expect(handoffData.pageUrl).toBe("https://manga.test/p1.png");
      expect(handoffData.bubbles[0].t).toBe("แปลแล้ว");
      expect(handoffData.originUrl).toBe("https://manga.test/chapter/1");
      expect(appendData.handoffId).toMatch(/^hnd_[a-f0-9]{32}$/);

      // One-shot consumption (FND-05): second retrieval must return 404.
      const replayRes = await handoffEndpoint(
        new NextRequest(`http://127.0.0.1:3000/api/extension/workspace/append?id=${appendData.handoffId}`, {
          method: "GET",
          headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", authorization: "Bearer test-token" },
        }),
      );
      expect(replayRes.status).toBe(404);
    });
  });

  describe("pairing token gate", () => {
    it("rejects handoff publish and retrieval without a pairing token with 401", async () => {
      const post = await appendEndpoint(
        new NextRequest("http://127.0.0.1:3000/api/extension/workspace/append", {
          method: "POST",
          headers: { "Content-Type": "application/json", origin: "chrome-extension://abcdefg" },
          body: JSON.stringify({ pageUrl: "https://m.test/p.png" }),
        }),
      );
      expect(post.status).toBe(401);

      const get = await handoffEndpoint(
        new NextRequest("http://127.0.0.1:3000/api/extension/workspace/append?id=hnd_x", {
          headers: { origin: "chrome-extension://abcdefg" },
        }),
      );
      expect(get.status).toBe(401);
    });

    it("expires handoffs past the configured TTL", async () => {
      _setHandoffTtlForTest(0);
      const post = await appendEndpoint(
        new NextRequest("http://127.0.0.1:3000/api/extension/workspace/append", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            origin: "chrome-extension://abcdefg",
            authorization: "Bearer test-token",
          },
          body: JSON.stringify({ pageUrl: "https://m.test/p.png" }),
        }),
      );
      expect(post.status).toBe(200);
      const { handoffId } = await post.json();

      const get = await handoffEndpoint(
        new NextRequest(`http://127.0.0.1:3000/api/extension/workspace/append?id=${handoffId}`, {
          headers: { origin: "chrome-extension://abcdefg", authorization: "Bearer test-token" },
        }),
      );
      expect(get.status).toBe(404);
    });
  });
});
