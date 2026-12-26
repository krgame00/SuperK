export const SUPERK_REMOTE_CLEANER_URL_KEY = "superk:remote-cleaner-url";
export const SUPERK_REMOTE_CLEANER_SECRET_KEY = "superk:remote-cleaner-secret";
export const REMOTE_CLEANER_URL_HEADER = "x-superk-cleaner-url";
export const REMOTE_CLEANER_SECRET_HEADER = "x-superk-cleaner-secret";
export const COLAB_OCR_NOTEBOOK_URL =
  "https://colab.research.google.com/github/krgame00/SuperK/blob/main/notebooks/SuperK_Colab_OCR.ipynb";

export interface RemoteCleanerConfig {
  url: string;
  secret: string;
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
    }
  | {
      ok: false;
      status: number;
      code?: string;
      message: string;
    };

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
    return { url: "", secret: "" };
  }
  try {
    const rawUrl = localStorage.getItem(SUPERK_REMOTE_CLEANER_URL_KEY) ?? "";
    const url = normalizeCleanerEndpointUrl(rawUrl) ?? "";
    const secret = (localStorage.getItem(SUPERK_REMOTE_CLEANER_SECRET_KEY) ?? "").trim();
    return { url, secret };
  } catch {
    return { url: "", secret: "" };
  }
}

export function saveRemoteCleanerConfig(config: RemoteCleanerConfig): RemoteCleanerConfig {
  const normalizedUrl = normalizeCleanerEndpointUrl(config.url) ?? "";
  const trimmedSecret = normalizedUrl ? config.secret.trim() : "";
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
    } catch {
      // Ignore storage quota or private-mode errors.
    }
  }
  return { url: normalizedUrl, secret: trimmedSecret };
}

export function clearRemoteCleanerConfig(): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(SUPERK_REMOTE_CLEANER_URL_KEY);
    localStorage.removeItem(SUPERK_REMOTE_CLEANER_SECRET_KEY);
  } catch {
    // Ignore storage errors.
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
        config,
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
