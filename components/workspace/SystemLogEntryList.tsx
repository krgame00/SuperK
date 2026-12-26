"use client";

import type { ReactElement } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Monitor,
  Server,
} from "lucide-react";
import type { LogEntry } from "@/lib/logger/types";
import { formatLocalLogTimestamp } from "@/lib/logger/formatLogTime";

export interface SystemLogEntryListProps {
  logs: LogEntry[];
  expandedIds: Set<string>;
  onToggleExpand: (id: string) => void;
}

export function SystemLogEntryList({
  logs,
  expandedIds,
  onToggleExpand,
}: SystemLogEntryListProps): ReactElement {
  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-2 font-mono text-xs">
      {logs.length === 0 ? (
        <div className="flex h-48 flex-col items-center justify-center gap-2 text-center text-muted">
          <CheckCircle2 className="h-8 w-8 text-emerald-400/80" />
          <p className="text-sm font-medium text-foreground">
            ไม่พบบันทึกข้อผิดพลาดตามเงื่อนไขที่เลือก
          </p>
          <p className="text-xs">ระบบทำงานราบรื่นหรือไม่มีรายการที่ตรงกับคำค้นหา</p>
        </div>
      ) : (
        logs.map((log) => {
          const isExpanded = expandedIds.has(log.id);
          const hasExtra = Boolean(log.details || log.stack);

          const badgeColor =
            log.level === "error"
              ? "bg-red-500/10 text-red-400 border-red-500/20"
              : log.level === "warn"
                ? "bg-amber-500/10 text-amber-400 border-amber-500/20"
                : log.level === "info"
                  ? "bg-blue-500/10 text-blue-400 border-blue-500/20"
                  : "bg-gray-500/10 text-gray-400 border-gray-500/20";

          const sourceBadge =
            log.source === "server" ? (
              <span className="flex items-center gap-0.5 text-[10px] text-purple-400 bg-purple-500/10 px-1.5 py-0.5 rounded border border-purple-500/20">
                <Server className="h-2.5 w-2.5" /> Server
              </span>
            ) : (
              <span className="flex items-center gap-0.5 text-[10px] text-cyan-400 bg-cyan-500/10 px-1.5 py-0.5 rounded border border-cyan-500/20">
                <Monitor className="h-2.5 w-2.5" /> Client
              </span>
            );

          return (
            <div
              key={log.id}
              className="rounded-lg border border-border/80 bg-surface/80 p-2.5 transition-colors hover:bg-surface-hover/30"
            >
              <div
                className={`flex items-start justify-between gap-2 ${
                  hasExtra ? "cursor-pointer" : ""
                }`}
                onClick={() => hasExtra && onToggleExpand(log.id)}
              >
                <div className="flex flex-1 items-start gap-2">
                  {hasExtra ? (
                    <button
                      type="button"
                      className="mt-0.5 text-muted hover:text-foreground"
                      aria-label={isExpanded ? "ย่อ" : "ขยาย"}
                    >
                      {isExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                    </button>
                  ) : (
                    <span className="w-3.5" />
                  )}

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold border ${badgeColor}`}
                    >
                      {log.level.toUpperCase()}
                    </span>
                    <span className="text-[10px] font-semibold text-muted bg-surface-hover px-1.5 py-0.5 rounded">
                      [{log.category}]
                    </span>
                    {sourceBadge}
                    <span
                      className="text-[10px] text-muted font-normal"
                      title={`UTC: ${log.isoTime}`}
                    >
                      {formatLocalLogTimestamp(log)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-1.5 pl-6 text-foreground break-words font-sans text-xs">
                {log.message}
              </div>

              {isExpanded && hasExtra && (
                <div className="mt-2.5 pl-6 space-y-2 border-t border-border/50 pt-2 text-[11px]">
                  {Boolean(log.details) && (
                    <div>
                      <div className="font-semibold text-muted mb-1">Details:</div>
                      <pre className="max-h-48 overflow-auto rounded bg-black/40 p-2 text-foreground font-mono">
                        {JSON.stringify(log.details, null, 2)}
                      </pre>
                    </div>
                  )}
                  {Boolean(log.stack) && (
                    <div>
                      <div className="font-semibold text-red-400 mb-1">Stack Trace:</div>
                      <pre className="max-h-48 overflow-auto rounded bg-black/40 p-2 text-red-300 font-mono text-[10px]">
                        {log.stack}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
