"use client";

import { useEffect, useRef, useState, type ReactElement } from "react";
import {
  AlertTriangle,
  Download,
  Flame,
  Folder,
  Layers,
  Loader2,
  Power,
  ScrollText,
  Sparkles,
} from "lucide-react";
import { workspaceResourceManager } from "@/lib/lifecycle/workspaceResourceManager";
import {
  clearRememberedDirectory,
  getAskExportDirectory,
  getRememberedDirectoryName,
  isBraveBrowser,
  isDesktopMode,
  isDirectoryPickerSupported,
  openRememberedDesktopDirectory,
  pickAndRememberExportDirectory,
  setAskExportDirectory,
} from "@/lib/export/saveLocation";

export interface SettingsSystemAndExportSectionProps {
  isOpen: boolean;
  onClose: () => void;
  autoProceedOnReview: boolean;
  onAutoProceedOnReviewChange?: (enabled: boolean) => void;
  nsfwBypassMode: boolean;
  onNsfwBypassModeChange?: (enabled: boolean) => void;
  parallelPages: number;
  onParallelPagesChange?: (count: number) => void;
  onOpenLogs?: () => void;
  onShutdownComplete: () => void;
}

export function SettingsSystemAndExportSection({
  isOpen,
  onClose,
  autoProceedOnReview,
  onAutoProceedOnReviewChange,
  nsfwBypassMode,
  onNsfwBypassModeChange,
  parallelPages,
  onParallelPagesChange,
  onOpenLogs,
  onShutdownComplete,
}: SettingsSystemAndExportSectionProps): ReactElement {
  const [isPurging, setIsPurging] = useState(false);
  const [isPurgingOldCache, setIsPurgingOldCache] = useState(false);
  const isPurgingBrowserRef = useRef(false);
  const [memoryUsage, setMemoryUsage] = useState<{ usedMB: number; budgetMB: number } | null>(null);
  const [askExportDirectory, setAskExportDirectoryState] = useState(
    () => getAskExportDirectory(),
  );
  const [rememberedDirName, setRememberedDirName] = useState(
    () => getRememberedDirectoryName(),
  );
  const [isDirSupported, setIsDirSupported] = useState(
    () => isDirectoryPickerSupported(),
  );
  const [isBrave, setIsBrave] = useState(false);
  const [pairingToken, setPairingToken] = useState<string>("");
  const [isCopiedToken, setIsCopiedToken] = useState(false);
  const [isConfirmingShutdown, setIsConfirmingShutdown] = useState(false);
  const [isShuttingDown, setIsShuttingDown] = useState(false);

  // Live page-cache memory readout while the modal is open.
  useEffect(() => {
    if (!isOpen) {
      setMemoryUsage(null);
      return;
    }
    const read = () => {
      try {
        setMemoryUsage({
          usedMB: Math.round(workspaceResourceManager.getCurrentUsageMB()),
          budgetMB: Math.round(workspaceResourceManager.getBudgetMB()),
        });
      } catch {
        // Manager not ready yet — the next tick retries.
      }
    };
    read();
    const timer = window.setInterval(read, 2000);
    return () => window.clearInterval(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const refreshFrame = window.requestAnimationFrame(() => {
      setRememberedDirName(getRememberedDirectoryName());
      setAskExportDirectoryState(getAskExportDirectory());
      setIsDirSupported(isDirectoryPickerSupported());
    });
    void isBraveBrowser().then((brave) => {
      if (brave) setIsBrave(true);
    });
    void fetch("/api/extension/pair")
      .then((res) => res.json())
      .then((data) => {
        if (data.pairingToken) setPairingToken(data.pairingToken);
      })
      .catch(() => {});

    return () => {
      window.cancelAnimationFrame(refreshFrame);
    };
  }, [isOpen]);

  const handlePurgeServerCache = async () => {
    if (isPurging) return;
    setIsPurging(true);
    const toast = (await import("react-hot-toast")).default;
    try {
      const res = await fetch("/api/clean/v1/jobs/purge", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { deleted?: number };
      if (res.ok) {
        toast.success(`ล้างภาพค้างบนเซิร์ฟเวอร์แล้ว ${data.deleted ?? 0} งาน`);
      } else {
        toast.error("ล้างแคชเซิร์ฟเวอร์ไม่สำเร็จ (เซิร์ฟเวอร์คลีนอาจไม่ได้เปิด)");
      }
    } catch {
      toast.error("ล้างแคชเซิร์ฟเวอร์ไม่สำเร็จ (เซิร์ฟเวอร์คลีนอาจไม่ได้เปิด)");
    } finally {
      setIsPurging(false);
    }
  };

  const handlePurgeOldCache30Days = async () => {
    if (isPurgingOldCache) return;
    setIsPurgingOldCache(true);
    const toast = (await import("react-hot-toast")).default;
    try {
      const res = await fetch("/api/clean/v1/jobs/purge?days=30", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { deleted?: number };
      if (res.ok) {
        const count = data.deleted ?? 0;
        toast.success(
          count > 0
            ? `ล้างแคชเก่าเกิน 30 วัน (F:\\manga-cache) แล้ว ${count} งาน`
            : "ไม่พบแคชเก่าเกิน 30 วัน — พื้นที่สะอาดอยู่แล้ว",
        );
      } else {
        toast.error("ล้างแคชเก่าไม่สำเร็จ (เซิร์ฟเวอร์คลีนอาจไม่ได้เปิด)");
      }
    } catch {
      toast.error("ล้างแคชเก่าไม่สำเร็จ (เซิร์ฟเวอร์คลีนอาจไม่ได้เปิด)");
    } finally {
      setIsPurgingOldCache(false);
    }
  };

  const handlePurgeBrowserCache = async () => {
    if (isPurgingBrowserRef.current) return;
    isPurgingBrowserRef.current = true;
    const toast = (await import("react-hot-toast")).default;
    try {
      const { purgeOrphanAssets } = await import("@/lib/projectStore");
      const removed = await purgeOrphanAssets();
      toast.success(
        removed > 0
          ? `ลบภาพแปลที่ไม่ถูกใช้แล้ว ${removed} ไฟล์ในเบราว์เซอร์`
          : "ไม่พบไฟล์แคชที่ไม่ถูกใช้ — พื้นที่สะอาดอยู่แล้ว",
      );
    } catch {
      toast.error("ล้างแคชเบราว์เซอร์ไม่สำเร็จ");
    } finally {
      isPurgingBrowserRef.current = false;
    }
  };

  const handleShutdownSystem = async () => {
    setIsShuttingDown(true);
    try {
      await fetch("/api/system/shutdown", { method: "POST" });
      onShutdownComplete();
    } catch {
      // In case server dropped connection immediately on exit, treat as success
      onShutdownComplete();
    }
  };

  return (
    <>
      {memoryUsage && memoryUsage.budgetMB > 0 && (
        <div className="rounded-xl border border-border/70 bg-background/45 p-3">
          <span className="mb-1 block text-xs font-medium text-muted">
            Memory (แรมแคชหน้าภาพในเบราว์เซอร์)
          </span>
          <div aria-label="การใช้หน่วยความจำแคชหน้าภาพ">
            <div className="flex items-center justify-between text-[10px] text-muted">
              <span>
                {memoryUsage.usedMB} MB จาก {memoryUsage.budgetMB} MB
              </span>
              <span>
                {Math.round((memoryUsage.usedMB / memoryUsage.budgetMB) * 100)}%
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-hover">
              <div
                className={`h-full rounded-full transition-all ${
                  memoryUsage.usedMB / memoryUsage.budgetMB > 0.9
                    ? "bg-red-500"
                    : "bg-primary"
                }`}
                style={{
                  width: `${Math.min(100, Math.round((memoryUsage.usedMB / memoryUsage.budgetMB) * 100))}%`,
                }}
              />
            </div>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-border/70 bg-background/45 p-3">
        <span className="mb-1 block text-xs font-medium text-muted">
          Maintenance (ล้างข้อมูลค้าง)
        </span>
        <p className="mb-2 text-[10px] leading-relaxed text-muted">
          ลบภาพที่เซิร์ฟเวอร์คลีนเก็บค้างไว้หลังประมวลผล
          (ระบบล้างอัตโนมัติเมื่อของเก่าเกิน 24 ชั่วโมง)
        </p>
        <button
          type="button"
          onClick={() => void handlePurgeServerCache()}
          disabled={isPurging}
          aria-label="ล้างภาพค้างบนเซิร์ฟเวอร์คลีน"
          className="w-full rounded-md border border-surface-hover bg-background px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover disabled:opacity-50"
        >
          {isPurging ? "กำลังล้าง..." : "🧹 ล้างภาพค้างบนเซิร์ฟเวอร์ (ทั้งหมด)"}
        </button>
        <button
          type="button"
          onClick={() => void handlePurgeOldCache30Days()}
          disabled={isPurgingOldCache}
          aria-label="ล้างแคชเก่าเกิน 30 วันใน F:\manga-cache"
          className="mt-1.5 w-full rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-300 transition-colors hover:bg-amber-500/20 disabled:opacity-50"
        >
          {isPurgingOldCache ? "กำลังล้างแคชเก่า..." : "🧹 ล้างแคชเก่าเกิน 30 วัน (F:\\manga-cache)"}
        </button>
        <button
          type="button"
          onClick={() => void handlePurgeBrowserCache()}
          aria-label="ล้างภาพแปลค้างในพื้นที่เก็บข้อมูลเบราว์เซอร์"
          className="mt-1.5 w-full rounded-md border border-surface-hover bg-background px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
        >
          🗃️ ล้างแคชเบราว์เซอร์ (ภาพที่ไม่ถูกใช้)
        </button>
      </div>

      <div className="rounded-xl border border-border/70 bg-background/45 p-3">
        <div className="flex items-center justify-between">
          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              <span>แปลต่อเนื่องอัตโนมัติ (Auto-proceed on Review)</span>
            </label>
            <p className="mt-0.5 text-[10px] text-muted">
              แปลต่อเนื่องทุกหน้าทันทีแม้ระบบคลีนจะแนะนำให้ตรวจสอบ SFX หรือฉากหลังซับซ้อน
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoProceedOnReview}
            aria-label="เปิด/ปิดการแปลต่อเนื่องอัตโนมัติ"
            onClick={() => onAutoProceedOnReviewChange?.(!autoProceedOnReview)}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              autoProceedOnReview ? "bg-amber-500" : "bg-surface-hover"
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                autoProceedOnReview ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-border/70 bg-background/45 p-3">
        <div className="flex items-center justify-between">
          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Flame className="h-3.5 w-3.5 text-red-400" />
              <span>โหมด 18+ (NSFW Bypass)</span>
            </label>
            <p className="mt-0.5 text-[10px] text-muted">
              หั่นภาพหลบการตรวจจับเนื้อหา 18+ ของ Gemini
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={nsfwBypassMode}
            aria-label="เปิด/ปิดโหมด 18+ หั่นภาพหลบเซนเซอร์"
            onClick={() => onNsfwBypassModeChange?.(!nsfwBypassMode)}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              nsfwBypassMode ? "bg-red-500" : "bg-surface-hover"
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                nsfwBypassMode ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-border/70 bg-background/45 p-3">
        <div className="flex items-center justify-between">
          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Download className="h-3.5 w-3.5 text-primary" />
              <span>บันทึกลงโฟลเดอร์ที่กำหนด (จำตำแหน่งโฟลเดอร์)</span>
            </label>
            <p className="mt-0.5 text-[10px] text-muted">
              {isDesktopMode()
                ? "บันทึกไฟล์ Export ลงโฟลเดอร์ที่จำไว้โดยอัตโนมัติ ไม่ต้องเลือกโฟลเดอร์ซ้ำ"
                : "เลือกโฟลเดอร์ปลายทางเพียงครั้งเดียว ไม่ต้องเลือกซ้ำทุกรอบ (รองรับ Chrome/Edge)"}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={askExportDirectory}
            aria-label="เปิด/ปิดการบันทึกลงโฟลเดอร์ที่กำหนด"
            onClick={() => {
              const next = !askExportDirectory;
              if (next && !isDirSupported) {
                import("react-hot-toast").then((m) =>
                  m.default(
                    isBrave
                      ? "เบราว์เซอร์ Brave ปิดการเลือกโฟลเดอร์ไว้เป็นค่าเริ่มต้น (เปิดได้ที่ brave://flags/#file-system-access-api) หากไม่เปิด SuperK จะบันทึกลง Downloads ปกติ"
                      : "เบราว์เซอร์นี้ยังไม่รองรับการจำโฟลเดอร์ตรง ระบบจะดาวน์โหลดลงโฟลเดอร์ Downloads ให้ตามปกติ",
                    { duration: 5000, icon: "ℹ️" },
                  ),
                );
              }
              setAskExportDirectory(next);
              setAskExportDirectoryState(next);
            }}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              askExportDirectory ? "bg-primary" : "bg-surface-hover"
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                askExportDirectory ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </button>
        </div>

        {askExportDirectory && (
          <>
            {!isDirSupported && (
              <div className="mt-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-200">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold text-amber-300">
                      {isBrave
                        ? "เบราว์เซอร์ Brave ปิดการเข้าถึงโฟลเดอร์ไว้เป็นค่าเริ่มต้น"
                        : "เบราว์เซอร์นี้ไม่รองรับการเลือกโฟลเดอร์ตรง (File System Access API)"}
                    </p>
                    <p className="text-[11px] leading-relaxed text-amber-200/90">
                      {isBrave ? (
                        <>
                          Brave ปิดฟังก์ชันนี้เพื่อความปลอดภัย หากต้องการให้ SuperK จำโฟลเดอร์ ให้พิมพ์{" "}
                          <code className="rounded bg-black/40 px-1 py-0.5 font-mono text-[10px] text-amber-300 select-all">
                            brave://flags/#file-system-access-api
                          </code>{" "}
                          ในช่อง URL แล้วเปลี่ยนเป็น <strong>Enabled</strong> จากนั้นกด Relaunch เบราว์เซอร์
                        </>
                      ) : (
                        "ฟังก์ชันจำโฟลเดอร์รองรับเฉพาะ Chrome และ Edge (หรือ Brave ที่เปิด flag) หากไม่ได้เปิด ระบบจะดาวน์โหลดไฟล์ลงโฟลเดอร์ Downloads อัตโนมัติ"
                      )}
                    </p>
                    <div className="pt-1 flex flex-wrap items-center gap-2">
                      {isBrave && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText("brave://flags/#file-system-access-api");
                              const toast = (await import("react-hot-toast")).default;
                              toast.success("คัดลอกลิงก์แล้ว! นำไปวางในช่อง URL ของ Brave ได้เลย");
                            } catch {
                              // ignore
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 px-2 py-0.5 text-[10px] font-medium text-amber-200 transition-colors cursor-pointer"
                        >
                          📋 คัดลอกลิงก์ตั้งค่า Brave
                        </button>
                      )}
                      <span className="text-[10px] text-amber-300/70">
                        (ยังสามารถกดปุ่ม Export เพื่อดาวน์โหลดไฟล์ได้ตามปกติ)
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="mt-2.5 flex items-center justify-between rounded-lg bg-surface border border-surface-hover px-3 py-2 text-xs">
              <div className="flex items-center gap-2 min-w-0 pr-2">
                <Folder className="h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0 truncate">
                  <span className="text-[10px] text-muted block">โฟลเดอร์ที่จำไว้:</span>
                  <span
                    className="font-medium text-foreground truncate block font-mono text-[11px]"
                    title={rememberedDirName}
                  >
                    {rememberedDirName ||
                      (!isDirSupported
                        ? isBrave
                          ? "ยังไม่ได้เลือก (Brave ต้องเปิด flag ก่อน หรือดาวน์โหลดลง Downloads ปกติ)"
                          : "ยังไม่ได้เลือก (เบราว์เซอร์นี้ไม่รองรับ จะดาวน์โหลดลง Downloads ปกติ)"
                        : "ยังไม่ได้เลือก (จะถามครั้งแรกตอน Export หรือกดเลือกตอนนี้ได้เลย)")}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {isDesktopMode() && rememberedDirName && (
                  <button
                    type="button"
                    onClick={async () => {
                      await openRememberedDesktopDirectory();
                    }}
                    className="rounded bg-surface-hover hover:bg-surface-active px-2.5 py-1 text-[11px] font-medium text-foreground hover:text-primary transition-colors cursor-pointer"
                    title="เปิดโฟลเดอร์นี้ใน File Explorer"
                  >
                    เปิดโฟลเดอร์
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    if (!isDirectoryPickerSupported()) {
                      const toast = (await import("react-hot-toast")).default;
                      toast.error(
                        isBrave
                          ? "เบราว์เซอร์ Brave ปิดการเลือกโฟลเดอร์ไว้เป็นค่าเริ่มต้น เปิดได้ที่ brave://flags/#file-system-access-api หรือใช้ Chrome/Edge"
                          : "เบราว์เซอร์นี้ไม่รองรับการจำโฟลเดอร์ปลายทาง (รองรับ Chrome/Edge)",
                        { duration: 5000 },
                      );
                      return;
                    }
                    try {
                      const handle = await pickAndRememberExportDirectory();
                      if (handle) {
                        setRememberedDirName(handle.name || "โฟลเดอร์ที่เลือก");
                        const toast = (await import("react-hot-toast")).default;
                        toast.success(`จำตำแหน่งโฟลเดอร์ "${handle.name || "ที่เลือก"}" แล้ว`);
                      }
                    } catch (err: unknown) {
                      const error = err instanceof Error ? err : undefined;
                      if (error?.name !== "AbortError") {
                        const toast = (await import("react-hot-toast")).default;
                        toast.error(`ไม่สามารถเปิดโฟลเดอร์ได้: ${error?.message || "เกิดข้อผิดพลาด"}`);
                      }
                    }
                  }}
                  className="rounded bg-surface-hover hover:bg-surface-active px-2.5 py-1 text-[11px] font-medium text-foreground hover:text-primary transition-colors cursor-pointer"
                  title={!isDirSupported ? (isBrave ? "Brave ต้องเปิด flag ก่อน" : "เบราว์เซอร์นี้ไม่รองรับ") : undefined}
                >
                  {rememberedDirName ? "เปลี่ยนโฟลเดอร์" : "เลือกโฟลเดอร์"}
                </button>
                {rememberedDirName && (
                  <button
                    type="button"
                    onClick={async () => {
                      await clearRememberedDirectory();
                      setRememberedDirName("");
                    }}
                    className="rounded hover:bg-surface-hover px-2 py-1 text-[11px] text-muted hover:text-red-400 transition-colors cursor-pointer"
                    title="ล้างตำแหน่งโฟลเดอร์ที่จำไว้"
                  >
                    ล้างค่า
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="rounded-xl border border-border/70 bg-background/45 p-3">
        <span className="mb-1 block text-xs font-medium text-muted">
          Chrome Extension Pairing (จับคู่ส่วนเสริม)
        </span>
        <div className="rounded-lg bg-surface border border-surface-hover p-2.5 space-y-2">
          <p className="text-[11px] text-muted leading-relaxed">
            คัดลอกรหัส Pairing Token นี้ไปใส่ในเมนูตั้งค่าของ SuperK Extension เพื่อเชื่อมต่อระบบอย่างปลอดภัย
          </p>
          <div className="flex items-center gap-2">
            <input
              type="password"
              readOnly
              aria-label="Pairing Token สำหรับ Chrome Extension"
              value={pairingToken || "กำลังโหลด..."}
              className="w-full rounded bg-background px-2.5 py-1 text-xs font-mono text-muted select-all border border-surface-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary focus-visible:border-primary"
            />
            <button
              type="button"
              onClick={async () => {
                if (pairingToken) {
                  await navigator.clipboard.writeText(pairingToken);
                  setIsCopiedToken(true);
                  setTimeout(() => setIsCopiedToken(false), 2000);
                }
              }}
              className="shrink-0 rounded bg-primary/20 hover:bg-primary/30 text-primary px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer"
            >
              {isCopiedToken ? "คัดลอกแล้ว!" : "คัดลอก"}
            </button>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-border/70 bg-background/45 p-3">
        <div className="flex items-center justify-between mb-1.5">
          <label htmlFor="settings-parallel-pages" className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <Layers className="h-3.5 w-3.5 text-primary" />
            <span>การแปลหลายหน้าแบบคู่ขนาน (Bounded Parallel Translation)</span>
          </label>
          <span className="rounded-full bg-primary/10 border border-primary/30 px-2 py-0.5 text-[10px] font-medium text-primary">
            {parallelPages} หน้าพร้อมกัน
          </span>
        </div>
        <p className="mb-2 text-[10px] leading-relaxed text-muted">
          กระจายงานแปลหลายหน้าพร้อมกันด้วย Concurrency Worker Pool โดยมีระบบควบคุม Rate Limiter และ Backoff อัตโนมัติเมื่อเจอโควตาจำกัด
        </p>
        <select
          id="settings-parallel-pages"
          aria-label="การแปลหลายหน้าแบบคู่ขนาน (Parallel Translation)"
          value={String(parallelPages)}
          onChange={(e) => onParallelPagesChange?.(Number(e.target.value))}
          className="w-full rounded-md border border-surface-hover bg-background px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
        >
          <option value="1">1 หน้า (ตามลำดับ — ปลอดภัยสูงสุด ประหยัดโควตา API)</option>
          <option value="2">2 หน้า (แนะนำ — เร็วขึ้น 2 เท่า สมดุลความเร็วและโควตา Gemini Flash)</option>
          <option value="3">3 หน้า (เร็วพิเศษ — เร็วขึ้น 3 เท่า สำหรับงานแปลหลายสิบหน้า)</option>
          <option value="4">4 หน้า (เทอร์โบ — สำหรับผู้ใช้ที่มีหลาย API Key)</option>
        </select>
      </div>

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
    </>
  );
}
