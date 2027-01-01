// Shared redaction and safe serialization helpers for clientLogger and serverLogger.

const SENSITIVE_KEY_RE =
  /(?:api[_-]?key|authorization|cookie|secret|password|passwd|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|(?:^|[_-])token$|bearer|x-goog-api-key|x-superk-(?:cleaner-secret|access-token|pairing-token))/i;
const INLINE_GOOGLE_KEY_RE = /\bAIza[0-9A-Za-z_-]{20,}\b/g;
const INLINE_OPENAI_KEY_RE = /\bsk-[A-Za-z0-9_-]{20,}\b/g;
const INLINE_NVIDIA_KEY_RE = /\bnvapi-[A-Za-z0-9_-]{12,}\b/g;
const INLINE_GROQ_KEY_RE = /\bgsk_[A-Za-z0-9_-]{12,}\b/g;
const INLINE_BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const INLINE_BASIC_RE = /\bBasic\s+[A-Za-z0-9+/=]{6,}/gi;
const BASE64_FIELD_KEY_RE = /(?:imageBase64|base64|dataUrl|cleanDataUrl|maskDataUrl)/i;
const MAX_STRING_LEN = 4000;

export function redactLogText(text: string): string {
  if (!text) return text;
  let cleaned = text
    .replace(INLINE_GOOGLE_KEY_RE, "[REDACTED_API_KEY]")
    .replace(INLINE_OPENAI_KEY_RE, "[REDACTED_API_KEY]")
    .replace(INLINE_NVIDIA_KEY_RE, "[REDACTED_API_KEY]")
    .replace(INLINE_GROQ_KEY_RE, "[REDACTED_API_KEY]")
    .replace(INLINE_BEARER_RE, "Bearer [REDACTED]")
    .replace(INLINE_BASIC_RE, "Basic [REDACTED]");
  const cleanerSecret =
    typeof process !== "undefined" ? process.env.SUPERK_CLEANER_SECRET?.trim() : undefined;
  if (cleanerSecret && cleanerSecret.length >= 8 && cleaned.includes(cleanerSecret)) {
    cleaned = cleaned.replaceAll(cleanerSecret, "[REDACTED_SECRET]");
  }
  if (cleaned.startsWith("data:image/") && cleaned.includes(";base64,") && cleaned.length > 200) {
    return `[Truncated data URL (${cleaned.length} chars)]`;
  }
  if (cleaned.length > MAX_STRING_LEN) {
    cleaned = `${cleaned.slice(0, MAX_STRING_LEN)}...[truncated ${cleaned.length - MAX_STRING_LEN} chars]`;
  }
  return cleaned;
}

export function safeSerializeLogValue(val: unknown): unknown {
  if (val === undefined || val === null) return val;
  if (typeof val === "string") return redactLogText(val);
  if (typeof val === "bigint") return val.toString();

  try {
    const seen = new WeakSet<object>();
    const serialized = JSON.stringify(val, (key, value) => {
      if (key && SENSITIVE_KEY_RE.test(key)) {
        return "[REDACTED]";
      }
      if (typeof value === "bigint") {
        return value.toString();
      }
      if (typeof value === "string") {
        if (key && BASE64_FIELD_KEY_RE.test(key) && value.length > 160) {
          return `[Truncated ${key} (${value.length} chars)]`;
        }
        return redactLogText(value);
      }
      if (value instanceof Error) {
        return {
          name: value.name,
          message: redactLogText(value.message),
          stack: value.stack ? redactLogText(value.stack) : undefined,
        };
      }
      if (typeof value === "object" && value !== null) {
        if (seen.has(value)) return "[Circular]";
        seen.add(value);
      }
      return value;
    });
    return serialized === undefined ? undefined : JSON.parse(serialized);
  } catch {
    return redactLogText(String(val));
  }
}
