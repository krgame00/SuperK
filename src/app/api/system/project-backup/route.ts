import path from "node:path";
import { NextResponse } from "next/server";
import { isCloudDeployMode, requireLocalRequest } from "@/lib/server/localRequest";
import {
  MAX_AUTO_BACKUP_SNAPSHOTS,
  deleteAutoBackups,
  listAutoBackups,
  readAutoBackup,
  writeAtomicRollingBackup,
} from "@/lib/server/projectBackupStore";
import { CURRENT_BUNDLE_SCHEMA_VERSION } from "@/lib/storage/projectStoreMigrations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const MAX_PROJECT_BACKUP_BODY_BYTES = 16 * 1024 * 1024;

function resolveBackupDir(): string {
  return path.join(process.env.SUPERK_PROJECT_ROOT || process.cwd(), "saved_projects");
}

function rejectIfCloudMode(): NextResponse | null {
  if (!isCloudDeployMode()) return null;
  return NextResponse.json(
    { detail: "Disk project backup is disabled in cloud deploy mode." },
    { status: 403, headers: { "cache-control": "no-store" } },
  );
}

export async function GET(request: Request) {
  const cloudDenied = rejectIfCloudMode();
  if (cloudDenied) return cloudDenied;
  const denied = requireLocalRequest(request, { allowExtensionOrigins: false });
  if (denied) return denied;

  const backupDir = resolveBackupDir();
  const url = new URL(request.url);
  const fileParam = url.searchParams.get("file");
  const wantLatest = url.searchParams.get("latest") === "1";

  try {
    if (fileParam || wantLatest) {
      const found = await readAutoBackup(backupDir, fileParam);
      if (!found) {
        return NextResponse.json(
          { error: "No auto-backup snapshot found" },
          { status: 404, headers: { "cache-control": "no-store" } },
        );
      }
      return new Response(found.rawJson, {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "x-superk-backup-file": found.filename,
          "cache-control": "no-store",
        },
      });
    }

    const snapshots = await listAutoBackups(backupDir);
    return NextResponse.json(
      {
        snapshots,
        maxSnapshots: MAX_AUTO_BACKUP_SNAPSHOTS,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const isInvalidName = message === "Invalid backup filename";
    return NextResponse.json(
      { error: isInvalidName ? "Invalid backup filename" : "Failed to read project backup" },
      { status: isInvalidName ? 400 : 500, headers: { "cache-control": "no-store" } },
    );
  }
}

export async function POST(request: Request) {
  const cloudDenied = rejectIfCloudMode();
  if (cloudDenied) return cloudDenied;
  const denied = requireLocalRequest(request, { allowExtensionOrigins: false });
  if (denied) return denied;

  try {
    const declaredLength = Number(request.headers.get("content-length") ?? "0");
    if (
      Number.isFinite(declaredLength) &&
      declaredLength > MAX_PROJECT_BACKUP_BODY_BYTES
    ) {
      return NextResponse.json(
        { error: "Project backup payload is too large" },
        { status: 413, headers: { "cache-control": "no-store" } },
      );
    }

    const rawJson = await request.text();
    if (Buffer.byteLength(rawJson, "utf8") > MAX_PROJECT_BACKUP_BODY_BYTES) {
      return NextResponse.json(
        { error: "Project backup payload is too large" },
        { status: 413, headers: { "cache-control": "no-store" } },
      );
    }
    let parsed: { format?: unknown; schemaVersion?: unknown; pages?: unknown };
    try {
      parsed = JSON.parse(rawJson) as {
        format?: unknown;
        schemaVersion?: unknown;
        pages?: unknown;
      };
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON payload" },
        { status: 400, headers: { "cache-control": "no-store" } },
      );
    }

    if (
      !parsed ||
      parsed.format !== "superk-project-v1" ||
      !Array.isArray(parsed.pages) ||
      parsed.pages.length === 0
    ) {
      return NextResponse.json(
        { error: "Invalid .superk project bundle" },
        { status: 400, headers: { "cache-control": "no-store" } },
      );
    }

    if (parsed.schemaVersion !== undefined) {
      if (
        typeof parsed.schemaVersion !== "number" ||
        !Number.isInteger(parsed.schemaVersion) ||
        parsed.schemaVersion < 1 ||
        parsed.schemaVersion > CURRENT_BUNDLE_SCHEMA_VERSION
      ) {
        return NextResponse.json(
          {
            error: `Unsupported .superk schemaVersion (${String(parsed.schemaVersion)})`,
            code: "UNSUPPORTED_SCHEMA_VERSION",
          },
          { status: 400, headers: { "cache-control": "no-store" } },
        );
      }
    }

    const saved = await writeAtomicRollingBackup(
      resolveBackupDir(),
      rawJson,
      MAX_AUTO_BACKUP_SNAPSHOTS,
    );
    return NextResponse.json(
      { ok: true, ...saved },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { error: "Failed to write project backup" },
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
    const result = await deleteAutoBackups(resolveBackupDir());
    return NextResponse.json(
      { ok: true, ...result },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { error: "Failed to delete project backups" },
      { status: 500, headers: { "cache-control": "no-store" } },
    );
  }
}
