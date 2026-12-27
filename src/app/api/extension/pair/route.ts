import { NextRequest, NextResponse } from "next/server";
import {
  getAllowedCloudHosts,
  isAuthorizedCloudRequest,
  isCloudDeployMode,
} from "@/lib/server/localRequest";
import { getOrCreatePairingToken } from "@/lib/server/pairing";

const NO_STORE_HEADERS = { "cache-control": "no-store" } as const;

function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "[::1]"
  );
}

function isAllowedTargetHostname(hostname: string, cloudMode: boolean): boolean {
  const normalized = hostname.toLowerCase();
  if (!cloudMode) {
    return isLoopbackHostname(normalized);
  }
  return getAllowedCloudHosts().has(normalized);
}

function isAuthorizedPairingOrigin(request: NextRequest, cloudMode: boolean): boolean {
  const fetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return false;
  }

  const origin = request.headers.get("origin");
  const host = request.headers.get("host") || "";
  let hostName = "";
  try {
    hostName = host ? new URL(`http://${host}`).hostname : "";
  } catch {
    hostName = "";
  }

  if (!origin) {
    if (isAllowedTargetHostname(hostName, cloudMode)) {
      return true;
    }
    try {
      const reqUrl = new URL(request.url);
      if (isAllowedTargetHostname(reqUrl.hostname, cloudMode)) {
        return true;
      }
    } catch {
      // ignore
    }
    return false;
  }

  try {
    const originUrl = new URL(origin);
    // Only the app page's own origin, as served by this listener: the origin
    // host must equal the request Host header and match an allowed hostname. A
    // DNS-rebound public domain points at 127.0.0.1 but keeps its hostname,
    // so requiring the allowed hostname here defeats reading the token.
    return (
      host !== "" &&
      originUrl.host === host &&
      isAllowedTargetHostname(originUrl.hostname, cloudMode)
    );
  } catch {
    return false;
  }
}

export async function GET(request: NextRequest) {
  const cloudMode = isCloudDeployMode();
  if (!isAuthorizedPairingOrigin(request, cloudMode)) {
    return NextResponse.json(
      { error: "Forbidden origin" },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  if (cloudMode && !isAuthorizedCloudRequest(request)) {
    return NextResponse.json(
      { error: "Unauthorized: valid personal access password required." },
      {
        status: 401,
        headers: {
          ...NO_STORE_HEADERS,
          "www-authenticate": 'Basic realm="SuperK"',
        },
      },
    );
  }

  const token = getOrCreatePairingToken();
  return NextResponse.json(
    {
      success: true,
      pairingToken: token,
    },
    { headers: NO_STORE_HEADERS },
  );
}
