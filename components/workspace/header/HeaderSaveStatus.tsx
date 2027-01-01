import { AlertCircle, Check, Loader2, RefreshCw } from "lucide-react";
import type { WorkspaceHeaderHostProps } from "./types";

type HeaderSaveStatusProps = Pick<
  WorkspaceHeaderHostProps,
  "pages" | "saveStatus" | "saveError" | "onRetrySaveSession"
>;

export function HeaderSaveStatus({
  pages,
  saveStatus,
  saveError,
  onRetrySaveSession,
}: HeaderSaveStatusProps) {
  return (
    <>
        <span data-save-status={saveStatus} className="sr-only" aria-hidden="true" />
        {pages.length > 0 && saveStatus !== "idle" && (
          <div className="hidden sm:flex items-center ml-1 sm:ml-2">
            {saveStatus === "saving" && (
              <span
                className="inline-flex items-center gap-1.5 px-2 py-0.5 text-xs text-muted font-medium bg-surface/60 border border-border/60 rounded-full select-none"
                title="กำลังบันทึกข้อมูลล่าสุดลง IndexedDB..."
              >
                <Loader2 className="w-3 h-3 animate-spin text-primary" />
                <span className="hidden xl:inline">กำลังบันทึก...</span>
              </span>
            )}
            {saveStatus === "saved" && (
              <span
                className="inline-flex items-center gap-1.5 px-2 py-0.5 text-xs text-emerald-400 font-medium bg-emerald-500/10 border border-emerald-500/20 rounded-full select-none"
                title="บันทึกข้อมูลล่าสุดลงเครื่องเรียบร้อยแล้ว"
              >
                <Check className="w-3 h-3 text-emerald-400" />
                <span className="hidden xl:inline">บันทึกแล้ว</span>
              </span>
            )}
            {saveStatus === "position_saved" && (
              <span
                data-testid="save-status-position-only"
                className="inline-flex items-center gap-1.5 px-2 py-0.5 text-xs text-muted font-medium bg-surface/50 border border-border/50 rounded-full select-none"
                title="จำเฉพาะตำแหน่งหน้าปัจจุบัน (ยังไม่มีการแก้ข้อมูล)"
              >
                <Check className="w-3 h-3 text-muted" />
                <span className="hidden xl:inline">จำตำแหน่งหน้าแล้ว</span>
              </span>
            )}
            {saveStatus === "error" && (
              <div
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs text-amber-300 font-medium bg-amber-500/10 border border-amber-500/30 rounded-full"
                role="alert"
              >
                <AlertCircle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                <span className="hidden xl:inline truncate max-w-[150px]">
                  {saveError || "บันทึกไม่สำเร็จ"}
                </span>
                <button
                  type="button"
                  onClick={() => void onRetrySaveSession()}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-300 hover:underline cursor-pointer ml-1 pl-1.5 border-l border-amber-500/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xs"
                  title="ลองบันทึกอีกครั้ง"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>ลองใหม่</span>
                </button>
              </div>
            )}
          </div>
        )}
    </>
  );
}
