"use client";

import { useRef, type ReactElement } from "react";
import { AlertTriangle, Copy, Link2, Split, Trash2, X } from "lucide-react";
import { useModalDialogA11y } from "@/hooks/useModalDialogA11y";
import type {
  DuplicatePageGroup,
  PageDuplicateInfo,
} from "@/lib/workspace/duplicateImageDetector";

export interface DuplicatePagesModalProps {
  isOpen: boolean;
  groups: DuplicatePageGroup[];
  duplicateInfoByIndex: Record<number, PageDuplicateInfo>;
  onClose: () => void;
  onJumpToPage: (pageIndex: number) => void;
  onShareTranslation: (canonicalIndex: number, duplicateIndex: number) => void;
  onSeparateTranslation: (duplicateIndex: number) => void;
  onDeleteDuplicatePage: (duplicateIndex: number) => void;
}

export function DuplicatePagesModal({
  isOpen,
  groups,
  duplicateInfoByIndex,
  onClose,
  onJumpToPage,
  onShareTranslation,
  onSeparateTranslation,
  onDeleteDuplicatePage,
}: DuplicatePagesModalProps): ReactElement | null {
  const dialogRef = useRef<HTMLDivElement>(null);
  const visible = isOpen && groups.length > 0;
  useModalDialogA11y(visible, onClose, dialogRef);

  if (!visible) return null;

  const totalDuplicatePages = groups.reduce(
    (sum, group) => sum + group.duplicateIndices.length,
    0,
  );

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="duplicate-pages-modal-title"
      data-testid="duplicate-pages-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-amber-500/35 bg-surface shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-border/80 bg-amber-500/10 px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300">
              <Copy className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="duplicate-pages-modal-title"
                className="text-base font-bold text-foreground"
              >
                พบภาพซ้ำกันในเล่ม ({totalDuplicatePages} หน้า)
              </h2>
              <p className="mt-0.5 text-xs text-muted">
                ระบบไม่ลบหรือรวมหน้าให้เอง — เลือกวิธีจัดการแต่ละหน้าที่ซ้ำได้ตามต้องการ โดยคำแปลเดิมจะไม่สูญหาย
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างตรวจภาพซ้ำ"
            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {groups.map((group) => (
            <div
              key={group.hash}
              className="rounded-xl border border-border/80 bg-background/70 p-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <span className="rounded-md bg-primary/15 px-2 py-0.5 text-xs font-bold text-primary-text">
                    หน้าหลัก: หน้า {group.canonicalIndex + 1}
                  </span>
                  <span className="truncate text-xs font-normal text-muted">
                    {group.canonicalPage.name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onJumpToPage(group.canonicalIndex);
                    onClose();
                  }}
                  className="inline-flex min-h-6 items-center px-1.5 text-xs font-medium text-primary-text hover:underline cursor-pointer"
                >
                  ไปที่หน้า {group.canonicalIndex + 1}
                </button>
              </div>

              <div className="mt-3 space-y-2.5">
                {group.duplicateIndices.map((dupIdx, offset) => {
                  const dupPage = group.duplicatePages[offset];
                  const info = duplicateInfoByIndex[dupIdx];
                  const policy = info?.policy;
                  const hasDrift = Boolean(info?.hasTranslationDrift);

                  return (
                    <div
                      key={`${group.hash}-${dupIdx}`}
                      data-testid={`duplicate-item-${dupIdx}`}
                      className="flex flex-col gap-2.5 rounded-lg border border-border/60 bg-surface/60 p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onJumpToPage(dupIdx);
                              onClose();
                            }}
                            className="inline-flex min-h-6 items-center text-sm font-semibold text-foreground hover:text-primary-text hover:underline cursor-pointer"
                          >
                            หน้า {dupIdx + 1} ซ้ำกับ หน้า {group.canonicalIndex + 1}
                          </button>
                          {policy === "shared" && (
                            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                              ใช้คำแปลร่วมกัน
                            </span>
                          )}
                          {policy === "independent" && (
                            <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold text-sky-300">
                              แยกแปลอิสระ
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-muted">
                          {dupPage.name}
                        </p>
                        {hasDrift && (
                          <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-amber-300">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>คำแปลระหว่างหน้า {group.canonicalIndex + 1} กับหน้า {dupIdx + 1} เริ่มใช้ถ้อยคำต่างกัน</span>
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onShareTranslation(group.canonicalIndex, dupIdx)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                            policy === "shared"
                              ? "bg-emerald-600 text-white"
                              : "border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                          }`}
                        >
                          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>ใช้คำแปลเดิมร่วมกัน</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onSeparateTranslation(dupIdx)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                            policy === "independent"
                              ? "bg-sky-600 text-white"
                              : "border border-sky-500/40 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20"
                          }`}
                        >
                          <Split className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>แยกแปลอิสระ</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteDuplicatePage(dupIdx)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-xs font-semibold text-red-300 transition-colors hover:bg-red-500/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>ลบหน้าที่ซ้ำออก</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border/80 bg-background/60 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border bg-surface px-4 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-surface-hover"
          >
            ปิดและตัดสินใจภายหลัง
          </button>
        </div>
      </div>
    </div>
  );
}
