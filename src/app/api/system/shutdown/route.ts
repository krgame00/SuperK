import { NextRequest, NextResponse } from "next/server";
import { execFile } from "child_process";
import path from "path";
import fs from "fs";
import { isCloudDeployMode, requireLocalRequest } from "@/lib/server/localRequest";

function rejectIfNotLoopback(req: NextRequest): NextResponse | null {
  if (isCloudDeployMode()) {
    return NextResponse.json(
      { error: "Forbidden: Shutdown is disabled in cloud deploy mode." },
      { status: 403, headers: { "cache-control": "no-store" } },
    );
  }
  const denied = requireLocalRequest(req, { allowExtensionOrigins: false });
  if (!denied) return null;
  return NextResponse.json(
    { error: "Forbidden: Local access only" },
    { status: 403, headers: { "cache-control": "no-store" } },
  );
}

export async function GET(req: NextRequest) {
  const denied = rejectIfNotLoopback(req);
  if (denied) return denied;

  return NextResponse.json({
    status: "ok",
    pid: process.pid,
    platform: process.platform,
    timestamp: Date.now(),
  });
}

export async function POST(req: NextRequest) {
  const denied = rejectIfNotLoopback(req);
  if (denied) return denied;

  // If not in testing environment, initiate graceful teardown after sending response
  if (process.env.NODE_ENV !== "test") {
    setTimeout(() => {
      try {
        const rootDir = process.env.SUPERK_PROJECT_ROOT || process.cwd();
        const stopBat = path.join(rootDir, "stop.bat");

        if (fs.existsSync(stopBat)) {
          execFile("cmd.exe", ["/c", stopBat], () => {
            process.exit(0);
          });
        } else {
          process.exit(0);
        }
      } catch {
        process.exit(0);
      }
    }, 500);
  }

  return NextResponse.json({
    success: true,
    message: "กำลังปิดระบบ SuperK โดยตรวจสอบเจ้าของโปรเซสก่อนปิด",
  });
}
