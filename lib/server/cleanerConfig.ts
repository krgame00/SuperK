export const DEFAULT_CLEANER_URL = "http://127.0.0.1:8765";
export const CLEANER_SECRET_HEADER = "x-superk-cleaner-secret";

/**
 * Single server-side source of truth for the default OCR / cleaning service base URL.
 * Checks `SUPERK_CLEANER_URL` first, then legacy `OCR_SERVICE_URL`, then loopback `:8765`.
 */
export function resolveDefaultCleanerUrl(): string {
  const raw =
    process.env.SUPERK_CLEANER_URL?.trim() ||
    process.env.OCR_SERVICE_URL?.trim() ||
    DEFAULT_CLEANER_URL;
  return raw.replace(/\/+$/, "");
}

/**
 * Returns the configured server-to-sidecar cleaner secret header map when present.
 * Never forward this header to user-supplied override URLs.
 */
export function getServerCleanerSecretHeaders(): Record<string, string> {
  const secret = process.env.SUPERK_CLEANER_SECRET?.trim();
  return secret ? { [CLEANER_SECRET_HEADER]: secret } : {};
}
