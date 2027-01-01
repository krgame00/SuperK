import { createRequire } from "node:module";
import net from "node:net";

const MAX_PINNED_AGENTS = 32;

type LookupAddress = { address: string; family: 4 | 6 };
type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;
type LookupOptions = {
  all?: boolean;
  family?: number;
};

type UndiciAgentCtor = new (options: {
  connections?: number;
  keepAliveTimeout?: number;
  keepAliveMaxTimeout?: number;
  allowH2?: boolean;
  connect?: {
    servername?: string;
    lookup?: (hostname: string, options: LookupOptions, callback: LookupCallback) => void;
  };
}) => { close?: () => Promise<void> };

export interface PinnedRequestInit extends RequestInit {
  dispatcher?: unknown;
}

const agentCache = new Map<string, unknown>();

function loadUndiciAgent(): UndiciAgentCtor | null {
  try {
    const req = createRequire(import.meta.url);
    const mod = req("undici") as { Agent?: UndiciAgentCtor };
    return typeof mod?.Agent === "function" ? mod.Agent : null;
  } catch {
    return null;
  }
}

function normalizeHostname(hostname: string): string {
  const lower = hostname.trim().toLowerCase();
  return lower.startsWith("[") && lower.endsWith("]") ? lower.slice(1, -1) : lower;
}

function toLookupRecords(resolvedIps: readonly string[]): LookupAddress[] {
  const records: LookupAddress[] = [];
  for (const raw of resolvedIps) {
    const cleaned = normalizeHostname(raw);
    const pct = cleaned.indexOf("%");
    const ip = pct === -1 ? cleaned : cleaned.slice(0, pct);
    const family = net.isIP(ip);
    if (family === 4 || family === 6) {
      records.push({ address: ip, family });
    }
  }
  return records;
}

/**
 * Builds a DNS-pinned lookup function that returns only the pre-validated IP
 * addresses for `expectedHostname`, preventing DNS-rebinding TOCTOU between
 * URL validation and socket connection.
 */
export function createPinnedLookup(
  expectedHostname: string,
  resolvedIps: readonly string[],
): (hostname: string, options: LookupOptions, callback: LookupCallback) => void {
  const pinnedHost = normalizeHostname(expectedHostname);
  const records = toLookupRecords(resolvedIps);

  return (hostname: string, options: LookupOptions, callback: LookupCallback) => {
    const requestedHost = normalizeHostname(hostname);
    if (requestedHost !== pinnedHost || records.length === 0) {
      const err = new Error(
        `DNS pinning refused lookup for unexpected host "${hostname}".`,
      ) as NodeJS.ErrnoException;
      err.code = "ERR_PINNED_HOST_MISMATCH";
      callback(err, "");
      return;
    }

    const wantedFamily = options?.family === 4 || options?.family === 6 ? options.family : 0;
    const matched = wantedFamily
      ? records.filter((entry) => entry.family === wantedFamily)
      : records;
    const selected = matched.length > 0 ? matched : records;

    if (options?.all) {
      callback(null, selected.map((entry) => ({ ...entry })));
      return;
    }
    const first = selected[0];
    callback(null, first.address, first.family);
  };
}

/**
 * Returns a cached undici Agent whose socket connect lookup is pinned to
 * `resolvedIps` while preserving TLS SNI (`servername`) for `hostname`.
 */
export function getPinnedDispatcher(
  hostname: string,
  resolvedIps: readonly string[],
): unknown | undefined {
  const normalizedHost = normalizeHostname(hostname);
  const records = toLookupRecords(resolvedIps);
  if (!normalizedHost || records.length === 0) {
    return undefined;
  }

  // IP literals already bypass DNS resolution; pinning is still harmless but
  // only needed for non-IP hostnames to prevent DNS rebinding.
  if (net.isIP(normalizedHost) !== 0) {
    return undefined;
  }

  const key = `${normalizedHost}|${records.map((r) => r.address).join(",")}`;
  const cached = agentCache.get(key);
  if (cached) {
    agentCache.delete(key);
    agentCache.set(key, cached);
    return cached;
  }

  const Agent = loadUndiciAgent();
  if (!Agent) {
    if (
      typeof process !== "undefined" &&
      process.env.SUPERK_DEPLOY_MODE?.trim().toLowerCase() === "cloud"
    ) {
      const err = new Error(
        "DNS pinning unavailable in cloud deploy mode (undici Agent could not be loaded).",
      ) as NodeJS.ErrnoException;
      err.code = "ERR_DNS_PINNING_UNAVAILABLE";
      throw err;
    }
    return undefined;
  }

  const agent = new Agent({
    connections: 4,
    keepAliveTimeout: 5_000,
    keepAliveMaxTimeout: 15_000,
    allowH2: false,
    connect: {
      servername: normalizedHost,
      lookup: createPinnedLookup(normalizedHost, resolvedIps),
    },
  });

  if (agentCache.size >= MAX_PINNED_AGENTS) {
    const oldestKey = agentCache.keys().next().value;
    if (oldestKey !== undefined) {
      const evicted = agentCache.get(oldestKey) as { close?: () => Promise<void> } | undefined;
      agentCache.delete(oldestKey);
      void evicted?.close?.().catch(() => {});
    }
  }
  agentCache.set(key, agent);
  return agent;
}
