import { Settings } from "lucide-react";
import type { WorkspaceHeaderHostProps } from "./types";

type DesktopEmptyStateControlsProps = Pick<
  WorkspaceHeaderHostProps,
  "isSettingsOpen" | "onToggleSettings"
>;

/* ── Empty State Header Controls: Clean & Minimal ── */
export function DesktopEmptyStateControls({
  isSettingsOpen,
  onToggleSettings,
}: DesktopEmptyStateControlsProps) {
  return (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleSettings}
              aria-label="เปิดหน้าต่างตั้งค่า"
              className={`h-8.5 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors duration-150 border cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                isSettingsOpen
                  ? "text-primary-text bg-primary/10 border-primary/30"
                  : "text-foreground border-border hover:bg-surface-hover"
              }`}
              title="ตั้งค่า API & ฟอนต์"
            >
              <Settings className="w-4 h-4 text-muted" aria-hidden="true" />
              <span>ตั้งค่า</span>
            </button>
          </div>
  );
}
