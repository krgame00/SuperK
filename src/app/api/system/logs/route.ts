import { NextResponse } from "next/server";
import { isCloudDeployMode, requireLocalRequest } from "@/lib/server/localRequest";
import {
  readRecentServerLogs,
  clearServerLogs,
} from "@/lib/logger/serverLogger";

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
    const entries = readRecentServerLogs(300);

    let ocrHealthy = false;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 1000);
    try {
      const res = await fetch("http://127.0.0.1:8765/health", {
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
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: "Failed to read logs", details: message },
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
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: "Failed to clear logs", details: message },
      { status: 500, headers: { "cache-control": "no-store" } },
    );
  }
}
