import { NextResponse } from "next/server";
import { isCloudDeployMode, requireLocalRequest } from "@/lib/server/localRequest";
import { resolveDefaultCleanerUrl } from "@/lib/server/cleanerConfig";
import {
  readRecentServerLogs,
  clearServerLogs,
} from "@/lib/logger/serverLogger";

const DEFAULT_LOGS_LIMIT = 300;
const MAX_LOGS_LIMIT = 1000;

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

    return NextResponse.json(
      {
        entries,
        serverTime: new Date().toISOString(),
        ocrHealthy,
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
