// Shared redaction and safe serialization helpers for clientLogger and serverLogger.

const SENSITIVE_KEY_RE =
  /(?:api[_-]?key|authorization|cookie|secret|password|passwd|bearer|token$|x-goog-api-key|x-superk-(?:cleaner-secret|access-token|pairing-token))/i;
const INLINE_GOOGLE_KEY_RE = /\bAIza[0-9A-Za-z_-]{20,}\b/g;
const INLINE_OPENAI_KEY_RE = /\bsk-[A-Za-z0-9_-]{20,}\b/g;
const INLINE_NVIDIA_KEY_RE = /\bnvapi-[A-Za-z0-9_-]{12,}\b/g;
const INLINE_GROQ_KEY_RE = /\bgsk_[A-Za-z0-9_-]{12,}\b/g;
const INLINE_BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const INLINE_BASIC_RE = /\bBasic\s+[A-Za-z0-9+/=]{6,}/gi;
const INLINE_EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const INLINE_WIN_USER_PATH_RE = /\b([A-Za-z]:\\Users\\)[^\\/\s"'<>|]+/gi;
const INLINE_POSIX_USER_PATH_RE = /(\/(?:Users|home)\/)[^/\s"'<>|]+/g;
const INLINE_URL_SECRET_QUERY_RE =
  /([?&](?:token|access_token|api_key|key|secret|sig|signature|session|auth|password|passwd)=)[^&\s"'<>]+/gi;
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
    .replace(INLINE_BASIC_RE, "Basic [REDACTED]")
    .replace(INLINE_URL_SECRET_QUERY_RE, "$1[REDACTED]")
    .replace(INLINE_EMAIL_RE, "[REDACTED_EMAIL]")
    .replace(INLINE_WIN_USER_PATH_RE, "$1[REDACTED_USER]")
    .replace(INLINE_POSIX_USER_PATH_RE, "$1[REDACTED_USER]");
  if (typeof process !== "undefined" && process.env) {
    for (const envName of [
      "SUPERK_CLEANER_SECRET",
      "SUPERK_ACCESS_PASSWORD",
      "SUPERK_PAIRING_TOKEN",
    ] as const) {
      const secretVal = process.env[envName]?.trim();
      if (secretVal && secretVal.length >= 8 && cleaned.includes(secretVal)) {
        cleaned = cleaned.replaceAll(secretVal, "[REDACTED_SECRET]");
      }
    }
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
