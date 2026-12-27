import { extractPairingToken, verifyPairingToken } from "@/lib/server/pairing";

const isLoopback = (hostname: string): boolean =>
  hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";

export interface RequireLocalRequestOptions {
  /** Allow browser extension origins (chrome-extension://, moz-extension://). Defaults to true. */
  allowExtensionOrigins?: boolean;
}

/** Returns true when explicitly configured for personal cloud deployment (e.g. Vercel + Modal). */
export function isCloudDeployMode(): boolean {
  return process.env.SUPERK_DEPLOY_MODE?.trim().toLowerCase() === "cloud";
}

/** Parses comma-separated allowed hostnames from SUPERK_ALLOWED_HOSTS (lowercased, port stripped). */
export function getAllowedCloudHosts(): Set<string> {
  const raw = process.env.SUPERK_ALLOWED_HOSTS ?? "";
  const hosts = new Set<string>();
  for (const part of raw.split(",")) {
    const trimmed = part.trim().toLowerCase();
    if (!trimmed) continue;
    try {
      const parsed = trimmed.includes("://")
        ? new URL(trimmed)
        : new URL(`https://${trimmed}`);
      if (parsed.hostname) hosts.add(parsed.hostname.toLowerCase());
    } catch {
      // Ignore malformed host entries.
    }
  }
  return hosts;
}

/** Constant-time string equality safe for both Node.js and Next.js Edge Runtime. */
export function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

/** Extracts password from HTTP Basic Auth header (or returns null if absent/malformed). */
export function extractBasicAuthPassword(authHeader: string | null): string | null {
  if (!authHeader || !authHeader.startsWith("Basic ")) return null;
  try {
    const decoded = atob(authHeader.slice(6).trim());
    const sep = decoded.indexOf(":");
    if (sep === -1) return null;
    return decoded.slice(sep + 1);
  } catch {
    return null;
  }
}

/** Parses comma-separated allowed browser extension IDs from SUPERK_ALLOWED_EXTENSION_IDS. */
export function getAllowedExtensionIds(): Set<string> | null {
  const raw = process.env.SUPERK_ALLOWED_EXTENSION_IDS ?? "";
  const ids = new Set<string>();
  for (const part of raw.split(",")) {
    const trimmed = part.trim().toLowerCase();
    if (trimmed) ids.add(trimmed);
  }
  return ids.size > 0 ? ids : null;
}

/** Verifies personal access password in cloud mode via Basic Auth or X-SuperK-Access-Token header (fail-closed when unset). */
export function isAuthorizedCloudRequest(request: Request): boolean {
  const expected = process.env.SUPERK_ACCESS_PASSWORD?.trim() ?? "";
  if (!expected) return false;
  const tokenHeader = request.headers.get("x-superk-access-token");
  if (tokenHeader && constantTimeEqual(tokenHeader, expected)) return true;
  const basicPassword = extractBasicAuthPassword(request.headers.get("authorization"));
  if (basicPassword !== null && constantTimeEqual(basicPassword, expected)) return true;
  return false;
}

/** Reject web-triggered local work before reading or forwarding the body. */
export function requireLocalRequest(
  request: Request,
  options: RequireLocalRequestOptions = {},
): Response | null {
  const { allowExtensionOrigins = true } = options;
  const cloudMode = isCloudDeployMode();
  const allowedCloudHosts = cloudMode ? getAllowedCloudHosts() : null;
  const allowedExtensionIds = allowExtensionOrigins ? getAllowedExtensionIds() : null;

  const isAllowedHost = (hostname: string): boolean => {
    const normalized = hostname.toLowerCase();
    if (!cloudMode && isLoopback(normalized)) return true;
    return Boolean(allowedCloudHosts && allowedCloudHosts.has(normalized));
  };

  let targetAllowed = false;
  try {
    const host = request.headers.get("host");
    const target = host ? new URL(`http://${host}`) : new URL(request.url);
    targetAllowed = isAllowedHost(target.hostname);
  } catch {
    // A malformed Host is not a valid target.
  }

  if (cloudMode && targetAllowed && !isAuthorizedCloudRequest(request)) {
    return Response.json(
      { detail: "Unauthorized: valid personal access password required." },
      {
        status: 401,
        headers: {
          "cache-control": "no-store",
          "www-authenticate": 'Basic realm="SuperK"',
        },
      },
    );
  }

  const origin = request.headers.get("origin");
  if (targetAllowed && !origin) return null;
  if (targetAllowed && origin) {
    try {
      const parsed = new URL(origin);
      const isAllowedOriginHost =
        (parsed.protocol === "http:" || parsed.protocol === "https:") &&
        isAllowedHost(parsed.hostname);
      const isExtensionProtocol =
        parsed.protocol === "chrome-extension:" || parsed.protocol === "moz-extension:";
      if (isExtensionProtocol) {
        const isAllowedExtensionId = cloudMode
          ? Boolean(allowedExtensionIds && allowedExtensionIds.has(parsed.hostname.toLowerCase()))
          : !allowedExtensionIds || allowedExtensionIds.has(parsed.hostname.toLowerCase());
        if (!allowExtensionOrigins || !parsed.hostname || !isAllowedExtensionId) {
          return Response.json(
            { detail: "Forbidden origin: local access only." },
            {
              status: 403,
              headers: { "cache-control": "no-store" },
            },
          );
        }
        if (!verifyPairingToken(extractPairingToken(request))) {
          return Response.json(
            { detail: "Unauthorized: valid extension pairing token required." },
            {
              status: 401,
              headers: { "cache-control": "no-store" },
            },
          );
        }
        return null;
      }
      if (isAllowedOriginHost) return null;
    } catch {
      // Opaque and malformed origins are denied.
    }
  }
  return Response.json(
    { detail: "Forbidden origin: local access only." },
    {
      status: 403,
      headers: { "cache-control": "no-store" },
    },
  );
}
