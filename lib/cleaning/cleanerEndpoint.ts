export const SUPERK_REMOTE_CLEANER_URL_KEY = "superk:remote-cleaner-url";
export const SUPERK_REMOTE_CLEANER_SECRET_KEY = "superk:remote-cleaner-secret";
export const SUPERK_REMOTE_CLEANER_FALLBACK_KEY = "superk:remote-cleaner-auto-fallback";
export const REMOTE_CLEANER_CHANGE_EVENT = "superk:remote-cleaner-change";
export const REMOTE_CLEANER_URL_HEADER = "x-superk-cleaner-url";
export const REMOTE_CLEANER_SECRET_HEADER = "x-superk-cleaner-secret";
export const REMOTE_CLEANER_FALLBACK_HEADER = "x-superk-cleaner-fallback";
export const REMOTE_CLEANER_FALLBACK_USED_HEADER = "x-superk-cleaner-fallback-used";
export const MAGIC_CONNECT_HASH_PREFIX = "superk-cleaner=";
export const COLAB_OCR_NOTEBOOK_URL =
  "https://colab.research.google.com/github/krgame00/SuperK/blob/main/notebooks/SuperK_Colab_OCR.ipynb";

const MAX_MAGIC_CONNECT_HASH_LENGTH = 4096;

export interface RemoteCleanerConfig {
  url: string;
  secret: string;
  autoFallback?: boolean;
}

export type CleanerProbeResult =
  | {
      ok: true;
      latencyMs: number;
      loaded: boolean;
      gpuAvailable: boolean;
      torchCuda: boolean;
      ortProviders: string[];
      targetLabel: "remote" | "default";
      fallbackUsed?: boolean;
    }
  | {
      ok: false;
      status: number;
      code?: string;
      message: string;
    };

function notifyRemoteCleanerChange(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(REMOTE_CLEANER_CHANGE_EVENT));
  } catch {
    // Ignore non-DOM or custom-event errors.
  }
}

/**
 * Normalizes a user-entered cleaner URL (e.g. Cloudflare Tunnel, ngrok, Modal, or localhost).
 * Returns null if invalid, non-http(s), contains embedded credentials, or has query/hash.
 */
export function normalizeCleanerEndpointUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return null;
  }
  if (!parsed.hostname) {
    return null;
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${cleanPath}`;
}

export function loadRemoteCleanerConfig(): RemoteCleanerConfig {
  if (typeof localStorage === "undefined") {
    return { url: "", secret: "", autoFallback: false };
  }
  try {
    const rawUrl = localStorage.getItem(SUPERK_REMOTE_CLEANER_URL_KEY) ?? "";
    const url = normalizeCleanerEndpointUrl(rawUrl) ?? "";
    const secret = (localStorage.getItem(SUPERK_REMOTE_CLEANER_SECRET_KEY) ?? "").trim();
    const autoFallback = localStorage.getItem(SUPERK_REMOTE_CLEANER_FALLBACK_KEY) === "1";
    return { url, secret, autoFallback };
  } catch {
    return { url: "", secret: "", autoFallback: false };
  }
}

export function saveRemoteCleanerConfig(config: RemoteCleanerConfig): RemoteCleanerConfig {
  const normalizedUrl = normalizeCleanerEndpointUrl(config.url) ?? "";
  const trimmedSecret = normalizedUrl ? config.secret.trim() : "";
  const existingFallback =
    typeof localStorage !== "undefined"
      ? (() => {
          try {
            return localStorage.getItem(SUPERK_REMOTE_CLEANER_FALLBACK_KEY) === "1";
          } catch {
            return false;
          }
        })()
      : false;
  const autoFallback =
    typeof config.autoFallback === "boolean" ? config.autoFallback : existingFallback;

  if (typeof localStorage !== "undefined") {
    try {
      if (normalizedUrl) {
        localStorage.setItem(SUPERK_REMOTE_CLEANER_URL_KEY, normalizedUrl);
      } else {
        localStorage.removeItem(SUPERK_REMOTE_CLEANER_URL_KEY);
      }
      if (trimmedSecret) {
        localStorage.setItem(SUPERK_REMOTE_CLEANER_SECRET_KEY, trimmedSecret);
      } else {
        localStorage.removeItem(SUPERK_REMOTE_CLEANER_SECRET_KEY);
      }
      if (autoFallback) {
        localStorage.setItem(SUPERK_REMOTE_CLEANER_FALLBACK_KEY, "1");
      } else {
        localStorage.removeItem(SUPERK_REMOTE_CLEANER_FALLBACK_KEY);
      }
    } catch {
      // Ignore storage quota or private-mode errors.
    }
  }
  notifyRemoteCleanerChange();
  return { url: normalizedUrl, secret: trimmedSecret, autoFallback };
}

export function saveRemoteCleanerAutoFallback(enabled: boolean): void {
  if (typeof localStorage !== "undefined") {
    try {
      if (enabled) {
        localStorage.setItem(SUPERK_REMOTE_CLEANER_FALLBACK_KEY, "1");
      } else {
        localStorage.removeItem(SUPERK_REMOTE_CLEANER_FALLBACK_KEY);
      }
    } catch {
      // Ignore storage errors.
    }
  }
  notifyRemoteCleanerChange();
}

export function clearRemoteCleanerConfig(): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(SUPERK_REMOTE_CLEANER_URL_KEY);
    localStorage.removeItem(SUPERK_REMOTE_CLEANER_SECRET_KEY);
    localStorage.removeItem(SUPERK_REMOTE_CLEANER_FALLBACK_KEY);
  } catch {
    // Ignore storage errors.
  }
  notifyRemoteCleanerChange();
}

function decodeBase64UrlUtf8(encoded: string): string | null {
  if (!encoded || encoded.length > MAX_MAGIC_CONNECT_HASH_LENGTH) return null;
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(encoded)) return null;
  const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(padLen);
  try {
    if (typeof atob === "function") {
      const binary = atob(padded);
      const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
      return new TextDecoder().decode(bytes);
    }
    return Buffer.from(padded, "base64").toString("utf8");
  } catch {
    return null;
  }
}

function encodeBase64UrlUtf8(text: string): string {
  let base64: string;
  if (typeof btoa === "function") {
    const bytes = new TextEncoder().encode(text);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    base64 = btoa(binary);
  } else {
    base64 = Buffer.from(text, "utf8").toString("base64");
  }
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Encodes a Remote/Colab cleaner config into a `#superk-cleaner=<base64url>` hash fragment. */
export function encodeCleanerMagicConnectHash(config: RemoteCleanerConfig): string {
  const normalizedUrl = normalizeCleanerEndpointUrl(config.url);
  if (!normalizedUrl) {
    throw new Error("Cannot encode invalid cleaner URL.");
  }
  const payload = JSON.stringify({
    v: 1,
    u: normalizedUrl,
    ...(config.secret.trim() ? { s: config.secret.trim() } : {}),
  });
  return `#${MAGIC_CONNECT_HASH_PREFIX}${encodeBase64UrlUtf8(payload)}`;
}

/**
 * Parses a `#superk-cleaner=<base64url>` Magic Connect Link fragment emitted by Colab Cell 4.
 * Hash fragments are never transmitted to HTTP servers or reverse-proxy logs.
 */
export function parseCleanerMagicConnectHash(rawHash: string): RemoteCleanerConfig | null {
  if (typeof rawHash !== "string" || !rawHash) return null;
  const stripped = rawHash.startsWith("#") ? rawHash.slice(1) : rawHash;
  if (!stripped.startsWith(MAGIC_CONNECT_HASH_PREFIX)) return null;
  const encoded = stripped.slice(MAGIC_CONNECT_HASH_PREFIX.length).trim();
  const decoded = decodeBase64UrlUtf8(encoded);
  if (!decoded) return null;
  try {
    const parsed = JSON.parse(decoded) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    if (parsed.v !== undefined && parsed.v !== 1) return null;
    const rawUrl = typeof parsed.u === "string" ? parsed.u : "";
    const url = normalizeCleanerEndpointUrl(rawUrl);
    if (!url) return null;
    const secret = typeof parsed.s === "string" ? parsed.s.trim() : "";
    return { url, secret };
  } catch {
    return null;
  }
}

/** Removes `#superk-cleaner=...` from the browser URL bar immediately after parsing. */
export function clearCleanerMagicConnectHashFromLocation(): void {
  if (typeof window === "undefined") return;
  try {
    const current = window.location.hash ?? "";
    if (!current.startsWith(`#${MAGIC_CONNECT_HASH_PREFIX}`)) return;
    const cleanUrl = `${window.location.pathname}${window.location.search}`;
    window.history.replaceState(null, "", cleanUrl);
  } catch {
    // Ignore history API errors in restricted contexts.
  }
}

/**
 * Attaches remote cleaner proxy headers when a custom remote/Colab cleaner URL is saved.
 * Returns `init` untouched when using the default local/env cleaner for zero overhead &
 * full compatibility with existing request mocks.
 */
export function withCleanerProxyHeaders(
  init?: RequestInit,
  override?: RemoteCleanerConfig,
): RequestInit {
  const config = override ?? loadRemoteCleanerConfig();
  if (!config.url) {
    return init ?? {};
  }
  const headers = new Headers(init?.headers);
  headers.set(REMOTE_CLEANER_URL_HEADER, config.url);
  if (config.secret) {
    headers.set(REMOTE_CLEANER_SECRET_HEADER, config.secret);
  }
  if (config.autoFallback === true) {
    headers.set(REMOTE_CLEANER_FALLBACK_HEADER, "1");
  }
  return { ...init, headers };
}

function errorMessageForProbeFailure(
  status: number,
  code?: string,
  detail?: string,
): string {
  if (status === 401) {
    return "Cleaner Secret ไม่ถูกต้อง (HTTP 401) กรุณาตรวจสอบรหัสลับจาก Colab/เซิร์ฟเวอร์";
  }
  if (status === 400) {
    if (code === "HTTPS_REQUIRED") {
      return "URL ภายนอกต้องขึ้นต้นด้วย https:// เท่านั้น (เช่น https://xxxx.trycloudflare.com)";
    }
    if (code === "BLOCKED_IP" || code === "CLOUD_MODE_DISABLED") {
      return "ไม่อนุญาตให้เชื่อมต่อกับ IP ภายในหรือ localhost ในโหมดนี้";
    }
    if (code === "DNS_RESOLUTION_FAILED") {
      return "ไม่พบโดเมนนี้ (DNS) กรุณาตรวจลิงก์ Tunnel อีกครั้ง";
    }
    return detail ? `URL ไม่ถูกต้อง: ${detail}` : "รูปแบบ URL ไม่ถูกต้อง (HTTP 400)";
  }
  if (status === 530 || status === 502) {
    return `Tunnel ของ Colab ปิดอยู่หรือหมดอายุแล้ว (HTTP ${status}) กรุณารัน Cell 4 บน Colab ใหม่`;
  }
  if (status === 503) {
    return "เชื่อมต่อเซิร์ฟเวอร์คลีนไม่ได้ (HTTP 503) ตรวจว่า Colab/OCR Service เปิดทำงานอยู่";
  }
  return detail || `เซิร์ฟเวอร์ตอบกลับสถานะ HTTP ${status}`;
}

export async function probeCleanerStatus(
  override?: RemoteCleanerConfig,
  signal?: AbortSignal,
): Promise<CleanerProbeResult> {
  const config = override ?? loadRemoteCleanerConfig();
  // Explicitly probe the requested endpoint directly (disable autoFallback during probe so the
  // user always sees the true online/offline status of their Remote/Colab endpoint).
  const probeConfig: RemoteCleanerConfig = {
    url: config.url,
    secret: config.secret,
    autoFallback: false,
  };
  const started = typeof performance !== "undefined" ? performance.now() : Date.now();
  try {
    const response = await fetch(
      "/api/clean/v1/models/status",
      withCleanerProxyHeaders(
        {
          method: "GET",
          cache: "no-store",
          ...(signal ? { signal } : {}),
        },
        probeConfig,
      ),
    );
    const ended = typeof performance !== "undefined" ? performance.now() : Date.now();
    const latencyMs = Math.max(1, Math.round(ended - started));
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;

    if (!response.ok) {
      const code = typeof body.code === "string" ? body.code : undefined;
      const detail = typeof body.detail === "string" ? body.detail : undefined;
      return {
        ok: false,
        status: response.status,
        code,
        message: errorMessageForProbeFailure(response.status, code, detail),
      };
    }

    const ortProviders = Array.isArray(body.ort_providers)
      ? body.ort_providers.filter((item): item is string => typeof item === "string")
      : [];
    const torchCuda = body.torch_cuda === true;
    const gpuAvailable =
      body.gpu_available === true ||
      torchCuda ||
      ortProviders.some((p) => p !== "CPUExecutionProvider");

    return {
      ok: true,
      latencyMs,
      loaded: body.loaded === true,
      gpuAvailable,
      torchCuda,
      ortProviders,
      targetLabel: config.url ? "remote" : "default",
      fallbackUsed: response.headers.get(REMOTE_CLEANER_FALLBACK_USED_HEADER) === "1",
    };
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === "AbortError")) {
      throw error;
    }
    return {
      ok: false,
      status: 0,
      message: "ไม่สามารถติดต่อ Proxy /api/clean ได้ กรุณาลองใหม่อีกครั้ง",
    };
  }
}
