export type ReadJsonBodyResult =
  | { ok: true; data: unknown }
  | { ok: false; status: 413 | 400; reason: "too_large" | "invalid_json" };

/**
 * Reads and parses a JSON request body while enforcing a true byte ceiling
 * (protects against omitted/spoofed Content-Length and chunked transfer encoding).
 */
export async function readJsonBodyWithLimit(
  request: Request,
  maxBytes: number,
): Promise<ReadJsonBodyResult> {
  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return { ok: false, status: 413, reason: "too_large" };
  }

  let rawText: string;
  if (request.body && typeof request.body.getReader === "function") {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return { ok: false, status: 413, reason: "too_large" };
        }
        chunks.push(value);
      }
    } catch {
      return { ok: false, status: 400, reason: "invalid_json" };
    }
    const combined = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    rawText = new TextDecoder("utf-8", { fatal: false }).decode(combined);
  } else {
    try {
      rawText = await request.text();
    } catch {
      return { ok: false, status: 400, reason: "invalid_json" };
    }
    if (new TextEncoder().encode(rawText).byteLength > maxBytes) {
      return { ok: false, status: 413, reason: "too_large" };
    }
  }

  try {
    return { ok: true, data: JSON.parse(rawText) };
  } catch {
    return { ok: false, status: 400, reason: "invalid_json" };
  }
}
