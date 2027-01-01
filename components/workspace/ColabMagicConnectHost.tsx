"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactElement } from "react";
import { Cloud, Loader2, ShieldCheck, X } from "lucide-react";
import {
  clearCleanerMagicConnectHashFromLocation,
  loadRemoteCleanerConfig,
  parseCleanerMagicConnectHash,
  probeCleanerStatus,
  saveRemoteCleanerConfig,
  type RemoteCleanerConfig,
} from "@/lib/cleaning/cleanerEndpoint";

export function ColabMagicConnectHost(): ReactElement | null {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const startupCheckedRef = useRef(false);
  const [pendingConfig, setPendingConfig] = useState<RemoteCleanerConfig | null>(() =>
    typeof window !== "undefined" ? parseCleanerMagicConnectHash(window.location.hash) : null,
  );
  const initialMagicLinkRef = useRef(pendingConfig !== null);
  const [isConnecting, setIsConnecting] = useState(false);

  const inspectHash = useCallback((): boolean => {
    if (typeof window === "undefined") return false;
    const parsed = parseCleanerMagicConnectHash(window.location.hash);
    if (!parsed) return false;
    clearCleanerMagicConnectHashFromLocation();
    setPendingConfig(parsed);
    return true;
  }, []);

  useEffect(() => {
    const foundMagicLink =
      typeof window !== "undefined" &&
      Boolean(parseCleanerMagicConnectHash(window.location.hash));
    if (foundMagicLink) {
      clearCleanerMagicConnectHashFromLocation();
    }
    const onHashChange = () => {
      inspectHash();
    };
    window.addEventListener("hashchange", onHashChange);

    // Perform a single silent startup status check only if a Remote/Colab URL is already saved.
    if (!initialMagicLinkRef.current && !foundMagicLink && !startupCheckedRef.current) {
      startupCheckedRef.current = true;
      const saved = loadRemoteCleanerConfig();
      if (saved.url) {
        const controller = new AbortController();
        void probeCleanerStatus(saved, controller.signal)
          .then(async (res) => {
            if (controller.signal.aborted) return;
            const toast = (await import("react-hot-toast")).default;
            if (controller.signal.aborted) return;
            if (res.ok) {
              const device = res.torchCuda
                ? "GPU (CUDA)"
                : res.gpuAvailable
                  ? "GPU"
                  : "CPU";
              toast.success(`Remote / Colab Cleaner พร้อมใช้งาน · ${device}`, {
                id: "superk-remote-cleaner-startup",
                duration: 3500,
              });
            } else if (res.status === 503 || res.status === 530 || res.status === 502) {
              toast(
                saved.autoFallback
                  ? "Colab Cleaner ปิดอยู่ (ระบบจะสลับกลับเซิร์ฟเวอร์หลักอัตโนมัติ)"
                  : "Remote / Colab Cleaner ยังไม่ได้เปิด — รัน Colab หรือเปิด Auto-Fallback ใน Settings",
                {
                  id: "superk-remote-cleaner-startup",
                  duration: 4500,
                },
              );
            }
          })
          .catch(() => {
            // Aborted or unavailable during unmount.
          });
        return () => {
          controller.abort();
          window.removeEventListener("hashchange", onHashChange);
        };
      }
    }

    return () => {
      window.removeEventListener("hashchange", onHashChange);
    };
  }, [inspectHash]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (pendingConfig) {
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
    } else if (dialog.open) {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    }
  }, [pendingConfig]);

  const handleClose = () => {
    if (isConnecting) return;
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = "";
    }
    setPendingConfig(null);
  };

  const handleConfirmConnect = async () => {
    if (!pendingConfig || isConnecting) return;
    setIsConnecting(true);
    const toast = (await import("react-hot-toast")).default;
    try {
      const saved = saveRemoteCleanerConfig({
        url: pendingConfig.url,
        secret: pendingConfig.secret,
      });
      const result = await probeCleanerStatus(saved);
      if (result.ok) {
        const device = result.torchCuda
          ? "GPU (CUDA)"
          : result.gpuAvailable
            ? "GPU"
            : "CPU";
        toast.success(`เชื่อมต่อ Google Colab สำเร็จ · ${device} (${result.latencyMs} ms)`, {
          duration: 4500,
        });
      } else {
        toast.error(`บันทึก URL แล้ว แต่ยังเชื่อมต่อไม่ได้: ${result.message}`, {
          duration: 5500,
        });
      }
      setPendingConfig(null);
    } catch {
      toast.error("ไม่สามารถเชื่อมต่อ Remote / Colab Cleaner ได้");
    } finally {
      setIsConnecting(false);
    }
  };

  if (!pendingConfig) return null;

  let displayHost = pendingConfig.url;
  try {
    displayHost = new URL(pendingConfig.url).host;
  } catch {
    // Keep raw normalized URL fallback.
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={handleClose}
      onCancel={(event) => {
        if (isConnecting) event.preventDefault();
      }}
      className="fixed inset-0 m-auto w-[min(92vw,26rem)] rounded-2xl border border-surface-hover bg-surface p-5 text-foreground shadow-2xl"
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
            <Cloud className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h1 id={titleId} className="text-sm font-semibold text-foreground">
              เชื่อมต่อ Google Colab GPU Cleaner
            </h1>
            <p className="text-[11px] text-muted">
              พบลิงก์เชื่อมต่ออัตโนมัติจาก Colab Notebook
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="ปิดหน้าต่างเชื่อมต่อ Colab"
          disabled={isConnecting}
          onClick={handleClose}
          className="rounded-md p-1 text-muted transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-2 rounded-xl border border-border/80 bg-background/70 p-3 text-xs">
        <div>
          <span className="block text-[10px] font-medium text-muted">ปลายทาง (Cleaner Host)</span>
          <span className="mt-0.5 block break-all font-mono text-foreground">{pendingConfig.url}</span>
          <span className="mt-0.5 block text-[10px] text-muted">โดเมน: {displayHost}</span>
        </div>
        <div className="flex items-center gap-1.5 border-t border-border/60 pt-2 text-[11px] text-muted">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
          <span>
            {pendingConfig.secret
              ? "แนบ Cleaner Secret มาด้วยแล้ว (ลบออกจากแถบ URL อัตโนมัติ)"
              : "ไม่ได้แนบ Cleaner Secret (ใช้เฉพาะเซิร์ฟเวอร์ที่ไม่ล็อกรหัสลับ)"}
          </span>
        </div>
      </div>

      <p className="mt-2.5 text-[11px] leading-relaxed text-muted">
        ยืนยันเฉพาะเมื่อคุณเป็นคนกดลิงก์นี้จาก Google Colab ของตัวเองเท่านั้น ระบบจะบันทึกและทดสอบการเชื่อมต่อทันที
      </p>

      <div className="mt-4 flex items-center justify-end gap-2">
        <button
          type="button"
          disabled={isConnecting}
          onClick={handleClose}
          className="rounded-lg border border-surface-hover bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
        >
          ยกเลิก
        </button>
        <button
          type="button"
          autoFocus
          disabled={isConnecting}
          onClick={() => void handleConfirmConnect()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-content transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-wait disabled:opacity-60"
        >
          {isConnecting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
          <span>{isConnecting ? "กำลังเชื่อมต่อ..." : "เชื่อมต่อและทดสอบเลย"}</span>
        </button>
      </div>
    </dialog>
  );
}
