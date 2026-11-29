import { Loader2, Sparkles } from "lucide-react";
import { WorkspaceExportMenu } from "@/components/workspace/WorkspaceExportMenu";
import { WorkspacePrimaryAction } from "@/components/workspace/WorkspacePrimaryAction";
import { normalizePageExportSource } from "@/lib/export/pageSource";
import type { WorkspaceHeaderHostProps } from "../WorkspaceHeaderHost";

type DesktopPrimaryActionsProps = Pick<
  WorkspaceHeaderHostProps,
  | "pages"
  | "currentPage"
  | "operationBusy"
  | "primaryAction"
  | "isZipping"
  | "isChoosingExport"
  | "activeBubbles"
  | "workspaceLayer"
  | "exportRenderProgress"
  | "isPublishingBack"
  | "exportTriggerRef"
  | "onTranslateBook"
  | "onPrimaryAction"
  | "onCancelPrimaryAction"
  | "onRequestSinglePageExport"
  | "onRequestBookExport"
  | "onPublishBackToReadingView"
>;

export function DesktopPrimaryActions({
  pages,
  currentPage,
  operationBusy,
  primaryAction,
  isZipping,
  isChoosingExport,
  activeBubbles,
  workspaceLayer,
  exportRenderProgress,
  isPublishingBack,
  exportTriggerRef,
  onTranslateBook,
  onPrimaryAction,
  onCancelPrimaryAction,
  onRequestSinglePageExport,
  onRequestBookExport,
  onPublishBackToReadingView,
}: DesktopPrimaryActionsProps) {
  return (
            <div className="flex items-center gap-2">
              {/* ── One-Click Complete Project (Whole book clean + translate + typeset) ── */}
              {pages.length > 1 && !operationBusy && primaryAction.kind !== "busy" && (
                <button
                  type="button"
                  onClick={() => void onTranslateBook()}
                  disabled={operationBusy}
                  className="h-8.5 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 hover:from-amber-400 hover:to-orange-500 text-white shadow-sm hover:shadow active:scale-95 disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                  title={`คลีนภาพ แปลภาษา และจัดหน้าครบทั้ง ${pages.length} หน้าอัตโนมัติ (One-Click)`}
                  aria-label={`One-Click Complete Project แปลและจัดหน้าทั้งเล่ม ${pages.length} หน้า`}
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">⚡ จบทั้งเล่ม</span>
                  <span className="sm:hidden">⚡ ทั้งเล่ม</span>
                  <span className="text-[10px] bg-black/20 px-1.5 py-0.5 rounded-full tabular-nums">
                    {pages.length}
                  </span>
                </button>
              )}

              {primaryAction.kind !== "export" && (
                <WorkspacePrimaryAction
                  state={primaryAction}
                  onAction={() => void onPrimaryAction()}
                  onCancel={onCancelPrimaryAction}
                />
              )}

              {/* ── Export Menu Dropdown ── */}
              <WorkspaceExportMenu
                triggerRef={exportTriggerRef}
                variant={primaryAction.kind === "export" ? "primary" : "default"}
                disabled={pages.length === 0}
                disabledKinds={{
                  image:
                    isZipping ||
                    isChoosingExport ||
                    (normalizePageExportSource(pages[currentPage]?.exportSource) ===
                      "translated" &&
                      activeBubbles.length > 0 &&
                      workspaceLayer !== "translated"),
                  pdf: isZipping || isChoosingExport || pages.length === 0,
                  strip: isZipping || isChoosingExport || pages.length === 0,
                  zip: isZipping || isChoosingExport || pages.length === 0,
                  cbz: isZipping || isChoosingExport || pages.length === 0,
                  layered: isZipping || isChoosingExport || pages.length === 0,
                }}
                onExport={(kind) => {
                  if (kind === "image") {
                    void onRequestSinglePageExport();
                  } else {
                    void onRequestBookExport(kind);
                  }
                }}
              />

              {/* ── Batch export render progress ── */}
              {isZipping && exportRenderProgress && exportRenderProgress.total > 1 && (
                <span
                  className="text-[11px] font-medium text-sky-300 whitespace-nowrap tabular-nums"
                  role="status"
                  aria-live="polite"
                >
                  กำลังสร้างภาพหน้า {exportRenderProgress.completed}/{exportRenderProgress.total}…
                </span>
              )}

              {/* Send Back to Reading View (if page came from extension) */}
              {pages[currentPage]?.originUrl && (
                <button
                  type="button"
                  onClick={() => void onPublishBackToReadingView()}
                  disabled={isPublishingBack}
                  aria-label="ส่งคำแปลกลับไปยังหน้าอ่านบนเว็บ"
                  className="h-8.5 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                  title={`ส่งกลับหน้าอ่าน ${pages[currentPage]?.originUrl}`}
                >
                  {isPublishingBack ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <span>🚀 ส่งกลับหน้าอ่าน</span>
                  )}
                </button>
              )}
            </div>
  );
}
