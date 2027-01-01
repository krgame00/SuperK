// Pure in-memory schema version & migration helpers for SessionData and PortableProjectBundle.
// Rule: stamp `schemaVersion` on write only; migrate purely in memory on read without mutating stored data.

import type { PageExportSource } from "../export/pageSource";
import type { TranslatedBubble } from "../translationOverlay";
import type { PageTargetIdentity } from "../translation/pageEligibility";
import type { SessionData, StoredCleaningResult } from "./projectStoreDb";
import { sanitizeProjectId } from "./activeProjectScope";

export const CURRENT_SESSION_SCHEMA_VERSION = 1;
export const CURRENT_BUNDLE_SCHEMA_VERSION = 1;

export interface PortableCleaningResultEntry {
  metadata: StoredCleaningResult;
  cleanDataUrl?: string;
  maskDataUrl?: string;
  reviewMaskDataUrl?: string;
  protectedMaskDataUrl?: string;
}

export interface PortableProjectBundle {
  format: "superk-project-v1";
  projectId?: string;
  schemaVersion?: number;
  backupKind?: "full" | "metadata-only";
  exportedAt: number;
  currentPage: number;
  pages: Array<{
    id?: string;
    url: string;
    name: string;
    originUrl?: string;
    readerImageUrl?: string;
    exportSource?: PageExportSource;
    sourceFingerprint?: string;
    imageHash?: string;
    duplicatePolicy?: "shared" | "independent";
    duplicateOfPageId?: string;
  }>;
  bubbleCache: [string, TranslatedBubble[]][];
  pageTargetCache: [string, PageTargetIdentity][];
  translatedImageCache: [string, string][];
  pronounMatrix?: unknown[];
  glossary?: unknown[];
  storyContext?: unknown;
  cleaningResults?: [string, PortableCleaningResultEntry][];
}

/**
 * Normalizes and migrates a persisted `SessionData` record purely in memory.
 * Legacy records without `schemaVersion` (v0) are upgraded in memory to v1
 * without modifying the original object or writing back to IndexedDB.
 */
export function migrateSessionData(raw: SessionData): SessionData {
  const version =
    typeof raw.schemaVersion === "number" && Number.isInteger(raw.schemaVersion) && raw.schemaVersion >= 1
      ? raw.schemaVersion
      : 0;

  const pages = Array.isArray(raw.pages) ? raw.pages : [];
  const rawCurrent = typeof raw.currentPage === "number" && Number.isFinite(raw.currentPage) ? raw.currentPage : 0;
  const clampedCurrent = pages.length > 0 ? Math.min(Math.max(0, Math.trunc(rawCurrent)), pages.length - 1) : 0;

  const projectId =
    typeof raw.projectId === "string" && raw.projectId.trim()
      ? sanitizeProjectId(raw.projectId)
      : undefined;

  // v0 -> v1: ensure optional array fields are well-formed and stamp v1 in memory
  const migrated: SessionData = {
    ...raw,
    ...(projectId ? { projectId } : {}),
    schemaVersion: Math.max(version, CURRENT_SESSION_SCHEMA_VERSION),
    pages,
    currentPage: clampedCurrent,
    bubbleCache: Array.isArray(raw.bubbleCache) ? raw.bubbleCache : [],
    pageTargetCache: Array.isArray(raw.pageTargetCache) ? raw.pageTargetCache : [],
    translatedAssetIds: Array.isArray(raw.translatedAssetIds) ? raw.translatedAssetIds : [],
    translatedImageCache: Array.isArray(raw.translatedImageCache) ? raw.translatedImageCache : undefined,
    updatedAt: typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
  };

  return migrated;
}

/**
 * Validates and migrates a parsed `.superk` portable project bundle purely in memory.
 * Legacy `superk-project-v1` bundles exported before `schemaVersion` existed remain
 * permanently supported.
 */
export function migratePortableBundle(raw: unknown): PortableProjectBundle {
  const parsed = (raw && typeof raw === "object" ? raw : null) as Partial<PortableProjectBundle> | null;
  if (
    !parsed ||
    parsed.format !== "superk-project-v1" ||
    !Array.isArray(parsed.pages) ||
    parsed.pages.length === 0
  ) {
    throw new Error("รูปแบบไฟล์โปรเจกต์ (.superk) ไม่ถูกต้อง");
  }

  if (parsed.schemaVersion !== undefined) {
    if (
      typeof parsed.schemaVersion !== "number" ||
      !Number.isInteger(parsed.schemaVersion) ||
      parsed.schemaVersion < 1
    ) {
      throw new Error("รูปแบบไฟล์โปรเจกต์ (.superk) ไม่ถูกต้อง");
    }
    if (parsed.schemaVersion > CURRENT_BUNDLE_SCHEMA_VERSION) {
      throw new Error(
        `เวอร์ชันไฟล์โปรเจกต์ (.superk) ไม่รองรับ (v${parsed.schemaVersion}) กรุณาอัปเดต SuperK`,
      );
    }
  }

  const rawCurrent =
    typeof parsed.currentPage === "number" && Number.isFinite(parsed.currentPage)
      ? parsed.currentPage
      : 0;
  const clampedCurrent = Math.min(Math.max(0, Math.trunc(rawCurrent)), parsed.pages.length - 1);

  const projectId =
    typeof parsed.projectId === "string" && parsed.projectId.trim()
      ? sanitizeProjectId(parsed.projectId)
      : undefined;

  return {
    format: "superk-project-v1",
    ...(projectId ? { projectId } : {}),
    schemaVersion: CURRENT_BUNDLE_SCHEMA_VERSION,
    ...(parsed.backupKind === "full" || parsed.backupKind === "metadata-only"
      ? { backupKind: parsed.backupKind }
      : {}),
    exportedAt:
      typeof parsed.exportedAt === "number" && Number.isFinite(parsed.exportedAt)
        ? parsed.exportedAt
        : 0,
    currentPage: clampedCurrent,
    pages: parsed.pages,
    bubbleCache: Array.isArray(parsed.bubbleCache) ? parsed.bubbleCache : [],
    pageTargetCache: Array.isArray(parsed.pageTargetCache) ? parsed.pageTargetCache : [],
    translatedImageCache: Array.isArray(parsed.translatedImageCache)
      ? parsed.translatedImageCache
      : [],
    pronounMatrix: Array.isArray(parsed.pronounMatrix) ? parsed.pronounMatrix : undefined,
    glossary: Array.isArray(parsed.glossary) ? parsed.glossary : undefined,
    storyContext:
      parsed.storyContext && typeof parsed.storyContext === "object" && !Array.isArray(parsed.storyContext)
        ? parsed.storyContext
        : undefined,
    cleaningResults: Array.isArray(parsed.cleaningResults) ? parsed.cleaningResults : undefined,
  };
}
