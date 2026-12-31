"use client";

import { useState, type ReactElement, type ReactNode } from "react";
import { AlertTriangle, HardDrive, Trash2 } from "lucide-react";
import { pageBlobStore } from "@/lib/lifecycle/pageBlobStore";
import { workspaceResourceManager } from "@/lib/lifecycle/workspaceResourceManager";
import { purgeOrphanAssets } from "@/lib/projectStore";
import type { StorageReport } from "@/src/app/api/system/storage/route";

interface BrowserStorageRow {
  key: string;
  bytes: number;
}

export interface BrowserStorageInfo {
  usageBytes: number | null;
  quotaBytes: number | null;
  localStorageTop: BrowserStorageRow[];
  localStorageTotal: number;
  pageBlobBytes: number | null;
  ramUsageMB: number | null;
  ramBudgetMB: number | null;
}

const formatBytes = (bytes: number | null | undefined): string => {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(1)} ${units[unitIndex]}`;
};

const formatHours = (hours: number | null | undefined): string =>
  hours === null || hours === undefined || Number.isNaN(hours)
    ? "—"
    : `${hours.toFixed(1)} ชม.`;

const ageHoursFrom = (ms: number | null): number | null =>
  ms === null ? null : Math.max(0, (Date.now() - ms) / 3_600_000);

export const collectBrowserStorage = async (): Promise<BrowserStorageInfo> => {
  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;
  try {
    if (typeof navigator.storage?.estimate === "function") {
      const estimate = await navigator.storage.estimate();
      usageBytes = estimate.usage ?? null;
      quotaBytes = estimate.quota ?? null;
    }
  } catch {
    // Estimate API unsupported or denied.
  }

  let localStorageRows: BrowserStorageRow[] = [];
  try {
    localStorageRows = Object.keys(localStorage).map((key) => {
      const value = localStorage.getItem(key) ?? "";
      return { key, bytes: (key.length + value.length) * 2 };
    });
    localStorageRows.sort((a, b) => b.bytes - a.bytes);
  } catch {
    // localStorage may be blocked in privacy modes.
  }

  let pageBlobBytes: number | null = null;
  let ramUsageMB: number | null = null;
  let ramBudgetMB: number | null = null;
  try {
    pageBlobBytes = pageBlobStore.getTotalSizeBytes();
    ramUsageMB = Math.round(workspaceResourceManager.getCurrentUsageMB());
    ramBudgetMB = Math.round(workspaceResourceManager.getBudgetMB());
  } catch {
    // Lifecycle managers not ready in this session.
  }

  return {
    usageBytes,
    quotaBytes,
    localStorageTop: localStorageRows.slice(0, 5),
    localStorageTotal: localStorageRows.reduce((sum, row) => sum + row.bytes, 0),
    pageBlobBytes,
    ramUsageMB,
    ramBudgetMB,
  };
};

function StorageCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-3">
      <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{title}</div>
      <div className="space-y-1">{children}</div>
    </div>
  );
}

function StorageRow({
  label,
  path,
  value,
}: {
  label: string;
  path?: string;
  value: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="text-foreground">{label}</div>
        {path && <div className="truncate font-mono text-[11px] text-muted">{path}</div>}
      </div>
      <div className="shrink-0 font-medium text-foreground">{value}</div>
    </div>
  );
}

export function StorageBody({
  report,
  browser,
}: {
  report: StorageReport | null;
  browser: BrowserStorageInfo | null;
}): ReactElement {
  const [isPurgingOrphans, setIsPurgingOrphans] = useState(false);
  const [purgeMessage, setPurgeMessage] = useState<string | null>(null);

  if (!report) {
    return (
      <div className="flex h-48 flex-col items-center justify-center gap-2 text-center text-muted">
        <HardDrive className="h-8 w-8 text-muted/60" />
        <p className="text-sm font-medium text-foreground">ไม่สามารถดึงข้อมูลพื้นที่จัดเก็บได้</p>
        <p className="text-xs">กดปุ่มรีเฟรชเพื่อลองอีกครั้ง</p>
      </div>
    );
  }

  const desktopIniHits = [...report.ocr.desktopIniHits, ...report.repo.desktopIniHits];
  const quotaRatio =
    browser?.usageBytes != null && browser?.quotaBytes && browser.quotaBytes > 0
      ? browser.usageBytes / browser.quotaBytes
      : null;
  const isQuotaNearLimit = quotaRatio !== null && quotaRatio >= 0.8;

  const handleQuickPurgeOrphans = async () => {
    if (isPurgingOrphans) return;
    setIsPurgingOrphans(true);
    setPurgeMessage(null);
    try {
      const removed = await purgeOrphanAssets();
      setPurgeMessage(
        removed > 0
          ? `ล้างภาพค้างในเบราว์เซอร์แล้ว ${removed} รายการ`
          : "ไม่พบภาพค้างที่ไม่ได้ใช้งานในเบราว์เซอร์",
      );
    } finally {
      setIsPurgingOrphans(false);
    }
  };

  return (
    <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
      {desktopIniHits.length > 0 && (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-400"
        >
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            พบไฟล์ desktop.ini (ไฟล์ที่ Google Drive สร้างขึ้น) ในไดเรกทอรีแคช — อาจทำให้แคช Turbopack หรือ dev server ทำงานผิดปกติ
          </div>
          <ul className="mt-1 space-y-0.5 font-mono text-[11px]">
            {desktopIniHits.map((hit) => (
              <li key={hit} className="truncate">
                {hit}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
            report.ocr.reachable
              ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
              : "bg-red-500/10 text-red-400 border-red-500/20"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              report.ocr.reachable ? "bg-emerald-400" : "bg-red-400"
            }`}
          />
          OCR: {report.ocr.reachable ? "Online" : "Offline"}
        </span>
        {!report.ocr.reachable && report.ocr.error && (
          <span className="text-[11px] text-red-400">{report.ocr.error}</span>
        )}
        <span className="text-[11px] text-muted">
          อัปเดต {new Date(report.serverTime).toLocaleTimeString()}
        </span>
      </div>

      <StorageCard title="แคชงาน OCR (เซิร์ฟเวอร์)">
        <div className="truncate font-mono text-[11px] text-muted">{report.ocr.cacheDir}</div>
        <StorageRow label="จำนวนงานที่เก็บอยู่" value={`${report.ocr.jobs.count}`} />
        <StorageRow label="ขนาดรวม" value={formatBytes(report.ocr.jobs.bytes)} />
        <StorageRow label="งานเก่าสุด" value={formatHours(ageHoursFrom(report.ocr.jobs.oldestMs))} />
        <StorageRow label="ระยะเวลาเก็บงาน (retention)" value={formatHours(report.ocr.retentionHours)} />
        <StorageRow label="ฐานข้อมูลงาน (jobs.db)" value={formatBytes(report.ocr.sqliteBytes)} />
        <StorageRow label="โฟลเดอร์ชั่วคราว (temp)" value={formatBytes(report.ocr.tempBytes)} />
        {report.ocr.jobs.largest.length > 0 && (
          <div className="mt-1.5 space-y-1 border-t border-border/50 pt-1.5">
            <div className="text-[11px] text-muted">งานที่กินพื้นที่มากที่สุด (5 อันดับแรก)</div>
            {report.ocr.jobs.largest.map((job) => (
              <div key={job.id} className="flex items-center justify-between gap-3">
                <span className="truncate font-mono text-[11px] text-muted">{job.id}</span>
                <span className="shrink-0 text-foreground">
                  {formatBytes(job.bytes)} · {formatHours(job.ageHours)}
                </span>
              </div>
            ))}
          </div>
        )}
      </StorageCard>

      <StorageCard title="โมเดล AI (เซิร์ฟเวอร์)">
        {report.ocr.models.length === 0 ? (
          <div className="text-muted">ไม่พบข้อมูลโมเดล</div>
        ) : (
          report.ocr.models.map((model) => (
            <div key={model.name} className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-foreground">
                  {model.name}
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                      model.present
                        ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                        : "bg-gray-500/10 text-gray-400 border-gray-500/20"
                    }`}
                  >
                    {model.present ? "มีไฟล์" : "ไม่พบ"}
                  </span>
                </div>
                <div className="truncate font-mono text-[11px] text-muted">{model.path}</div>
              </div>
              <span className="shrink-0 font-medium text-foreground">{formatBytes(model.bytes)}</span>
            </div>
          ))
        )}
      </StorageCard>

      <StorageCard title="แคช build (Next.js)">
        <StorageRow
          label="Turbopack cache"
          path=".next/cache/turbopack"
          value={formatBytes(report.repo.nextCache.turbopackBytes)}
        />
        <StorageRow
          label="Dev cache"
          path=".next/dev/cache"
          value={formatBytes(report.repo.nextCache.devCacheBytes)}
        />
        <StorageRow
          label="Standalone output"
          path=".next/standalone"
          value={formatBytes(report.repo.nextCache.standaloneBytes)}
        />
      </StorageCard>

      <StorageCard title="ไฟล์บันทึกและโปรเจกต์ที่บันทึกไว้">
        <StorageRow
          label="ไฟล์บันทึกเซิร์ฟเวอร์ (server.log)"
          path={report.repo.logs.path}
          value={formatBytes(report.repo.logs.bytes)}
        />
        <StorageRow
          label="ไฟล์บันทึกสำรอง (server.log.1)"
          value={formatBytes(report.repo.logs.rotatedBytes)}
        />
        <StorageRow
          label="โปรเจกต์ที่บันทึกไว้ (saved_projects)"
          value={`${report.repo.savedProjects.count} รายการ · ${formatBytes(report.repo.savedProjects.bytes)}`}
        />
      </StorageCard>

      <StorageCard title="เบราว์เซอร์ (ฝั่งผู้ใช้)">
        {isQuotaNearLimit && quotaRatio !== null && (
          <div
            role="alert"
            className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-amber-300"
          >
            <span className="inline-flex items-center gap-1.5 font-medium">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              พื้นที่เก็บข้อมูลเบราว์เซอร์ใกล้เต็ม ({Math.round(quotaRatio * 100)}%)
            </span>
            <button
              type="button"
              disabled={isPurgingOrphans}
              onClick={() => void handleQuickPurgeOrphans()}
              className="inline-flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/20 px-2 py-0.5 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/30 disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{isPurgingOrphans ? "กำลังล้าง..." : "ล้างภาพค้างทันที"}</span>
            </button>
          </div>
        )}
        {purgeMessage && (
          <div role="status" className="mb-1.5 text-[11px] text-emerald-400">
            {purgeMessage}
          </div>
        )}
        <StorageRow
          label="พื้นที่ที่เบราว์เซอร์ใช้ (quota ของ origin)"
          value={browser ? `${formatBytes(browser.usageBytes)} / ${formatBytes(browser.quotaBytes)}` : "—"}
        />
        <StorageRow label="localStorage (รวม)" value={browser ? formatBytes(browser.localStorageTotal) : "—"} />
        {browser && browser.localStorageTop.length > 0 && (
          <div className="space-y-1 border-t border-border/50 pt-1.5">
            {browser.localStorageTop.map((row) => (
              <div key={row.key} className="flex items-center justify-between gap-3">
                <span className="truncate font-mono text-[11px] text-muted">{row.key}</span>
                <span className="shrink-0 text-foreground">{formatBytes(row.bytes)}</span>
              </div>
            ))}
          </div>
        )}
        <StorageRow
          label="แคชภาพในหน่วยความจำ (page blobs)"
          value={browser && browser.pageBlobBytes !== null ? formatBytes(browser.pageBlobBytes) : "—"}
        />
        <StorageRow
          label="RAM ตามงบประมาณของระบบ"
          value={
            browser && browser.ramUsageMB !== null && browser.ramBudgetMB !== null
              ? `${browser.ramUsageMB} / ${browser.ramBudgetMB} MB`
              : "—"
          }
        />
        <StorageRow label="Cache Storage (PWA)" value="ปิดใช้งาน (PWA disabled)" />
      </StorageCard>
    </div>
  );
}
