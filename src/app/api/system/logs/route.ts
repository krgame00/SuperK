import { NextResponse } from "next/server";
import { isCloudDeployMode, requireLocalRequest } from "@/lib/server/localRequest";
import {
  writeServerLog,
  readRecentServerLogs,
  clearServerLogs,
} from "@/lib/logger/serverLogger";
import type { LogEntry } from "@/lib/logger/types";

const MAX_POST_BYTES = 256 * 1024; // 256 KB
const MAX_POST_ENTRIES = 100;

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

export async function POST(req: Request) {
  const cloudDenied = rejectIfCloudMode();
  if (cloudDenied) return cloudDenied;
  const denied = requireLocalRequest(req, { allowExtensionOrigins: false });
  if (denied) return denied;

  try {
    const rawText = await req.text();
    if (!rawText) {
      return NextResponse.json(
        { error: "Empty body" },
        { status: 400, headers: { "cache-control": "no-store" } },
      );
    }
    if (Buffer.byteLength(rawText, "utf8") > MAX_POST_BYTES) {
      return NextResponse.json(
        { error: "Log payload too large" },
        { status: 413, headers: { "cache-control": "no-store" } },
      );
    }

    let body: { entries?: unknown; entry?: unknown; level?: unknown; message?: unknown } | null;
    try {
      body = JSON.parse(rawText) as {
        entries?: unknown;
        entry?: unknown;
        level?: unknown;
        message?: unknown;
      };
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON body" },
        { status: 400, headers: { "cache-control": "no-store" } },
      );
    }

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Empty body" },
        { status: 400, headers: { "cache-control": "no-store" } },
      );
    }

    const items: Array<Partial<LogEntry>> = Array.isArray(body.entries)
      ? (body.entries as Array<Partial<LogEntry>>)
      : body.entry
      ? [body.entry as Partial<LogEntry>]
      : body.level && body.message
      ? [body as Partial<LogEntry>]
      : [];

    if (items.length === 0) {
      return NextResponse.json(
        { error: "No entries provided" },
        { status: 400, headers: { "cache-control": "no-store" } },
      );
    }
    if (items.length > MAX_POST_ENTRIES) {
      return NextResponse.json(
        { error: `Too many log entries (max ${MAX_POST_ENTRIES})` },
        { status: 413, headers: { "cache-control": "no-store" } },
      );
    }

    let writtenCount = 0;
    for (const item of items) {
      if (item && item.level && item.category && item.message) {
        writeServerLog({
          level: item.level,
          category: item.category,
          message: item.message,
          details: item.details,
          source: item.source ?? "client",
          stack: item.stack,
        });
        writtenCount += 1;
      }
    }

    return NextResponse.json(
      { success: true, count: writtenCount },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: "Failed to append logs", details: message },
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
