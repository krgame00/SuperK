import {
  getAllowedCloudHosts,
  getAllowedExtensionIds,
  isCloudDeployMode,
} from "@/lib/server/localRequest";

function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "[::1]" ||
    normalized === "::1"
  );
}

export function isExtensionOriginAllowed(origin: string | null): boolean {
  if (!origin) return true;
  const cloudMode = isCloudDeployMode();
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === "chrome-extension:" || parsed.protocol === "moz-extension:") {
      if (!parsed.hostname) return false;
      const allowedIds = getAllowedExtensionIds();
      if (cloudMode) {
        return Boolean(allowedIds && allowedIds.has(parsed.hostname.toLowerCase()));
      }
      return !allowedIds || allowedIds.has(parsed.hostname.toLowerCase());
    }
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      const hostname = parsed.hostname.toLowerCase();
      if (!cloudMode && isLoopbackHostname(hostname)) return true;
      if (cloudMode && getAllowedCloudHosts().has(hostname)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function buildExtensionCorsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, x-superk-pairing-token, x-superk-access-token, x-superk-cleaner-url, x-superk-cleaner-secret, x-superk-cleaner-fallback",
    Vary: "Origin",
  };
  if (origin && isExtensionOriginAllowed(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

/** Handles CORS OPTIONS preflight for routes callable by the browser extension. */
export function createExtensionPreflightResponse(request: Request): Response {
  const origin = request.headers.get("origin");
  if (!isExtensionOriginAllowed(origin)) {
    return Response.json(
      { error: "Forbidden origin", detail: "Forbidden origin" },
      { status: 403, headers: { "cache-control": "no-store" } },
    );
  }
  return new Response(null, {
    status: 204,
    headers: {
      ...buildExtensionCorsHeaders(origin),
      "cache-control": "no-store",
    },
  });
}

/** Attaches scoped CORS headers to a response when called from an allowed extension origin. */
export function withExtensionCors(response: Response, origin: string | null): Response {
  if (!origin || !isExtensionOriginAllowed(origin)) {
    return response;
  }
  const cors = buildExtensionCorsHeaders(origin);
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(cors)) {
    if (key.toLowerCase() === "vary") {
      const existing = headers.get("vary");
      if (!existing) {
        headers.set("vary", value);
      } else if (!existing.toLowerCase().includes("origin")) {
        headers.set("vary", `${existing}, ${value}`);
      }
    } else {
      headers.set(key, value);
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
