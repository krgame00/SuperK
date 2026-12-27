import dns from "node:dns/promises";
import net from "node:net";

import { isCloudDeployMode } from "@/lib/server/localRequest";
import {
  normalizeLocalBaseUrl,
  OPENAI_COMPATIBLE_PRESETS,
} from "@/lib/translation/modelPreference";

export type LocalBaseUrlGuardErrorCode =
  | "INVALID_URL"
  | "UNSUPPORTED_PROTOCOL"
  | "EMBEDDED_CREDENTIALS"
  | "CLOUD_MODE_DISABLED"
  | "HOST_NOT_ALLOWED"
  | "BLOCKED_IP"
  | "DNS_RESOLUTION_FAILED";

export type LocalBaseUrlValidationResult =
  | {
      ok: true;
      baseUrl: string;
      hostname: string;
      resolvedIps: string[];
    }
  | {
      ok: false;
      code: LocalBaseUrlGuardErrorCode;
      error: string;
    };

export interface ValidateLocalBaseUrlOptions {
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

/** Parses comma/whitespace-separated allowed hostnames or IPs from SUPERK_ALLOWED_LOCAL_HOSTS. */
export function getAllowedLocalHosts(
  rawEnv: string | undefined = process.env.SUPERK_ALLOWED_LOCAL_HOSTS,
): Set<string> {
  const hosts = new Set<string>();
  if (!rawEnv) return hosts;
  for (const part of rawEnv.split(/[\s,]+/)) {
    const trimmed = part.trim().toLowerCase();
    if (!trimmed) continue;
    try {
      const parsed = trimmed.includes("://")
        ? new URL(trimmed)
        : new URL(`http://${trimmed}`);
      const host = stripIpv6Brackets(parsed.hostname.toLowerCase());
      if (host) hosts.add(host);
    } catch {
      const cleaned = stripIpv6Brackets(trimmed);
      if (cleaned) hosts.add(cleaned);
    }
  }
  return hosts;
}

/** Derives pre-allowed HTTPS public preset hostnames directly from OPENAI_COMPATIBLE_PRESETS. */
export function getPreAllowedPublicPresetHosts(): Set<string> {
  const hosts = new Set<string>();
  for (const preset of OPENAI_COMPATIBLE_PRESETS) {
    try {
      const parsed = new URL(preset.baseUrl);
      if (parsed.protocol === "https:" && parsed.hostname) {
        hosts.add(stripIpv6Brackets(parsed.hostname.toLowerCase()));
      }
    } catch {
      // Ignore malformed preset entries.
    }
  }
  return hosts;
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  if (!net.isIPv4(ip)) return null;
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return [nums[0], nums[1], nums[2], nums[3]];
}

function parseIpv6Groups(rawIp: string): number[] | null {
  const ip = stripZoneIndex(stripIpv6Brackets(rawIp.trim().toLowerCase()));
  if (!net.isIPv6(ip)) return null;

  const halves = ip.split("::");
  if (halves.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const tokens = side.split(":");
    const groups: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.includes(".")) {
        if (i !== tokens.length - 1) return null;
        const octets = parseIpv4Octets(token);
        if (!octets) return null;
        groups.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        const val = parseInt(token, 16);
        if (Number.isNaN(val) || val < 0 || val > 0xffff) return null;
        groups.push(val);
      }
    }
    return groups;
  };

  const left = parseSide(halves[0]);
  const right = halves.length === 2 ? parseSide(halves[1]) : [];
  if (!left || !right) return null;

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function extractMappedIpv4(groups: number[]): [number, number, number, number] | null {
  // ::ffff:0:0/96 (IPv4-mapped IPv6)
  if (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff
  ) {
    return [
      (groups[6] >> 8) & 0xff,
      groups[6] & 0xff,
      (groups[7] >> 8) & 0xff,
      groups[7] & 0xff,
    ];
  }
  return null;
}

function isLinkLocalMetadataIpv4(octets: [number, number, number, number]): boolean {
  return octets[0] === 169 && octets[1] === 254;
}

function isBlockedIpv4Octets(octets: [number, number, number, number]): boolean {
  const [a, b] = octets;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a >= 224) return true; // 224.0.0.0/4 (multicast) & 240.0.0.0/4 (reserved/broadcast)
  return false;
}

export function isLoopbackIp(rawIp: string): boolean {
  const ip = stripZoneIndex(stripIpv6Brackets(rawIp.trim().toLowerCase()));
  const v4 = parseIpv4Octets(ip);
  if (v4) return v4[0] === 127;

  const groups = parseIpv6Groups(ip);
  if (!groups) return false;

  const mapped = extractMappedIpv4(groups);
  if (mapped) return mapped[0] === 127;

  return (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0 &&
    groups[6] === 0 &&
    groups[7] === 1
  );
}

export function isBlockedNonLoopbackIp(rawIp: string): boolean {
  const ip = stripZoneIndex(stripIpv6Brackets(rawIp.trim().toLowerCase()));
  const v4 = parseIpv4Octets(ip);
  if (v4) {
    if (v4[0] === 127) return false;
    return isBlockedIpv4Octets(v4);
  }

  const groups = parseIpv6Groups(ip);
  if (!groups) return false;

  const mapped = extractMappedIpv4(groups);
  if (mapped) {
    if (mapped[0] === 127) return false;
    return isBlockedIpv4Octets(mapped);
  }

  // Loopback ::1 is not a blocked non-loopback IP.
  if (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0 &&
    groups[6] === 0 &&
    groups[7] === 1
  ) {
    return false;
  }

  // Unspecified ::
  if (groups.every((g) => g === 0)) return true;
  // IPv4-compatible ::a.b.c.d
  if (groups.slice(0, 6).every((g) => g === 0)) return true;
  // Unique local fc00::/7
  if ((groups[0] & 0xfe00) === 0xfc00) return true;
  // Link-local fe80::/10
  if ((groups[0] & 0xffc0) === 0xfe80) return true;
  // Multicast ff00::/8
  if ((groups[0] & 0xff00) === 0xff00) return true;

  return false;
}

export function isCloudMetadataIp(rawIp: string): boolean {
  const ip = stripZoneIndex(stripIpv6Brackets(rawIp.trim().toLowerCase()));
  const v4 = parseIpv4Octets(ip);
  if (v4) return isLinkLocalMetadataIpv4(v4);
  const groups = parseIpv6Groups(ip);
  if (!groups) return false;
  const mapped = extractMappedIpv4(groups);
  if (mapped) return isLinkLocalMetadataIpv4(mapped);
  return (groups[0] & 0xffc0) === 0xfe80;
}

/**
 * Validates a user-supplied OpenAI-compatible / local engine base URL on the server
 * before any outbound fetch() is issued (SSRF & DNS-rebinding protection).
 */
export async function validateLocalBaseUrl(
  raw: string,
  options: ValidateLocalBaseUrlOptions = {},
): Promise<LocalBaseUrlValidationResult> {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) {
    return { ok: false, code: "INVALID_URL", error: "Local base URL is missing." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, code: "INVALID_URL", error: "Local base URL is not a valid URL." };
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
      error: "Credentials embedded in the base URL are not allowed.",
    };
  }

  const normalized = normalizeLocalBaseUrl(trimmed);
  if (!normalized) {
    return { ok: false, code: "INVALID_URL", error: "Local base URL could not be normalized." };
  }

  const hostname = stripIpv6Brackets(parsed.hostname.toLowerCase());
  if (!hostname) {
    return { ok: false, code: "INVALID_URL", error: "Local base URL is missing a hostname." };
  }

  const cloudMode = options.cloudMode ?? isCloudDeployMode();
  const allowedHosts = options.allowedHosts ?? getAllowedLocalHosts();
  const preAllowedPublicHosts = getPreAllowedPublicPresetHosts();
  const lookupImpl =
    options.lookupImpl ??
    ((host: string, opts: { all: true; verbatim: true }) => dns.lookup(host, opts));

  const isIpLiteral = net.isIP(stripZoneIndex(hostname)) !== 0;
  const isLoopbackHost = hostname === "localhost" || (isIpLiteral && isLoopbackIp(hostname));
  const isExplicitlyAllowed = allowedHosts.has(hostname);
  const isPreAllowedPublicPreset =
    parsed.protocol === "https:" && preAllowedPublicHosts.has(hostname);

  if (isLoopbackHost) {
    if (cloudMode && !isExplicitlyAllowed) {
      return {
        ok: false,
        code: "CLOUD_MODE_DISABLED",
        error: "Loopback local engine URLs are disabled in Cloud Mode.",
      };
    }
    if (isIpLiteral) {
      return { ok: true, baseUrl: normalized, hostname, resolvedIps: [hostname] };
    }
    // Resolve "localhost" to guard against DNS/hosts overrides pointing to non-loopback targets.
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

  if (!isExplicitlyAllowed && !isPreAllowedPublicPreset) {
    if (isIpLiteral && isBlockedNonLoopbackIp(hostname)) {
      return {
        ok: false,
        code: "BLOCKED_IP",
        error: `Target IP "${hostname}" is in a blocked private or special-use range.`,
      };
    }
    return {
      ok: false,
      code: "HOST_NOT_ALLOWED",
      error: `Host "${hostname}" is not in the allowed local engine host list.`,
    };
  }

  // Explicitly allowed IP literal (e.g. SUPERK_ALLOWED_LOCAL_HOSTS="192.168.1.20"):
  // still refuse link-local cloud metadata addresses.
  if (isIpLiteral) {
    if (isCloudMetadataIp(hostname)) {
      return {
        ok: false,
        code: "BLOCKED_IP",
        error: `Target IP "${hostname}" is a blocked link-local/metadata address.`,
      };
    }
    return { ok: true, baseUrl: normalized, hostname, resolvedIps: [hostname] };
  }

  // Post-DNS validation for allowed public presets and explicitly allowed hostnames.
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
        error: `Hostname "${hostname}" resolved to a blocked IP address.`,
      };
    }
  }

  return { ok: true, baseUrl: normalized, hostname, resolvedIps };
}
