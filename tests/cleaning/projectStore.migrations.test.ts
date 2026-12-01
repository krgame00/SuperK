import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import {
  clearProjectSession,
  exportPortableProjectBundle,
  importPortableProjectBundle,
  loadProjectSession,
  saveProjectSession,
} from "@/lib/projectStore";
import {
  DB_NAME,
  DB_VERSION,
  STORE_NAME,
  openDB,
  requestResult,
  transactionDone,
  type SessionData,
} from "@/lib/storage/projectStoreDb";
import {
  CURRENT_BUNDLE_SCHEMA_VERSION,
  CURRENT_SESSION_SCHEMA_VERSION,
  migratePortableBundle,
  migrateSessionData,
} from "@/lib/storage/projectStoreMigrations";

const SAMPLE_PNG_DATA_URL = "data:image/png;base64,iVBORw0KGgo=";

const mockStorage = (() => {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      values.set(key, String(value));
    },
  } satisfies Storage;
})();

beforeEach(async () => {
  mockStorage.clear();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: mockStorage,
  });
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: mockStorage,
  });
  await clearProjectSession();
});

async function readRawLatestSession(): Promise<SessionData | undefined> {
  const db = await openDB();
  try {
    const tx = db.transaction(STORE_NAME, "readonly");
    return await requestResult<SessionData | undefined>(
      tx.objectStore(STORE_NAME).get("latest_session"),
    );
  } finally {
    db.close();
  }
}

async function putRawLatestSession(record: SessionData): Promise<void> {
  const db = await openDB();
  try {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const done = transactionDone(tx);
    tx.objectStore(STORE_NAME).put(record);
    await done;
  } finally {
    db.close();
  }
}

describe("projectStore schemaVersion & migration guard", () => {
  it("migrates legacy SessionData without schemaVersion purely in memory without mutating input", () => {
    const legacy: SessionData = {
      id: "latest_session",
      pages: [{ id: "p1", url: SAMPLE_PNG_DATA_URL, name: "001.png" }],
      currentPage: 5,
      bubbleCache: [],
      updatedAt: 1000,
    };
    const migrated = migrateSessionData(legacy);
    expect(migrated.schemaVersion).toBe(CURRENT_SESSION_SCHEMA_VERSION);
    expect(migrated.currentPage).toBe(0);
    expect(legacy.schemaVersion).toBeUndefined();
    expect(legacy.currentPage).toBe(5);
  });

  it("reads legacy IndexedDB SessionData without overwriting it, and stamps schemaVersion on next write", async () => {
    expect(DB_NAME).toBe("SuperKMangaTranslatorDB");
    expect(DB_VERSION).toBe(3);

    const legacyRecord: SessionData = {
      id: "latest_session",
      pages: [{ id: "legacy-p1", url: SAMPLE_PNG_DATA_URL, name: "legacy.png" }],
      currentPage: 0,
      bubbleCache: [],
      updatedAt: 1700000000000,
    };
    await putRawLatestSession(legacyRecord);

    const loaded = await loadProjectSession();
    expect(loaded).not.toBeNull();
    expect(loaded?.pages[0].name).toBe("legacy.png");

    // Verify read-only migration: stored IndexedDB record was NOT mutated on read
    const rawAfterRead = await readRawLatestSession();
    expect(rawAfterRead?.schemaVersion).toBeUndefined();

    // Next write stamps CURRENT_SESSION_SCHEMA_VERSION
    await saveProjectSession({
      pages: [{ id: "legacy-p1", url: SAMPLE_PNG_DATA_URL, name: "legacy.png" }],
      currentPage: 0,
      bubbleCache: new Map(),
      translatedImageCache: new Map(),
    });
    const rawAfterWrite = await readRawLatestSession();
    expect(rawAfterWrite?.schemaVersion).toBe(CURRENT_SESSION_SCHEMA_VERSION);
  });

  it("imports legacy .superk v1 bundles without schemaVersion and stamps schemaVersion on export", async () => {
    const legacyV1Bundle = {
      format: "superk-project-v1",
      exportedAt: 1700000000000,
      currentPage: 0,
      pages: [{ id: "v1-p1", url: SAMPLE_PNG_DATA_URL, name: "v1_page.png" }],
      bubbleCache: [[SAMPLE_PNG_DATA_URL, [{ id: "b1", box: [0, 0, 100, 100], t: "เดิม" }]]],
      pageTargetCache: [],
      translatedImageCache: [],
    };

    const imported = await importPortableProjectBundle(JSON.stringify(legacyV1Bundle));
    expect(imported).not.toBeNull();
    expect(imported?.pages[0].name).toBe("v1_page.png");

    const exported = await exportPortableProjectBundle();
    expect(exported).not.toBeNull();
    expect(exported?.format).toBe("superk-project-v1");
    expect(exported?.schemaVersion).toBe(CURRENT_BUNDLE_SCHEMA_VERSION);
  });

  it("rejects malformed and unsupported future .superk bundle versions cleanly", () => {
    expect(() =>
      migratePortableBundle({ format: "wrong-v0", pages: [{ url: SAMPLE_PNG_DATA_URL, name: "a.png" }] }),
    ).toThrow("รูปแบบไฟล์โปรเจกต์ (.superk) ไม่ถูกต้อง");

    expect(() =>
      migratePortableBundle({
        format: "superk-project-v1",
        schemaVersion: 99,
        pages: [{ url: SAMPLE_PNG_DATA_URL, name: "a.png" }],
      }),
    ).toThrow("เวอร์ชันไฟล์โปรเจกต์ (.superk) ไม่รองรับ (v99)");
  });
});
