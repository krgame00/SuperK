"use client";

import { useState, type ReactElement } from "react";
import { AlertTriangle, Loader2, Power, ScrollText } from "lucide-react";

export interface SettingsShutdownCardProps {
  onClose: () => void;
  onOpenLogs?: () => void;
  onShutdownComplete: () => void;
}

export function SettingsShutdownCard({
  onClose,
  onOpenLogs,
  onShutdownComplete,
}: SettingsShutdownCardProps): ReactElement {
  const [isConfirmingShutdown, setIsConfirmingShutdown] = useState(false);
  const [isShuttingDown, setIsShuttingDown] = useState(false);
  const [shutdownError, setShutdownError] = useState<string | null>(null);

  const handleShutdownSystem = async () => {
    setIsShuttingDown(true);
    setShutdownError(null);
    try {
      const res = await fetch("/api/system/shutdown", {
        method: "POST",
        headers: { "x-superk-shutdown": "1" },
      });
      if (res.ok) {
        onShutdownComplete();
        return;
      }
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      setShutdownError(
        res.status === 403
          ? "ไม่สามารถสั่งปิดระบบได้ในโหมด Cloud หรือจาก origin นี้"
          : body?.error || `ปิดระบบไม่สำเร็จ (HTTP ${res.status})`,
      );
      setIsShuttingDown(false);
    } catch {
      setShutdownError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อสั่งปิดระบบได้");
      setIsShuttingDown(false);
    }
  };

  return (
    <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-3 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Power className="w-4 h-4 text-red-400" />
          <span className="text-xs font-semibold text-red-400">
            จัดการระบบและการปิดโปรแกรม (System Shutdown)
          </span>
        </div>
        <span className="text-[10px] bg-red-500/20 text-red-300 px-2 py-0.5 rounded-full font-medium">
          คืน RAM & CPU
        </span>
      </div>

      <p className="text-[11px] text-muted leading-relaxed">
        เมื่อใช้งานเสร็จแล้ว สามารถสั่งปิดการทำงานของ Background Service (Python OCR และ Next.js) ทั้งหมดได้ทันทีเพื่อประหยัดทรัพยากรเครื่อง
      </p>

      {shutdownError && (
        <p
          role="alert"
          className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[11px] text-red-300"
        >
          {shutdownError}
        </p>
      )}

      {isConfirmingShutdown ? (
        <div className="rounded-lg bg-surface border border-red-500/40 p-3 space-y-2.5 animate-in fade-in duration-150">
          <div className="flex items-start gap-2 text-xs text-foreground">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>ยืนยันที่จะปิดการทำงานของระบบ SuperK ทั้งหมดใช่หรือไม่?</span>
          </div>
          <div className="flex items-center gap-2 justify-end">
            <button
              type="button"
              disabled={isShuttingDown}
              onClick={() => setIsConfirmingShutdown(false)}
              className="rounded px-3 py-1.5 text-xs text-muted hover:text-foreground hover:bg-surface-hover transition-colors cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={isShuttingDown}
              onClick={handleShutdownSystem}
              className="rounded bg-red-500 hover:bg-red-600 text-white font-semibold px-3 py-1.5 text-xs transition-colors flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              {isShuttingDown ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>กำลังปิดระบบ...</span>
                </>
              ) : (
                <>
                  <Power className="w-3.5 h-3.5" />
                  <span>ยืนยันปิดระบบ</span>
                </>
              )}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {onOpenLogs && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenLogs();
              }}
              className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-surface-hover hover:bg-surface-active text-foreground border border-border text-xs font-semibold transition-all cursor-pointer"
            >
              <ScrollText className="w-4 h-4 text-primary" />
              <span>ดูบันทึกข้อผิดพลาดและสถานะระบบ (System Logs)</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsConfirmingShutdown(true)}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-400 border border-red-500/30 text-xs font-semibold transition-all cursor-pointer"
          >
            <Power className="w-4 h-4" />
            <span>ปิดระบบ SuperK ทั้งหมด (Shutdown)</span>
          </button>
        </div>
      )}
    </div>
  );
}
