"use client";

import { useEffect, useRef, useState, type ReactElement } from "react";
import { Bell, Database, Flame, Layers, Sparkles, Trash2 } from "lucide-react";
import { workspaceResourceManager } from "@/lib/lifecycle/workspaceResourceManager";
import { flushCleaningMemory } from "@/lib/cleaning/client";
import { withCleanerProxyHeaders } from "@/lib/cleaning/cleanerEndpoint";
import { formatApiErrorDetail, readSafeJsonBody } from "@/lib/http/extractErrorMessage";
import {
  isDesktopNotificationsOptedIn,
  setDesktopNotificationsOptIn,
} from "@/lib/translation/runtimeHelpers";
import { SettingsExportDirectoryCard } from "./SettingsExportDirectoryCard";
import { SettingsRemoteCleanerCard } from "./SettingsRemoteCleanerCard";
import { SettingsShutdownCard } from "./SettingsShutdownCard";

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
  const readMemoryUsage = (): { usedMB: number; budgetMB: number } | null => {
    try {
      return {
        usedMB: Math.round(workspaceResourceManager.getCurrentUsageMB()),
        budgetMB: Math.round(workspaceResourceManager.getBudgetMB()),
      };
    } catch {
      return null;
    }
  };
  const [memoryUsage, setMemoryUsage] = useState<{ usedMB: number; budgetMB: number } | null>(() =>
    isOpen ? readMemoryUsage() : null,
  );
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    setMemoryUsage(isOpen ? readMemoryUsage() : null);
  }
  const [pairingToken, setPairingToken] = useState<string>("");
  const [isCopiedToken, setIsCopiedToken] = useState(false);
  const [desktopNotifyOptIn, setDesktopNotifyOptIn] = useState<boolean>(() =>
    isDesktopNotificationsOptedIn(),
  );

  // Live page-cache memory readout while the modal is open.
  useEffect(() => {
    if (!isOpen) return;
    const read = () => {
      const snapshot = readMemoryUsage();
      if (snapshot) setMemoryUsage(snapshot);
    };
    const timer = window.setInterval(read, 2000);
    return () => {
      window.clearInterval(timer);
    };
  }, [isOpen]);

  const visibleMemoryUsage = isOpen ? memoryUsage : null;

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const controller = new AbortController();

    void fetch("/api/extension/pair", { signal: controller.signal })
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && data.pairingToken) setPairingToken(data.pairingToken);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isOpen]);

  const handlePurgeServerCache = async () => {
    if (isPurging) return;
    setIsPurging(true);
    const toast = (await import("react-hot-toast")).default;
    try {
      const res = await fetch("/api/clean/v1/jobs/purge", withCleanerProxyHeaders({ method: "POST" }));
      const { json, rawText } = await readSafeJsonBody(res);
      const data = (json && typeof json === "object" ? json : {}) as { deleted?: number };
      if (res.ok) {
        const flushed = await flushCleaningMemory();
        toast.success(
          flushed
            ? `ล้างภาพค้างบนเซิร์ฟเวอร์แล้ว ${data.deleted ?? 0} งาน และคืนหน่วยความจำโมเดลแล้ว`
            : `ล้างภาพค้างบนเซิร์ฟเวอร์แล้ว ${data.deleted ?? 0} งาน`,
        );
      } else {
        const detail = formatApiErrorDetail(json) ?? formatApiErrorDetail(rawText);
        toast.error(
          res.status === 403
            ? detail || "คำสั่งล้างแคชเซิร์ฟเวอร์ถูกปิดใช้งานในโหมด Cloud"
            : detail || "ล้างแคชเซิร์ฟเวอร์ไม่สำเร็จ (เซิร์ฟเวอร์คลีนอาจไม่ได้เปิด)",
        );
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
      const res = await fetch(
        "/api/clean/v1/jobs/purge?days=30",
        withCleanerProxyHeaders({ method: "POST" }),
      );
      const { json, rawText } = await readSafeJsonBody(res);
      const data = (json && typeof json === "object" ? json : {}) as { deleted?: number };
      if (res.ok) {
        const count = data.deleted ?? 0;
        toast.success(
          count > 0
            ? `ล้างแคชเก่าเกิน 30 วัน (แคชเซิร์ฟเวอร์คลีน) แล้ว ${count} งาน`
            : "ไม่พบแคชเก่าเกิน 30 วัน — พื้นที่สะอาดอยู่แล้ว",
        );
      } else {
        const detail = formatApiErrorDetail(json) ?? formatApiErrorDetail(rawText);
        toast.error(
          res.status === 403
            ? detail || "คำสั่งล้างแคชเก่าถูกปิดใช้งานในโหมด Cloud"
            : detail || "ล้างแคชเก่าไม่สำเร็จ (เซิร์ฟเวอร์คลีนอาจไม่ได้เปิด)",
        );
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

  return (
    <>
      {visibleMemoryUsage && visibleMemoryUsage.budgetMB > 0 && (
        <div className="rounded-xl border border-border/70 bg-background/45 p-3">
          <span className="mb-1 block text-xs font-medium text-muted">
            Memory (แรมแคชหน้าภาพในเบราว์เซอร์)
          </span>
          <div aria-label="การใช้หน่วยความจำแคชหน้าภาพ">
            <div className="flex items-center justify-between text-[10px] text-muted">
              <span>
                {visibleMemoryUsage.usedMB} MB จาก {visibleMemoryUsage.budgetMB} MB
              </span>
              <span>
                {Math.round((visibleMemoryUsage.usedMB / visibleMemoryUsage.budgetMB) * 100)}%
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-hover">
              <div
                className={`h-full rounded-full transition-all ${
                  visibleMemoryUsage.usedMB / visibleMemoryUsage.budgetMB > 0.9
                    ? "bg-red-500"
                    : "bg-primary"
                }`}
                style={{
                  width: `${Math.min(100, Math.round((visibleMemoryUsage.usedMB / visibleMemoryUsage.budgetMB) * 100))}%`,
                }}
              />
            </div>
          </div>
        </div>
      )}

      <SettingsRemoteCleanerCard isOpen={isOpen} />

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
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-surface-hover bg-background px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover disabled:opacity-50"
        >
          <Trash2 className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
          <span>{isPurging ? "กำลังล้าง..." : "ล้างภาพค้างบนเซิร์ฟเวอร์ (ทั้งหมด)"}</span>
        </button>
        <button
          type="button"
          onClick={() => void handlePurgeOldCache30Days()}
          disabled={isPurgingOldCache}
          aria-label="ล้างแคชเก่าเกิน 30 วันในแคชเซิร์ฟเวอร์คลีน"
          className="mt-1.5 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-300 transition-colors hover:bg-amber-500/20 disabled:opacity-50"
        >
          <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{isPurgingOldCache ? "กำลังล้างแคชเก่า..." : "ล้างแคชเก่าเกิน 30 วัน (แคชเซิร์ฟเวอร์คลีน)"}</span>
        </button>
        <button
          type="button"
          onClick={() => void handlePurgeBrowserCache()}
          aria-label="ล้างภาพแปลค้างในพื้นที่เก็บข้อมูลเบราว์เซอร์"
          className="mt-1.5 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-surface-hover bg-background px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
        >
          <Database className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
          <span>ล้างแคชเบราว์เซอร์ (ภาพที่ไม่ถูกใช้)</span>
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
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              autoProceedOnReview ? "bg-amber-500" : "bg-surface-hover"
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                autoProceedOnReview ? "translate-x-5" : "translate-x-0"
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
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              nsfwBypassMode ? "bg-red-500" : "bg-surface-hover"
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                nsfwBypassMode ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      </div>

      <SettingsExportDirectoryCard isOpen={isOpen} />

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
              className="shrink-0 rounded bg-primary/20 hover:bg-primary/30 text-primary-text px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer"
            >
              {isCopiedToken ? "คัดลอกแล้ว!" : "คัดลอก"}
            </button>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-border/70 bg-background/45 p-3">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <label htmlFor="settings-parallel-pages" className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <Layers className="h-3.5 w-3.5 text-primary shrink-0" />
            <span>การแปลหลายหน้าแบบคู่ขนาน (Bounded Parallel Translation)</span>
          </label>
          <span className="shrink-0 whitespace-nowrap rounded-full bg-primary/10 border border-primary/30 px-2 py-0.5 text-[10px] font-medium text-primary-text">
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

      <div className="rounded-xl border border-border/70 bg-background/45 p-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Bell className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span>แจ้งเตือนเดสก์ท็อปเมื่อแปลทั้งเล่มเสร็จ</span>
            </label>
            <p className="mt-0.5 text-[10px] text-muted">
              เปิดเพื่ออนุญาตเบราว์เซอร์แจ้งเตือนเมื่อแปลทั้งเล่มเสร็จ (ค่าเริ่มต้น: ปิด)
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={desktopNotifyOptIn}
            aria-label="เปิด/ปิดการแจ้งเตือนเดสก์ท็อปเมื่อแปลทั้งเล่มเสร็จ"
            onClick={() => {
              const next = !desktopNotifyOptIn;
              setDesktopNotifyOptIn(next);
              setDesktopNotificationsOptIn(next);
              if (
                next &&
                typeof window !== "undefined" &&
                typeof Notification !== "undefined" &&
                Notification.permission === "default"
              ) {
                try {
                  Notification.requestPermission().catch(() => {});
                } catch {
                  // Ignore permission prompt errors
                }
              }
            }}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              desktopNotifyOptIn ? "bg-primary" : "bg-surface-hover"
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                desktopNotifyOptIn ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-border/70 bg-background/45 p-3">
        <span className="mb-1 block text-xs font-medium text-foreground">
          ความเป็นส่วนตัวและการส่งข้อมูล (Privacy Notice)
        </span>
        <p className="text-[10px] leading-relaxed text-muted">
          การคลีนภาพและการเก็บโปรเจกต์ทำงานแบบ Local-First บนเครื่องของคุณ (IndexedDB และไฟล์สำรองอัตโนมัติสูงสุด 3 รุ่นใน `saved_projects/` พร้อม log ระบบใน `logs/server.log` ไม่เกิน 20 MB และ `superk_system_logs` TTL 7 วัน — ไม่มี cookie หรือตัวติดตามวิเคราะห์). เมื่อกดแปลหรือตรวจคำแปล ภาพและข้อความจะถูกส่งไปยังผู้ให้บริการ AI ที่คุณเลือก (Google Gemini API, OpenAI-Compatible หรือ Remote Cleaner เช่น Modal/Colab) ผ่านคีย์ของคุณเอง (BYOK). เดสก์ท็อป Tauri เก็บ Gemini API key ใน OS Credential Store ส่วนโหมดเว็บและคีย์เสริม (Remote Cleaner / Local Engine) เก็บใน localStorage. ส่วนเสริม Chrome แคชภาพ/คำแปลไม่เกิน 20 หน้า (TTL 7 วัน, ล้างได้จากป๊อปอัปส่วนเสริม) ใน `chrome.storage.local` และซิงก์เฉพาะค่าตั้งค่าที่ไม่ใช่ความลับผ่าน `chrome.storage.sync`. ดูรายละเอียดและนโยบายการลบข้อมูลใน `docs/PRIVACY.md`.
        </p>
      </div>

      <SettingsShutdownCard
        onClose={onClose}
        onOpenLogs={onOpenLogs}
        onShutdownComplete={onShutdownComplete}
      />
    </>
  );
}
