import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getServerEphemeralStore } from "@/lib/server/ephemeralStore";

const PAIRING_TOKEN_STORE_KEY = "ext:pairing:token";
const PAIRING_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

interface StoredPairingToken {
  token: string;
  createdAt: number;
}

export function isPairingTokenEnvPinned(): boolean {
  return Boolean(process.env.SUPERK_PAIRING_TOKEN?.trim());
}

export function getOrCreatePairingToken(): string {
  const envToken = process.env.SUPERK_PAIRING_TOKEN?.trim();
  if (envToken) {
    return envToken;
  }
  const store = getServerEphemeralStore();
  const existing = store.get<StoredPairingToken>(PAIRING_TOKEN_STORE_KEY);
  if (existing?.token) {
    return existing.token;
  }
  const fresh: StoredPairingToken = {
    token: crypto.randomUUID(),
    createdAt: Date.now(),
  };
  store.set(PAIRING_TOKEN_STORE_KEY, fresh, PAIRING_TOKEN_TTL_MS);
  return fresh.token;
}

/**
 * Rotates the ephemeral pairing token in `ServerEphemeralStore` so compromised
 * tokens can be revoked immediately without restarting the server (INT-F03).
 * Returns null when `SUPERK_PAIRING_TOKEN` is pinned via environment variable.
 */
export function rotatePairingToken(): string | null {
  if (isPairingTokenEnvPinned()) {
    return null;
  }
  const store = getServerEphemeralStore();
  const next: StoredPairingToken = {
    token: crypto.randomUUID(),
    createdAt: Date.now(),
  };
  store.set(PAIRING_TOKEN_STORE_KEY, next, PAIRING_TOKEN_TTL_MS);
  return next.token;
}

export function verifyPairingToken(token: string | null | undefined): boolean {
  if (!token || typeof token !== "string") return false;
  const expected = getOrCreatePairingToken();
  const trimmed = token.trim();
  if (trimmed.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(trimmed), Buffer.from(expected));
  } catch {
    return false;
  }
}

export function extractPairingToken(request: Request): string | null {
  const auth = request.headers.get("authorization");
  if (auth && auth.startsWith("Bearer ")) {
    return auth.slice(7).trim();
  }
  const headerToken = request.headers.get("x-superk-pairing-token");
  if (headerToken) return headerToken.trim();
  return null;
}

// Returns a 401 response when the request lacks a valid pairing token, or
// null when it is authenticated. Pass CORS headers via errorHeaders so
// extension callers can still read the 401.
export function requirePairingAuth(
  request: Request,
  errorHeaders?: Record<string, string>,
): NextResponse | null {
  if (verifyPairingToken(extractPairingToken(request))) return null;
  return NextResponse.json(
    { error: "Unauthorized: Invalid or missing pairing token" },
    { status: 401, headers: errorHeaders },
  );
}

export function _resetPairingTokenForTest(token?: string | null) {
  const store = getServerEphemeralStore();
  if (!token) {
    store.delete(PAIRING_TOKEN_STORE_KEY);
  } else {
    store.set(
      PAIRING_TOKEN_STORE_KEY,
      { token, createdAt: Date.now() } satisfies StoredPairingToken,
      PAIRING_TOKEN_TTL_MS,
    );
  }
}
