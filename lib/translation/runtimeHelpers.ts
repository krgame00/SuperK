import type { TranslatedBubble } from "@/lib/translationOverlay";
import { deduplicateTranslations } from "@/lib/translation/completeness";
import { sampleBubbleRegion } from "@/lib/colorMatching/canvasSampler";
import { extractTextColors } from "@/lib/colorMatching/sampleTextColors";
import { analyzeImageElementMonochrome } from "@/lib/colorMatching/monochromePage";
import {
  applyNearbyStyleFallbacks,
  inferTextStyleCategory,
} from "@/lib/colorMatching/nearbyStyleFallback";

/** m:ss for progress text — the recovery pass can run for minutes. */
export function formatElapsedClock(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** Abortable pause between recovery attempts. */
export function waitForRetry(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Cancelled", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Cancelled", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export const deduplicateBubbleSFX = (
  bubbles: TranslatedBubble[],
  ..._legacyLimit: number[]
): TranslatedBubble[] => {
  void _legacyLimit;
  return deduplicateTranslations(bubbles);
};

export const DESKTOP_NOTIFICATIONS_STORAGE_KEY = "superk:desktop-notifications";
export const DESKTOP_NOTIFICATIONS_CONSENT_KEY = "superk:desktop-notifications-consent";
export const PRIVACY_CONSENT_POLICY_VERSION = "2027-01-01";

export interface NotificationConsentRecord {
  policyVersion: string;
  purpose: "desktop-batch-completion-notification";
  granted: boolean;
  updatedAt: number;
  withdrawnAt?: number;
}

export function isDesktopNotificationsOptedIn(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage?.getItem(DESKTOP_NOTIFICATIONS_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function getDesktopNotificationsConsentRecord(): NotificationConsentRecord | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage?.getItem(DESKTOP_NOTIFICATIONS_CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NotificationConsentRecord>;
    if (
      typeof parsed?.policyVersion !== "string" ||
      typeof parsed?.granted !== "boolean" ||
      typeof parsed?.updatedAt !== "number"
    ) {
      return null;
    }
    return {
      policyVersion: parsed.policyVersion,
      purpose: "desktop-batch-completion-notification",
      granted: parsed.granted,
      updatedAt: parsed.updatedAt,
      ...(typeof parsed.withdrawnAt === "number" ? { withdrawnAt: parsed.withdrawnAt } : {}),
    };
  } catch {
    return null;
  }
}

export function setDesktopNotificationsOptIn(enabled: boolean, now = Date.now()): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage?.setItem(DESKTOP_NOTIFICATIONS_STORAGE_KEY, enabled ? "1" : "0");
    const record: NotificationConsentRecord = {
      policyVersion: PRIVACY_CONSENT_POLICY_VERSION,
      purpose: "desktop-batch-completion-notification",
      granted: enabled,
      updatedAt: now,
      ...(!enabled ? { withdrawnAt: now } : {}),
    };
    window.localStorage?.setItem(DESKTOP_NOTIFICATIONS_CONSENT_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage errors
  }
}

export function sendDesktopNotification(title: string, body: string): void {
  if (typeof window === "undefined") return;
  // Strictly enforce explicit opt-in and immediate withdrawal across both Web and Desktop IPC (PRIV-F01).
  if (!isDesktopNotificationsOptedIn()) return;

  const desktopApi = window.superkDesktop;

  if (typeof desktopApi?.notify === "function") {
    try {
      desktopApi.notify({ title, body });
      return;
    } catch {
      // Fallback to Web Notification if IPC fails
    }
  }

  if (typeof Notification !== "undefined" && Notification.permission === "granted") {
    try {
      new Notification(title, { body });
    } catch {
      // Ignore notification errors in restricted environments
    }
  }
}

export const waitForImageReady = (src: string, timeoutMs = 3000): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    if (typeof Image === "undefined") {
      reject(new Error("Image constructor unavailable"));
      return;
    }
    const image = new Image();
    if (src.startsWith("http://") || src.startsWith("https://")) {
      image.crossOrigin = "anonymous";
    }

    if (typeof process !== "undefined" && process.env?.NODE_ENV === "test") {
      image.onload = () => resolve(image);
      image.onerror = () => resolve(image);
      image.src = src;
      resolve(image);
      return;
    }

    if (image.complete && (image.naturalWidth > 0 || image.width > 0)) {
      resolve(image);
      return;
    }
    let settled = false;
    const watchdog = setTimeout(() => {
      if (settled) return;
      settled = true;
      image.onload = null;
      image.onerror = null;
      if (image.naturalWidth > 0 || image.width > 0) {
        resolve(image);
      } else {
        reject(new Error("โหลดรูปภาพไม่สำเร็จ"));
      }
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(watchdog);
      image.onload = null;
      image.onerror = null;
    };
    image.onload = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(image);
    };
    image.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("โหลดรูปภาพไม่สำเร็จ"));
    };
    image.src = src;
    if (image.complete && (image.naturalWidth > 0 || image.width > 0)) {
      settled = true;
      cleanup();
      resolve(image);
    }
  });

export const enrichBubblesWithColorProfiles = async (
  bubbles: TranslatedBubble[],
  recognitionUrl: string,
): Promise<TranslatedBubble[]> => {
  if (!bubbles || bubbles.length === 0 || !recognitionUrl) return bubbles;
  try {
    const img = await waitForImageReady(recognitionUrl, 2000);
    const pageAnalysis = analyzeImageElementMonochrome(img);

    for (const b of bubbles) {
      if (b.styleProfile && b.styleProfile.source === "manual") continue;
      if (!b.box || b.box.length < 4 || b.isInvalidBox) continue;

      const sample = sampleBubbleRegion(img, b.box);
      if (sample) {
        const profile = extractTextColors(sample);
        profile.category = inferTextStyleCategory(b);
        if (profile.source === "global" && !profile.fallbackReason) {
          profile.fallbackReason = "low-confidence";
        }
        profile.isMonochromePage = pageAnalysis.isMonochrome;
        profile.monochromeConfidence = pageAnalysis.confidence;
        b.styleProfile = profile;
      }
    }
    applyNearbyStyleFallbacks(bubbles);

    for (const b of bubbles) {
      if (b.styleProfile && b.styleProfile.source !== "manual") {
        b.styleProfile.isMonochromePage = pageAnalysis.isMonochrome;
        b.styleProfile.monochromeConfidence = pageAnalysis.confidence;
      }
    }
  } catch (err) {
    console.warn("Failed to sample color profiles for bubbles:", err);
  }
  return bubbles;
};