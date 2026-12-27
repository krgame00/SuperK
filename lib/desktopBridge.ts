import { isTauriDesktop, restartDesktopOcrService } from "@/lib/desktop/tauriBridge";

export type CleanerRecoveryPhase =
  | "checking"
  | "restarting"
  | "verifying"
  | "recovered"
  | "failed";

export interface CleanerRecoveryResult {
  status: "recovered" | "failed";
  restarted: boolean;
  message?: string;
}

export interface SuperKDesktopBridge {
  isDesktop?: boolean;
  recoverCleaner: () => Promise<CleanerRecoveryResult>;
  onCleanerRecoveryStatus?: (
    listener: (payload: { status: CleanerRecoveryPhase; message?: string }) => void,
  ) => () => void;
  notify?: (payload: unknown) => void;
  pickExportDirectory?: () => Promise<string | null>;
  saveExportFile?: (payload: {
    dirPath: string;
    filename: string;
    buffer: ArrayBuffer;
  }) => Promise<{
    success: boolean;
    savedName: string;
    fullPath: string;
  }>;
  openExportDirectory?: (dirPath: string) => Promise<string>;
}

declare global {
  interface Window {
    superkDesktop?: SuperKDesktopBridge;
  }
}

export async function recoverDesktopCleaner(
  onStatus?: (status: CleanerRecoveryPhase, message?: string) => void,
): Promise<CleanerRecoveryResult> {
  if (typeof window === "undefined" || !window.superkDesktop?.recoverCleaner) {
    if (typeof window !== "undefined" && isTauriDesktop()) {
      onStatus?.("restarting", "กำลังเริ่ม Cleaner service ใหม่...");
      const outcome = await restartDesktopOcrService();
      if (outcome.ok) {
        const result: CleanerRecoveryResult = {
          status: "recovered",
          restarted: true,
          message: outcome.message,
        };
        onStatus?.("recovered", result.message);
        return result;
      }
      const result: CleanerRecoveryResult = {
        status: "failed",
        restarted: false,
        message: outcome.message || "เริ่ม Cleaner service ใหม่ไม่สำเร็จ",
      };
      onStatus?.("failed", result.message);
      return result;
    }
    const result: CleanerRecoveryResult = {
      status: "failed",
      restarted: false,
      message:
        "โหมดเว็บไม่สามารถเริ่ม Cleaner ใหม่อัตโนมัติได้ กรุณาเปิด Cleaner service แล้วลองอีกครั้ง",
    };
    onStatus?.("failed", result.message);
    return result;
  }

  const unsubscribe = window.superkDesktop.onCleanerRecoveryStatus?.((payload) => {
    onStatus?.(payload.status, payload.message);
  });

  try {
    return await window.superkDesktop.recoverCleaner();
  } finally {
    unsubscribe?.();
  }
}
