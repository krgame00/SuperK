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
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, x-superk-pairing-token, x-superk-access-token",
    Vary: "Origin",
  };
  if (origin && isExtensionOriginAllowed(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}
