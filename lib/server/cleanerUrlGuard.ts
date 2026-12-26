import dns from "node:dns/promises";
import net from "node:net";

import { isCloudDeployMode } from "@/lib/server/localRequest";
import {
  isBlockedNonLoopbackIp,
  isCloudMetadataIp,
  isLoopbackIp,
} from "@/lib/server/localBaseUrlGuard";

export type CleanerUrlGuardErrorCode =
  | "INVALID_URL"
  | "UNSUPPORTED_PROTOCOL"
  | "EMBEDDED_CREDENTIALS"
  | "HTTPS_REQUIRED"
  | "CLOUD_MODE_DISABLED"
  | "BLOCKED_IP"
  | "DNS_RESOLUTION_FAILED";

export type CleanerUrlValidationResult =
  | {
      ok: true;
      baseUrl: string;
      hostname: string;
      resolvedIps: string[];
    }
  | {
      ok: false;
      code: CleanerUrlGuardErrorCode;
      error: string;
    };

export interface ValidateRemoteCleanerUrlOptions {
  cloudMode?: boolean;
  allowedHosts?: ReadonlySet<string>;
  lookupImpl?: (
    hostname: string,
    options: { all: true; verbatim: true },
  ) => Promise<Array<{ address: string; family: number }>>;
}

function stripIpv6Brackets(hostname: string): string {
  return hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;
}

function stripZoneIndex(ip: string): string {
  const pct = ip.indexOf("%");
  return pct === -1 ? ip : ip.slice(0, pct);
}

/** Parses comma/whitespace-separated allowed remote cleaner hosts from SUPERK_ALLOWED_CLEANER_HOSTS. */
export function getAllowedCleanerHosts(
  rawEnv: string | undefined = process.env.SUPERK_ALLOWED_CLEANER_HOSTS,
): Set<string> {
  const hosts = new Set<string>();
  if (!rawEnv) return hosts;
  for (const part of rawEnv.split(/[\s,]+/)) {
    const trimmed = part.trim().toLowerCase();
    if (!trimmed) continue;
    try {
      const parsed = trimmed.includes("://")
        ? new URL(trimmed)
        : new URL(`https://${trimmed}`);
      const host = stripIpv6Brackets(parsed.hostname.toLowerCase());
      if (host) hosts.add(host);
    } catch {
      const cleaned = stripIpv6Brackets(trimmed);
      if (cleaned) hosts.add(cleaned);
    }
  }
  return hosts;
}

/**
 * Validates a user-supplied remote cleaner base URL (e.g. Google Colab tunnel, Modal,
 * or explicitly allowlisted LAN host) on the server before issuing any outbound fetch().
 *
 * Enforces:
 * - http:/https: only, no embedded credentials, no query or hash.
 * - Loopback allowed only in local mode (unless explicitly listed in SUPERK_ALLOWED_CLEANER_HOSTS).
 * - Remote non-loopback hosts require https: (unless explicitly listed in SUPERK_ALLOWED_CLEANER_HOSTS).
 * - Strict post-DNS validation blocking loopback, private RFC1918, CGNAT, link-local,
 *   cloud metadata (169.254.0.0/16, fe80::/10), multicast, and IPv4-mapped IPv6 targets.
 */
export async function validateRemoteCleanerUrl(
  raw: string,
  options: ValidateRemoteCleanerUrlOptions = {},
): Promise<CleanerUrlValidationResult> {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) {
    return { ok: false, code: "INVALID_URL", error: "Remote cleaner URL is missing." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, code: "INVALID_URL", error: "Remote cleaner URL is not a valid URL." };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      code: "UNSUPPORTED_PROTOCOL",
      error: `Unsupported protocol "${parsed.protocol}". Only http: and https: are allowed.`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      code: "EMBEDDED_CREDENTIALS",
      error: "Credentials embedded in the cleaner URL are not allowed.",
    };
  }

  if (parsed.search || parsed.hash) {
    return {
      ok: false,
      code: "INVALID_URL",
      error: "Remote cleaner base URL must not contain query parameters or fragments.",
    };
  }

  const hostname = stripIpv6Brackets(parsed.hostname.toLowerCase());
  if (!hostname) {
    return { ok: false, code: "INVALID_URL", error: "Remote cleaner URL is missing a hostname." };
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  const normalized = `${parsed.origin}${cleanPath}`;

  const cloudMode = options.cloudMode ?? isCloudDeployMode();
  const allowedHosts = options.allowedHosts ?? getAllowedCleanerHosts();
  const lookupImpl =
    options.lookupImpl ??
    ((host: string, opts: { all: true; verbatim: true }) => dns.lookup(host, opts));

  const isIpLiteral = net.isIP(stripZoneIndex(hostname)) !== 0;
  const isLoopbackHost = hostname === "localhost" || (isIpLiteral && isLoopbackIp(hostname));
  const isExplicitlyAllowed = allowedHosts.has(hostname);

  if (isLoopbackHost) {
    if (cloudMode && !isExplicitlyAllowed) {
      return {
        ok: false,
        code: "CLOUD_MODE_DISABLED",
        error: "Loopback cleaner URLs are disabled in Cloud Mode.",
      };
    }
    if (isIpLiteral) {
      return { ok: true, baseUrl: normalized, hostname, resolvedIps: [hostname] };
    }
    let records: Array<{ address: string; family: number }>;
    try {
      records = await lookupImpl(hostname, { all: true, verbatim: true });
    } catch {
      return {
        ok: false,
        code: "DNS_RESOLUTION_FAILED",
        error: `Could not resolve hostname "${hostname}".`,
      };
    }
    const resolvedIps = records.map((r) => r.address);
    if (resolvedIps.length === 0) {
      return {
        ok: false,
        code: "DNS_RESOLUTION_FAILED",
        error: `Hostname "${hostname}" resolved to no IP addresses.`,
      };
    }
    for (const ip of resolvedIps) {
      if (isBlockedNonLoopbackIp(ip) || !isLoopbackIp(ip)) {
        return {
          ok: false,
          code: "BLOCKED_IP",
          error: `Hostname "${hostname}" resolved to a disallowed IP address.`,
        };
      }
    }
    return { ok: true, baseUrl: normalized, hostname, resolvedIps };
  }

  if (parsed.protocol !== "https:" && !isExplicitlyAllowed) {
    return {
      ok: false,
      code: "HTTPS_REQUIRED",
      error: "Remote cleaner URLs must use https:// (e.g. Cloudflare Tunnel, ngrok, or Modal).",
    };
  }

  if (isIpLiteral) {
    if (isCloudMetadataIp(hostname)) {
      return {
        ok: false,
        code: "BLOCKED_IP",
        error: `Target IP "${hostname}" is a blocked link-local/metadata address.`,
      };
    }
    if (!isExplicitlyAllowed && isBlockedNonLoopbackIp(hostname)) {
      return {
        ok: false,
        code: "BLOCKED_IP",
        error: `Target IP "${hostname}" is in a blocked private or special-use range.`,
      };
    }
    return { ok: true, baseUrl: normalized, hostname, resolvedIps: [hostname] };
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookupImpl(hostname, { all: true, verbatim: true });
  } catch {
    return {
      ok: false,
      code: "DNS_RESOLUTION_FAILED",
      error: `Could not resolve hostname "${hostname}".`,
    };
  }

  const resolvedIps = records.map((r) => r.address);
  if (resolvedIps.length === 0) {
    return {
      ok: false,
      code: "DNS_RESOLUTION_FAILED",
      error: `Hostname "${hostname}" resolved to no IP addresses.`,
    };
  }

  for (const ip of resolvedIps) {
    if (isCloudMetadataIp(ip)) {
      return {
        ok: false,
        code: "BLOCKED_IP",
        error: `Hostname "${hostname}" resolved to a blocked link-local/metadata IP address.`,
      };
    }
    if (!isExplicitlyAllowed && (isLoopbackIp(ip) || isBlockedNonLoopbackIp(ip))) {
      return {
        ok: false,
        code: "BLOCKED_IP",
        error: `Hostname "${hostname}" resolved to a blocked private or loopback IP address.`,
      };
    }
  }

  return { ok: true, baseUrl: normalized, hostname, resolvedIps };
}
