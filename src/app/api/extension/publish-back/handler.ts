import {inspectExtensionOutput,type ExtensionEvidence} from '@/lib/extension/strictParity';
import { NextRequest, NextResponse } from "next/server";
import {
  buildExtensionCorsHeaders,
  isExtensionOriginAllowed,
} from "@/lib/server/extensionOrigin";
import { getServerEphemeralStore } from "@/lib/server/ephemeralStore";
import { readJsonBodyWithLimit } from "@/lib/server/jsonBodyLimit";
import { requirePairingAuth } from "@/lib/server/pairing";
import { cleanAssetMatchesBackgroundProof } from "@/lib/extension/backgroundProof";
import { attachRequestId, resolveRequestId } from "@/lib/server/requestId";

export const MAX_PUBLISH_BACK_BODY_BYTES = 32 * 1024 * 1024;

export interface PublishBackPayload extends ExtensionEvidence {
  pageUrl: string;
  originUrl?: string;
  bubbles: ExtensionEvidence["bubbles"];
  textStyle?: Record<string, unknown>;
  cleanUrl?: string;
}


interface StoredPublication extends PublishBackPayload {
  seq: number;
  updatedAt: number;
}

interface PublishBackReceipt {
  success: true;
  epoch: string;
  seq: number;
  publishedAt: number;
}

const MAX_PUBLISHED_ENTRIES = 50;
const PUBLISHED_TTL_MS = 30 * 60 * 1000;
const PUBLISHED_KEY_PREFIX = "ext:pub:item:";
const PUBLISHED_IDEM_PREFIX = "ext:pub:idem:";
const PUBLISHED_SEQ_KEY = "ext:pub:meta:seq";
const PUBLISHED_EPOCH_KEY = "ext:pub:meta:epoch";

function getOrCreateServerEpoch(): string {
  const store = getServerEphemeralStore();
  const existing = store.get<string>(PUBLISHED_EPOCH_KEY);
  if (existing) return existing;
  const generated =
    "epoch_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
  store.set(PUBLISHED_EPOCH_KEY, generated);
  return generated;
}

function nextSequenceId(): number {
  const store = getServerEphemeralStore();
  const current = store.get<number>(PUBLISHED_SEQ_KEY) ?? 0;
  const next = current + 1;
  store.set(PUBLISHED_SEQ_KEY, next);
  return next;
}

function evictStalePublications(incomingKey: string, now = Date.now()) {
  const store = getServerEphemeralStore();
  const entries = store.entries<StoredPublication>(PUBLISHED_KEY_PREFIX, now);
  const active: Array<[string, StoredPublication]> = [];
  for (const [key, entry] of entries) {
    if (now - entry.updatedAt > PUBLISHED_TTL_MS) {
      store.delete(key);
    } else {
      active.push([key, entry]);
    }
  }
  // Updating an existing page refreshes its slot in place without evicting
  // unrelated entries; inserting a new page evicts oldest entries only when
  // the store is already at or above MAX_PUBLISHED_ENTRIES.
  const isUpdate = active.some(([key]) => key === incomingKey);
  const maxRemainingBeforeWrite = isUpdate ? MAX_PUBLISHED_ENTRIES : MAX_PUBLISHED_ENTRIES - 1;
  let overflow = active.length - maxRemainingBeforeWrite;
  for (let i = 0; i < active.length && overflow > 0; i += 1) {
    if (active[i][0] === incomingKey) continue;
    store.delete(active[i][0]);
    overflow -= 1;
  }
}

export function _resetPublishedForTest() {
  const store = getServerEphemeralStore();
  store.clear(PUBLISHED_KEY_PREFIX);
  store.clear(PUBLISHED_IDEM_PREFIX);
  store.delete(PUBLISHED_SEQ_KEY);
}

export function _setServerEpochForTest(epoch: string) {
  getServerEphemeralStore().set(PUBLISHED_EPOCH_KEY, epoch);
}

export function _getServerEpoch() {
  return getOrCreateServerEpoch();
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
  const requestId = resolveRequestId(request);
  const origin = request.headers.get("origin");
  const corsHeaders = buildExtensionCorsHeaders(origin);
  if (!isExtensionOriginAllowed(origin)) {
    return attachRequestId(NextResponse.json({ error: "Forbidden origin" }, { status: 403 }), requestId);
  }

  const unauthorized = requirePairingAuth(request, corsHeaders);
  if (unauthorized) return attachRequestId(unauthorized, requestId);

  const rawIdemKey = request.headers.get("idempotency-key")?.trim().slice(0, 128) ?? "";
  if (rawIdemKey) {
    const cached = getServerEphemeralStore().get<PublishBackReceipt>(
      `${PUBLISHED_IDEM_PREFIX}${rawIdemKey}`,
    );
    if (cached) {
      return attachRequestId(
        NextResponse.json({ ...cached, deduplicated: true }, { headers: corsHeaders }),
        requestId,
      );
    }
  }

  const parsedBody = await readJsonBodyWithLimit(request, MAX_PUBLISH_BACK_BODY_BYTES);
  if (!parsedBody.ok) {
    return attachRequestId(
      NextResponse.json(
        { error: parsedBody.status === 413 ? "Publication payload is too large" : "Failed to parse body" },
        { status: parsedBody.status, headers: { ...corsHeaders, "cache-control": "no-store" } },
      ),
      requestId,
    );
  }
  const body = parsedBody.data as PublishBackPayload;

  try {
    if (!body || typeof body !== "object" || typeof body.pageUrl !== "string" || !body.pageUrl.trim()) {
      return attachRequestId(
        NextResponse.json({ error: "Invalid payload: pageUrl required" }, { status: 400, headers: corsHeaders }),
        requestId,
      );
    }

    const eligibility = inspectExtensionOutput(body, true);
    if (eligibility.status !== "eligible") {
      return attachRequestId(
        NextResponse.json(
          { error: "Publication requires current source, target, contextual and background review", eligibility },
          { status: 409, headers: corsHeaders },
        ),
        requestId,
      );
    }
    if (!await cleanAssetMatchesBackgroundProof(body, body.cleanUrl)) {
      return attachRequestId(
        NextResponse.json(
          { error: "Publication clean image does not match its current background inspection" },
          { status: 409, headers: corsHeaders },
        ),
        requestId,
      );
    }
    const seq = nextSequenceId();
    const epoch = getOrCreateServerEpoch();
    const updatedAt = Date.now();
    const publication: StoredPublication = {
      ...body,
      seq,
      updatedAt,
    };
    const storeKey = `${PUBLISHED_KEY_PREFIX}${body.pageUrl}`;
    evictStalePublications(storeKey, updatedAt);
    const store = getServerEphemeralStore();
    // Delete first so updating an existing key refreshes its LRU insertion position.
    store.delete(storeKey);
    store.set(storeKey, publication, PUBLISHED_TTL_MS, updatedAt);

    const receipt: PublishBackReceipt = {
      success: true,
      epoch,
      seq,
      publishedAt: updatedAt,
    };
    if (rawIdemKey) {
      store.set(`${PUBLISHED_IDEM_PREFIX}${rawIdemKey}`, receipt, PUBLISHED_TTL_MS, updatedAt);
    }

    return attachRequestId(
      NextResponse.json(receipt, { headers: corsHeaders }),
      requestId,
    );
  } catch {
    return attachRequestId(
      NextResponse.json({ error: "Failed to publish translation" }, { status: 500, headers: corsHeaders }),
      requestId,
    );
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

  const url = new URL(request.url);
  const pageUrl = url.searchParams.get("pageUrl");
  const sinceParam = url.searchParams.get("since");
  const sinceSeqParam = url.searchParams.get("sinceSeq");
  const sinceEpochParam = url.searchParams.get("sinceEpoch");

  const store = getServerEphemeralStore();
  const epoch = getOrCreateServerEpoch();
  if (pageUrl) {
    const record = store.get<StoredPublication>(`${PUBLISHED_KEY_PREFIX}${pageUrl}`);
    if (!record) {
      return attachRequestId(
        NextResponse.json({ error: "Published update not found" }, { status: 404, headers: corsHeaders }),
        requestId,
      );
    }
    if (inspectExtensionOutput(record, true).status !== "eligible" || !await cleanAssetMatchesBackgroundProof(record, record.cleanUrl)) {
      return attachRequestId(
        NextResponse.json({ error: "Publication review is stale" }, { status: 409, headers: corsHeaders }),
        requestId,
      );
    }
    return attachRequestId(NextResponse.json({ ...record, epoch }, { headers: corsHeaders }), requestId);
  }

  const epochChanged = Boolean(sinceEpochParam && sinceEpochParam !== epoch);
  const since = epochChanged ? 0 : (sinceParam ? parseInt(sinceParam, 10) : 0);
  const sinceSeq = epochChanged ? 0 : (sinceSeqParam ? parseInt(sinceSeqParam, 10) : 0);
  const updates = store
    .entries<StoredPublication>(PUBLISHED_KEY_PREFIX)
    .map(([, record]) => record)
    .filter(record => inspectExtensionOutput(record, true).status === "eligible")
    .filter((record) => {
      if (sinceSeq > 0) return record.seq > sinceSeq;
      if (since > 0) return record.updatedAt > since;
      return true;
    })
    .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));

  return attachRequestId(
    NextResponse.json(
      {
        epoch,
        epochChanged,
        updates,
      },
      { headers: corsHeaders },
    ),
    requestId,
  );
}
