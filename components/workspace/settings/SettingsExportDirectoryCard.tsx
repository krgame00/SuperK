"use client";

import { useEffect, useState, type ReactElement } from "react";
import { AlertTriangle, Copy, Download, Folder } from "lucide-react";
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

export interface SettingsExportDirectoryCardProps {
  isOpen: boolean;
}

export function SettingsExportDirectoryCard({
  isOpen,
}: SettingsExportDirectoryCardProps): ReactElement {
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

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const refreshFrame = window.requestAnimationFrame(() => {
      if (cancelled) return;
      setRememberedDirName(getRememberedDirectoryName());
      setAskExportDirectoryState(getAskExportDirectory());
      setIsDirSupported(isDirectoryPickerSupported());
    });
    void isBraveBrowser().then((brave) => {
      if (!cancelled && brave) setIsBrave(true);
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(refreshFrame);
    };
  }, [isOpen]);

  return (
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
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            askExportDirectory ? "bg-primary" : "bg-surface-hover"
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
              askExportDirectory ? "translate-x-5" : "translate-x-0"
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
                        <Copy className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>คัดลอกลิงก์ตั้งค่า Brave</span>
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
                    try {
                      await openRememberedDesktopDirectory();
                    } catch (err: unknown) {
                      const message = err instanceof Error ? err.message : "เกิดข้อผิดพลาด";
                      const toast = (await import("react-hot-toast")).default;
                      toast.error(`ไม่สามารถเปิดโฟลเดอร์ได้: ${message}`);
                    }
                  }}
                  className="rounded bg-surface-hover hover:bg-surface-active px-2.5 py-1 text-[11px] font-medium text-foreground hover:text-primary-text transition-colors cursor-pointer"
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
                className="rounded bg-surface-hover hover:bg-surface-active px-2.5 py-1 text-[11px] font-medium text-foreground hover:text-primary-text transition-colors cursor-pointer"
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
  );
}
