import "fake-indexeddb/auto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PRIVACY_CONSENT_POLICY_VERSION,
  getDesktopNotificationsConsentRecord,
  isDesktopNotificationsOptedIn,
  sendDesktopNotification,
  setDesktopNotificationsOptIn,
} from "@/lib/translation/runtimeHelpers";
import { redactLogText, safeSerializeLogValue } from "@/lib/logger/sanitize";
import {
  DELETE as backupDelete,
  POST as backupPost,
} from "@/src/app/api/system/project-backup/route";
import {
  clearProjectSession,
  exportPortableProjectBundle,
  importPortableProjectBundle,
  saveProjectSession,
} from "@/lib/projectStore";
import { setActiveProjectId } from "@/lib/storage/activeProjectScope";
import { getGlossaryStorageKey } from "@/lib/translation/glossary";
import { getPronounMatrixStorageKey } from "@/lib/translation/pronounMatrix";
import { loadStoryContextState, saveStoryContextState } from "@/lib/storyContextStore";

describe("Privacy & Data Protection Audit Remediation (PRIV-F01..PRIV-F06)", () => {
  let tempRoot: string | null = null;

  beforeEach(async () => {
    localStorage.clear();
    await clearProjectSession();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    localStorage.clear();
    await clearProjectSession();
    if (tempRoot) {
      fs.rmSync(tempRoot, { recursive: true, force: true });
      tempRoot = null;
    }
  });

  it("PRIV-F01 & PRIV-F05: sendDesktopNotification enforces opt-in/withdrawal across Web & Desktop IPC and records consent history", () => {
    const delivered: string[] = [];
    const originalNotification = globalThis.Notification;
    class MockNotification {
      static permission = "granted";
      constructor(_title: string, opts?: { body?: string }) {
        delivered.push(`web:${opts?.body ?? ""}`);
      }
    }
    globalThis.Notification = MockNotification as unknown as typeof Notification;
    const desktopNotify = vi.fn(({ body }: { body: string }) => delivered.push(`ipc:${body}`));

    try {
      // 1. Before choice -> suppressed
      expect(isDesktopNotificationsOptedIn()).toBe(false);
      sendDesktopNotification("SuperK", "before-choice");
      expect(delivered).toEqual([]);

      // 2. Opt-in -> delivered & recorded
      setDesktopNotificationsOptIn(true, 1_700_000_000_000);
      expect(getDesktopNotificationsConsentRecord()).toEqual({
        policyVersion: PRIVACY_CONSENT_POLICY_VERSION,
        purpose: "desktop-batch-completion-notification",
        granted: true,
        updatedAt: 1_700_000_000_000,
      });
      sendDesktopNotification("SuperK", "after-opt-in");
      expect(delivered).toEqual(["web:after-opt-in"]);

      // 3. Withdrawal -> immediately suppressed on BOTH Web and Desktop IPC even while OS permission stays granted
      setDesktopNotificationsOptIn(false, 1_700_000_050_000);
      expect(getDesktopNotificationsConsentRecord()).toEqual({
        policyVersion: PRIVACY_CONSENT_POLICY_VERSION,
        purpose: "desktop-batch-completion-notification",
        granted: false,
        updatedAt: 1_700_000_050_000,
        withdrawnAt: 1_700_000_050_000,
      });
      sendDesktopNotification("SuperK", "after-withdrawal");
      (window as unknown as { superkDesktop?: { notify: typeof desktopNotify } }).superkDesktop = {
        notify: desktopNotify,
      };
      sendDesktopNotification("SuperK", "desktop-after-withdrawal");
      expect(delivered).toEqual(["web:after-opt-in"]);
      expect(desktopNotify).not.toHaveBeenCalled();
    } finally {
      delete (window as unknown as { superkDesktop?: unknown }).superkDesktop;
      globalThis.Notification = originalNotification;
    }
  });

  it("PRIV-F02: DELETE /api/system/project-backup removes managed auto-backups while preserving manual .superk exports and failing closed in cloud mode", async () => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "superk-priv-backup-"));
    vi.stubEnv("SUPERK_DEPLOY_MODE", "");
    vi.stubEnv("SUPERK_PROJECT_ROOT", tempRoot);

    const savedDir = path.join(tempRoot, "saved_projects");
    fs.mkdirSync(savedDir, { recursive: true });
    fs.writeFileSync(path.join(savedDir, "manual-user-export.superk"), '{"manual":true}', "utf8");

    const postRes = await backupPost(
      new Request("http://127.0.0.1:3000/api/system/project-backup", {
        method: "POST",
        headers: { host: "127.0.0.1:3000", "content-type": "application/json" },
        body: JSON.stringify({
          format: "superk-project-v1",
          schemaVersion: 1,
          pages: [{ id: "p1", name: "01.png", url: "data:image/png;base64,AA==" }],
        }),
      }),
    );
    expect(postRes.status).toBe(200);

    const delRes = await backupDelete(
      new Request("http://127.0.0.1:3000/api/system/project-backup", {
        method: "DELETE",
        headers: { host: "127.0.0.1:3000" },
      }),
    );
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ ok: true, deleted: 1 });

    // Manual user export remains untouched
    const remaining = fs.readdirSync(savedDir);
    expect(remaining).toEqual(["manual-user-export.superk"]);

    // Cloud mode returns 403
    vi.stubEnv("SUPERK_DEPLOY_MODE", "cloud");
    const cloudDel = await backupDelete(
      new Request("https://app.example.test/api/system/project-backup", {
        method: "DELETE",
        headers: { host: "app.example.test" },
      }),
    );
    expect(cloudDel.status).toBe(403);
  });

  it("PRIV-F03: log sanitizer redacts pairingToken, env secrets, emails, home paths, and URL query secrets without breaking token counts", () => {
    vi.stubEnv("SUPERK_ACCESS_PASSWORD", "SyntheticCloudPass999");
    vi.stubEnv("SUPERK_PAIRING_TOKEN", "synthetic-pair-secret-888");

    expect(redactLogText("Contact owner.demo@example.test now")).toBe(
      "Contact [REDACTED_EMAIL] now",
    );
    expect(redactLogText("ENOENT 'C:\\Users\\DemoUser\\Downloads\\ch1.png'")).toBe(
      "ENOENT 'C:\\Users\\[REDACTED_USER]\\Downloads\\ch1.png'",
    );
    expect(redactLogText("ENOENT '/home/demouser/manga/ch1.png'")).toBe(
      "ENOENT '/home/[REDACTED_USER]/manga/ch1.png'",
    );
    expect(
      redactLogText("GET https://cdn.example.test/p1.png?session=abc123&page=1&token=xyz999"),
    ).toBe("GET https://cdn.example.test/p1.png?session=[REDACTED]&page=1&token=[REDACTED]");
    expect(redactLogText("leak SyntheticCloudPass999 and synthetic-pair-secret-888")).toBe(
      "leak [REDACTED_SECRET] and [REDACTED_SECRET]",
    );

    const serialized = safeSerializeLogValue({
      pairingToken: "uuid-pair-1234",
      cloudAccessToken: "pass-5678",
      promptTokenCount: 420,
      totalTokenCount: 950,
      email: "owner.demo@example.test",
      pageUrl: "https://reader.example.test/ch1?session=secret99",
    }) as Record<string, unknown>;

    expect(serialized.pairingToken).toBe("[REDACTED]");
    expect(serialized.cloudAccessToken).toBe("[REDACTED]");
    // Non-secret LLM telemetry counts must stay visible
    expect(serialized.promptTokenCount).toBe(420);
    expect(serialized.totalTokenCount).toBe(950);
    expect(serialized.email).toBe("[REDACTED_EMAIL]");
    expect(serialized.pageUrl).toBe("https://reader.example.test/ch1?session=[REDACTED]");
  });

  it("PRIV-F05: portable .superk export & import preserves scoped pronounMatrix, glossary, and storyContext", async () => {
    const projectId = "proj_privacy_roundtrip";
    setActiveProjectId(projectId);
    const pageUrl = `data:image/png;base64,${btoa("priv-page-1")}`;

    localStorage.setItem(
      getPronounMatrixStorageKey(projectId),
      JSON.stringify([{ speaker: "อาริสะ", listener: "เร็น", firstPerson: "ฉัน", secondPerson: "นาย" }]),
    );
    localStorage.setItem(
      getGlossaryStorageKey(projectId),
      JSON.stringify([{ source: "Arisa", target: "อาริสะ" }]),
    );
    saveStoryContextState(
      { enabled: true, storySummary: "ตอนที่ 1 อาริสะพบเร็น", windowSize: 2, pages: {} },
      projectId,
    );

    await saveProjectSession({
      pages: [{ id: "pg-1", name: "ch01_p01.png", url: pageUrl }],
      currentPage: 0,
      bubbleCache: new Map([[pageUrl, [{ box: [10, 10, 60, 60], t: "สวัสดีเร็น" }]]]),
      translatedImageCache: new Map(),
    });

    const bundle = await exportPortableProjectBundle();
    expect(bundle).not.toBeNull();
    expect(bundle!.pronounMatrix).toHaveLength(1);
    expect(bundle!.glossary).toHaveLength(1);
    expect((bundle!.storyContext as { storySummary?: string })?.storySummary).toBe(
      "ตอนที่ 1 อาริสะพบเร็น",
    );

    // Wipe browser storage completely then re-import
    await clearProjectSession();
    localStorage.clear();

    await importPortableProjectBundle(JSON.stringify(bundle));
    expect(localStorage.getItem(getPronounMatrixStorageKey(projectId))).toContain("อาริสะ");
    expect(localStorage.getItem(getGlossaryStorageKey(projectId))).toContain("Arisa");
    expect(loadStoryContextState(projectId).storySummary).toBe("ตอนที่ 1 อาริสะพบเร็น");
  });

  it("PRIV-F04 & PRIV-F06: docs/PRIVACY.md and Chrome Extension popup privacy controls exist", () => {
    const repo = process.cwd();
    const privacyDoc = fs.readFileSync(path.join(repo, "docs", "PRIVACY.md"), "utf8");
    expect(privacyDoc).toContain("Zero-Tracking");
    expect(privacyDoc).toContain("DELETE /api/system/project-backup");
    expect(privacyDoc).toContain("PDPA");

    const popupHtml = fs.readFileSync(path.join(repo, "chrome-extension", "popup.html"), "utf8");
    expect(popupHtml).toContain("btnClearCache");
    expect(popupHtml).toContain("privacyNotice");
    expect(popupHtml).toContain("chrome.storage.sync");

    const extBg = fs.readFileSync(path.join(repo, "chrome-extension", "background.js"), "utf8");
    expect(extBg).toContain("EXTENSION_CACHE_TTL_MS");
  });
});
