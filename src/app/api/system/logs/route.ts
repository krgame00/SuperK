import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { isCloudDeployMode, requireLocalRequest } from "@/lib/server/localRequest";
import { resolveDefaultCleanerUrl } from "@/lib/server/cleanerConfig";
import {
  readRecentServerLogs,
  clearServerLogs,
} from "@/lib/logger/serverLogger";
import { redactLogText } from "@/lib/logger/sanitize";
import { getSessionTokenUsageSnapshot } from "@/lib/translation/sessionTokenUsage";

const DEFAULT_LOGS_LIMIT = 300;
const MAX_LOGS_LIMIT = 1000;
const MAX_OCR_ERROR_LINES = 40;
const MAX_OCR_LOG_READ_BYTES = 64 * 1024;

async function readRecentOcrErrorTail(rootDir: string): Promise<string[]> {
  const runtimeDir = path.join(rootDir, ".superk-runtime");
  try {
    const names = (await readdir(runtimeDir)).filter((name) =>
      /^ocr-error-.*\.log$/i.test(name),
    );
    if (names.length === 0) return [];
    const withMtime = await Promise.all(
      names.map(async (name) => {
        const full = path.join(runtimeDir, name);
        try {
          const info = await stat(full);
          return { full, mtimeMs: info.mtimeMs, size: info.size };
        } catch {
          return null;
        }
      }),
    );
    const newest = withMtime
      .filter((item): item is { full: string; mtimeMs: number; size: number } => item !== null)
      .sort((a, b) => b.mtimeMs - a.mtimeMs)[0];
    if (!newest || newest.size === 0) return [];
    const raw = await readFile(newest.full, "utf8");
    const sliced = raw.length > MAX_OCR_LOG_READ_BYTES ? raw.slice(-MAX_OCR_LOG_READ_BYTES) : raw;
    return sliced
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(-MAX_OCR_ERROR_LINES)
      .map((line) => redactLogText(line));
  } catch {
    return [];
  }
}

function parseLogsLimit(request: Request): number {
  try {
    const raw = new URL(request.url).searchParams.get("limit");
    if (!raw) return DEFAULT_LOGS_LIMIT;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_LOGS_LIMIT;
    return Math.min(MAX_LOGS_LIMIT, parsed);
  } catch {
    return DEFAULT_LOGS_LIMIT;
  }
}

function rejectIfCloudMode(): NextResponse | null {
  if (!isCloudDeployMode()) return null;
  return NextResponse.json(
    { detail: "System logs endpoint is disabled in cloud deploy mode." },
    { status: 403, headers: { "cache-control": "no-store" } },
  );
}

export async function GET(request: Request) {
  const cloudDenied = rejectIfCloudMode();
  if (cloudDenied) return cloudDenied;
  const denied = requireLocalRequest(request, { allowExtensionOrigins: false });
  if (denied) return denied;

  try {
    const entries = readRecentServerLogs(parseLogsLimit(request));

    let ocrHealthy = false;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 1000);
    try {
      const res = await fetch(`${resolveDefaultCleanerUrl()}/health`, {
        signal: controller.signal,
      });
      if (res.ok) {
        const body = await res.json().catch(() => null);
        ocrHealthy = body?.status === "ok";
      }
    } catch {
      ocrHealthy = false;
    } finally {
      clearTimeout(timeoutId);
    }

    const rootDir = process.env.SUPERK_PROJECT_ROOT || process.cwd();
    const ocrRecentErrors = await readRecentOcrErrorTail(rootDir);

    return NextResponse.json(
      {
        entries,
        serverTime: new Date().toISOString(),
        ocrHealthy,
        ocrRecentErrors,
        sessionTokenUsage: getSessionTokenUsageSnapshot(),
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { error: "Failed to read logs" },
      { status: 500, headers: { "cache-control": "no-store" } },
    );
  }
}

export async function DELETE(request: Request) {
  const cloudDenied = rejectIfCloudMode();
  if (cloudDenied) return cloudDenied;
  const denied = requireLocalRequest(request, { allowExtensionOrigins: false });
  if (denied) return denied;

  try {
    clearServerLogs();
    return NextResponse.json(
      { success: true },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { error: "Failed to clear logs" },
      { status: 500, headers: { "cache-control": "no-store" } },
    );
  }
}
