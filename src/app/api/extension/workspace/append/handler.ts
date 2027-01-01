import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  buildExtensionCorsHeaders,
  isExtensionOriginAllowed,
} from "@/lib/server/extensionOrigin";
import { getServerEphemeralStore } from "@/lib/server/ephemeralStore";
import { readJsonBodyWithLimit } from "@/lib/server/jsonBodyLimit";
import { getAllowedCloudHosts, isCloudDeployMode } from "@/lib/server/localRequest";
import { requirePairingAuth } from "@/lib/server/pairing";
import { attachRequestId, resolveRequestId } from "@/lib/server/requestId";
import type { PageTargetIdentity } from "@/lib/translation/pageEligibility";

export const MAX_HANDOFF_BODY_BYTES = 32 * 1024 * 1024;
export const MAX_HANDOFF_ENTRIES = 50;
export const HANDOFF_ACK_GRACE_MS = 60_000;

export interface WorkspaceHandoffPayload {
  pageUrl: string;
  name?: string;
  cleanUrl?: string;
  bubbles?: unknown[];
  originUrl?: string;
  /** Original bytes and policy evidence used by the editor to verify a safe handoff. */
  sourceImage?: string;
  sourceRevision?: string;
  targetIdentity?: PageTargetIdentity;
}

interface StoredHandoff extends WorkspaceHandoffPayload {
  handoffId: string;
  createdAt: number;
}

const HANDOFF_KEY_PREFIX = "ext:handoff:";

// Handoffs are one-shot editor invitations: they expire after a day so long
// desktop sessions do not accumulate them forever.
const HANDOFF_TTL_MS = 24 * 60 * 60 * 1000;
let handoffTtlMs = HANDOFF_TTL_MS;

export function _resetHandoffsForTest() {
  getServerEphemeralStore().clear(HANDOFF_KEY_PREFIX);
  handoffTtlMs = HANDOFF_TTL_MS;
}

export function _setHandoffTtlForTest(ms: number) {
  handoffTtlMs = ms;
}

function sweepExpiredHandoffs() {
  const store = getServerEphemeralStore();
  const now = Date.now();
  for (const [key, handoff] of store.entries<StoredHandoff>(HANDOFF_KEY_PREFIX, now)) {
    if (now - handoff.createdAt >= handoffTtlMs) {
      store.delete(key);
    }
  }
}


function resolveSafeOriginBase(request: NextRequest): string {
  const fallback = "http://127.0.0.1:3000";
  const host = request.headers.get("host")?.trim();
  if (!host) return fallback;
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  let proto = forwardedProto === "https" || forwardedProto === "http" ? forwardedProto : "";
  if (!proto) {
    try {
      const urlProto = new URL(request.url).protocol.replace(":", "").toLowerCase();
      proto = urlProto === "https" || urlProto === "http" ? urlProto : "http";
    } catch {
      proto = "http";
    }
  }
  try {
    const parsed = new URL(`${proto}://${host}`);
    const hostname = parsed.hostname.toLowerCase();
    const isLoopback =
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "[::1]" ||
      hostname === "::1";
    const isAllowedCloud = isCloudDeployMode() && getAllowedCloudHosts().has(hostname);
    if (!isLoopback && !isAllowedCloud) return fallback;
    return parsed.origin;
  } catch {
    return fallback;
  }
}

export async function OPTIONS(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!isExtensionOriginAllowed(origin)) {
    return new NextResponse(JSON.stringify({ error: "Forbidden origin" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  }
  return new NextResponse(null, {
    status: 204,
    headers: buildExtensionCorsHeaders(origin),
  });
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const corsHeaders = buildExtensionCorsHeaders(origin);
  if (!isExtensionOriginAllowed(origin)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
  }

  const unauthorized = requirePairingAuth(request, corsHeaders);
  if (unauthorized) return unauthorized;

  sweepExpiredHandoffs();

  const parsedBody = await readJsonBodyWithLimit(request, MAX_HANDOFF_BODY_BYTES);
  if (!parsedBody.ok) {
    return NextResponse.json(
      { error: parsedBody.status === 413 ? "Workspace handoff payload is too large" : "Failed to parse body" },
      { status: parsedBody.status, headers: { ...corsHeaders, "cache-control": "no-store" } },
    );
  }
  const body = parsedBody.data as WorkspaceHandoffPayload;

  try {
    const trimmedPageUrl = typeof body?.pageUrl === "string" ? body.pageUrl.trim() : "";
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      !trimmedPageUrl ||
      trimmedPageUrl.length > 8192 ||
      /^data:/i.test(trimmedPageUrl)
    ) {
      return NextResponse.json({ error: "Invalid payload: valid pageUrl required" }, { status: 400, headers: corsHeaders });
    }
    if (body.sourceImage !== undefined && (typeof body.sourceImage !== "string" || body.sourceImage.length > 28 * 1024 * 1024)) {
      return NextResponse.json({ error: "Invalid original source image" }, { status: 400, headers: corsHeaders });
    }
    if (body.sourceRevision !== undefined && (typeof body.sourceRevision !== "string" || !/^[a-f0-9]{64}$/.test(body.sourceRevision))) {
      return NextResponse.json({ error: "Invalid original source revision" }, { status: 400, headers: corsHeaders });
    }

    const store = getServerEphemeralStore();
    const existingEntries = store.entries<StoredHandoff>(HANDOFF_KEY_PREFIX);
    let overflow = existingEntries.length - MAX_HANDOFF_ENTRIES + 1;
    for (let i = 0; i < existingEntries.length && overflow > 0; i += 1, overflow -= 1) {
      store.delete(existingEntries[i][0]);
    }

    const handoffId = `hnd_${crypto.randomBytes(16).toString("hex")}`;
    const stored: StoredHandoff = {
      ...body,
      handoffId,
      createdAt: Date.now(),
    };
    store.set(`${HANDOFF_KEY_PREFIX}${handoffId}`, stored, handoffTtlMs);

    const originBase = resolveSafeOriginBase(request);
    const editUrl = `${originBase}/?handoff=${handoffId}`;

    return NextResponse.json(
      {
        success: true,
        handoffId,
        editUrl,
      },
      { headers: { ...corsHeaders, "cache-control": "no-store" } }
    );
  } catch {
    return NextResponse.json({ error: "Failed to store workspace handoff" }, { status: 500, headers: corsHeaders });
  }
}

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request);
  const origin = request.headers.get("origin");
  const corsHeaders = buildExtensionCorsHeaders(origin);
  if (!isExtensionOriginAllowed(origin)) {
    return attachRequestId(NextResponse.json({ error: "Forbidden origin" }, { status: 403 }), requestId);
  }

  const unauthorized = requirePairingAuth(request, corsHeaders);
  if (unauthorized) return attachRequestId(unauthorized, requestId);

  sweepExpiredHandoffs();

  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  const manualAck =
    url.searchParams.get("ack") === "manual" ||
    request.headers.get("x-superk-handoff-ack")?.trim().toLowerCase() === "manual";

  if (!id) {
    return attachRequestId(
      NextResponse.json({ error: "Handoff ID required" }, { status: 400, headers: corsHeaders }),
      requestId,
    );
  }

  const store = getServerEphemeralStore();
  const key = `${HANDOFF_KEY_PREFIX}${id}`;
  const handoff = store.get<StoredHandoff>(key);
  if (!handoff) {
    return attachRequestId(
      NextResponse.json(
        { error: "Handoff not found or expired" },
        { status: 404, headers: { ...corsHeaders, "cache-control": "no-store" } },
      ),
      requestId,
    );
  }
  if (manualAck) {
    // Two-phase ack (INT-F02): retain briefly (60s grace) so a lost response can
    // be retried safely before explicit DELETE confirmation after IDB persistence.
    store.set(key, handoff, Math.min(handoffTtlMs, HANDOFF_ACK_GRACE_MS));
  } else {
    // Default one-shot invitation (FND-05): consume on successful retrieval.
    store.delete(key);
  }

  return attachRequestId(
    NextResponse.json(handoff, {
      headers: { ...corsHeaders, "cache-control": "no-store" },
    }),
    requestId,
  );
}

export async function DELETE(request: NextRequest) {
  const requestId = resolveRequestId(request);
  const origin = request.headers.get("origin");
  const corsHeaders = buildExtensionCorsHeaders(origin);
  if (!isExtensionOriginAllowed(origin)) {
    return attachRequestId(NextResponse.json({ error: "Forbidden origin" }, { status: 403 }), requestId);
  }

  const unauthorized = requirePairingAuth(request, corsHeaders);
  if (unauthorized) return attachRequestId(unauthorized, requestId);

  const url = new URL(request.url);
  const id = url.searchParams.get("id")?.trim();
  if (!id) {
    return attachRequestId(
      NextResponse.json({ error: "Handoff ID required" }, { status: 400, headers: corsHeaders }),
      requestId,
    );
  }

  const deleted = getServerEphemeralStore().delete(`${HANDOFF_KEY_PREFIX}${id}`);
  return attachRequestId(
    NextResponse.json(
      { success: true, consumed: deleted },
      { headers: { ...corsHeaders, "cache-control": "no-store" } },
    ),
    requestId,
  );
}
