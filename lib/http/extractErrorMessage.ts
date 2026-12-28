function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function formatFastApiValidationDetail(items: unknown[]): string | null {
  const parts: string[] = [];
  for (const item of items) {
    if (typeof item === "string" && item.trim()) {
      parts.push(item.trim());
      continue;
    }
    if (!isRecord(item)) continue;
    const msg = typeof item.msg === "string" ? item.msg.trim() : "";
    const loc = Array.isArray(item.loc)
      ? item.loc
          .filter((part) => typeof part === "string" || typeof part === "number")
          .map(String)
          .join(".")
      : "";
    if (loc && msg) parts.push(`${loc}: ${msg}`);
    else if (msg) parts.push(msg);
  }
  return parts.length > 0 ? parts.join("; ") : null;
}

export function formatApiErrorDetail(payload: unknown): string | null {
  if (typeof payload === "string") {
    const trimmed = payload.trim();
    if (!trimmed) return null;
    if (/^<!doctype\s+html|^<html\b/i.test(trimmed)) return null;
    return trimmed;
  }
  if (!isRecord(payload)) return null;

  for (const key of ["error", "message", "detail"] as const) {
    const value = payload[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
    if (key === "detail" && Array.isArray(value)) {
      const formatted = formatFastApiValidationDetail(value);
      if (formatted) return formatted;
    }
  }
  return null;
}

export async function readSafeJsonBody(
  response: Response,
): Promise<{ json: unknown; rawText: string }> {
  if (typeof response.text === "function") {
    const rawText = await response.text().catch(() => "");
    const trimmed = rawText.trim();
    if (!trimmed) return { json: null, rawText: "" };
    try {
      return { json: JSON.parse(trimmed) as unknown, rawText };
    } catch {
      return { json: null, rawText };
    }
  }
  if (typeof response.json === "function") {
    const json = await response.json().catch(() => null);
    return { json, rawText: "" };
  }
  return { json: null, rawText: "" };
}

export async function extractResponseErrorMessage(
  response: Response,
  fallback: string,
): Promise<string> {
  const { json, rawText } = await readSafeJsonBody(response);
  return formatApiErrorDetail(json) ?? formatApiErrorDetail(rawText) ?? fallback;
}
