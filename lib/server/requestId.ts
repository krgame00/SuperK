import crypto from "node:crypto";

export const REQUEST_ID_HEADER = "x-request-id";
const VALID_REQUEST_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;

/**
 * Extracts a safe client-supplied `x-request-id` or generates a short 16-hex ID
 * so logs and responses can be correlated across Web, Next.js, and FastAPI (INT-F04).
 */
export function resolveRequestId(request: Request): string {
  const incoming = request.headers.get(REQUEST_ID_HEADER)?.trim() ?? "";
  if (incoming && VALID_REQUEST_ID_RE.test(incoming)) {
    return incoming;
  }
  return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
}

/** Attaches `x-request-id` to a Response without discarding its body or existing headers. */
export function attachRequestId<T extends Response>(response: T, requestId: string): T {
  try {
    response.headers.set(REQUEST_ID_HEADER, requestId);
    return response;
  } catch {
    const headers = new Headers(response.headers);
    headers.set(REQUEST_ID_HEADER, requestId);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    }) as T;
  }
}
