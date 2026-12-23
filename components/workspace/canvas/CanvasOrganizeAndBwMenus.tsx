"use client";

import { useEffect, useRef, useState, type ReactElement } from "react";
import { ChevronDown, Contrast, Sparkles } from "lucide-react";
import type { WorkspaceCanvasHostProps } from "./types";

export interface CanvasOrganizeAndBwMenusProps {
  currentPage: number;
  pageCount: number;
  toolbarPosition: WorkspaceCanvasHostProps["toolbarPosition"];
  operationBusy: boolean;
  onAutoOrganizeCurrentPage: WorkspaceCanvasHostProps["onAutoOrganizeCurrentPage"];
  onAutoOrganizeAllPages: WorkspaceCanvasHostProps["onAutoOrganizeAllPages"];
  onApplyBwContrastCurrentPage: WorkspaceCanvasHostProps["onApplyBwContrastCurrentPage"];
  onApplyBwContrastAllPages: WorkspaceCanvasHostProps["onApplyBwContrastAllPages"];
}

export function CanvasOrganizeAndBwMenus({
  currentPage,
  pageCount,
  toolbarPosition,
  operationBusy,
  onAutoOrganizeCurrentPage,
  onAutoOrganizeAllPages,
  onApplyBwContrastCurrentPage,
  onApplyBwContrastAllPages,
}: CanvasOrganizeAndBwMenusProps): ReactElement {
  const [isOrganizeMenuOpen, setIsOrganizeMenuOpen] = useState(false);
  const organizeMenuRef = useRef<HTMLDivElement>(null);
  const [isBwContrastMenuOpen, setIsBwContrastMenuOpen] = useState(false);
  const bwContrastMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOrganizeMenuOpen && !isBwContrastMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        organizeMenuRef.current &&
        !organizeMenuRef.current.contains(e.target as Node)
      ) {
        setIsOrganizeMenuOpen(false);
      }
      if (
        bwContrastMenuRef.current &&
        !bwContrastMenuRef.current.contains(e.target as Node)
      ) {
        setIsBwContrastMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOrganizeMenuOpen(false);
        setIsBwContrastMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOrganizeMenuOpen, isBwContrastMenuOpen]);

  return (
    <>
      <div
        ref={organizeMenuRef}
        className="relative inline-flex items-center rounded-lg border border-border bg-background shrink-0"
      >
        <button
          type="button"
          onClick={() => {
            setIsOrganizeMenuOpen(false);
            onAutoOrganizeCurrentPage();
          }}
          disabled={operationBusy}
          aria-label="จัดระเบียบข้อความออโต้"
          title="จัดระเบียบบับเบิลหน้านี้ให้อัตโนมัติ (Auto-Fit & De-overlap)"
          className="inline-flex h-7 items-center gap-1.5 hover:bg-surface-hover active:bg-surface-active px-2 text-xs font-medium text-foreground transition-colors duration-150 cursor-pointer select-none rounded-l-lg disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Sparkles
            className="h-3.5 w-3.5 text-primary shrink-0"
            aria-hidden="true"
          />
          <span className="hidden xl:inline">จัดบอลลูน</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setIsBwContrastMenuOpen(false);
            setIsOrganizeMenuOpen((prev) => !prev);
          }}
          disabled={operationBusy}
          aria-label="ตัวเลือกจัดระเบียบบับเบิล"
          title="ตัวเลือกจัดระเบียบหน้านี้ หรือทุกหน้า"
          className="inline-flex h-7 items-center px-1 border-l border-border hover:bg-surface-hover active:bg-surface-active text-muted hover:text-foreground transition-colors duration-150 cursor-pointer rounded-r-lg disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
        </button>
        {isOrganizeMenuOpen && (
          <div
            role="menu"
            aria-label="เมนูตัวเลือกจัดระเบียบบับเบิล"
            className={`absolute ${
              toolbarPosition === "bottom"
                ? "bottom-full mb-1.5"
                : "top-full mt-1.5"
            } right-0 sm:left-0 z-50 min-w-[235px] py-1 bg-surface border border-border rounded-lg shadow-lg text-xs font-medium`}
          >
            <button
              type="button"
              onClick={() => {
                setIsOrganizeMenuOpen(false);
                onAutoOrganizeCurrentPage("original");
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span>จัดตำแหน่งตามต้นฉบับ (หน้านี้)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsOrganizeMenuOpen(false);
                onAutoOrganizeCurrentPage("readable");
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
              <span>จัดระเบียบหน้านี้ (ตัวใหญ่อ่านง่าย)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsOrganizeMenuOpen(false);
                onAutoOrganizeCurrentPage("xlarge");
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              <span>ขยายตัวใหญ่พิเศษ (หน้านี้)</span>
            </button>
            <div className="my-1 border-t border-border/60" />
            <button
              type="button"
              onClick={() => {
                setIsOrganizeMenuOpen(false);
                onAutoOrganizeAllPages("original");
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span>จัดตำแหน่งตามต้นฉบับ (ทุกหน้า)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsOrganizeMenuOpen(false);
                onAutoOrganizeAllPages("readable");
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
              <span>จัดระเบียบทุกหน้า ({pageCount} หน้า)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsOrganizeMenuOpen(false);
                onAutoOrganizeAllPages("xlarge");
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              <span>ขยายตัวใหญ่พิเศษ (ทุกหน้า)</span>
            </button>
          </div>
        )}
      </div>

      <div
        ref={bwContrastMenuRef}
        className="relative inline-flex items-center rounded-lg border border-border bg-background shrink-0"
      >
        <button
          type="button"
          onClick={() => {
            setIsBwContrastMenuOpen(false);
            onApplyBwContrastCurrentPage("black_on_white");
          }}
          disabled={operationBusy}
          aria-label="ปรับข้อความขาว-ดำให้อ่านง่าย"
          title="ปรับหน้านี้เป็นโหมด ดำ-ขาว (ตัวดำ ขอบขาวหนา) ให้อ่านง่ายบนพื้นหลังมืด/เทา"
          className="inline-flex h-7 items-center gap-1.5 hover:bg-surface-hover active:bg-surface-active px-2 text-xs font-medium text-foreground transition-colors duration-150 cursor-pointer select-none rounded-l-lg disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Contrast
            className="h-3.5 w-3.5 text-muted shrink-0"
            aria-hidden="true"
          />
          <span className="hidden xl:inline">ขาว-ดำ</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setIsOrganizeMenuOpen(false);
            setIsBwContrastMenuOpen((prev) => !prev);
          }}
          disabled={operationBusy}
          aria-label="ตัวเลือกโหมดสีขาว-ดำ"
          title="เลือกโหมดสี ขาว-ดำ / ดำ-ขาว สำหรับหน้านี้หรือทุกหน้า"
          className="inline-flex h-7 items-center px-1 border-l border-border hover:bg-surface-hover active:bg-surface-active text-muted hover:text-foreground transition-colors duration-150 cursor-pointer rounded-r-lg disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
        </button>
        {isBwContrastMenuOpen && (
          <div
            role="menu"
            aria-label="เมนูตัวเลือกโหมดสีขาว-ดำ"
            className={`absolute ${
              toolbarPosition === "bottom"
                ? "bottom-full mb-1.5"
                : "top-full mt-1.5"
            } right-0 sm:left-0 z-50 min-w-[240px] py-1.5 bg-surface border border-border rounded-lg shadow-lg text-xs font-medium`}
          >
            <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
              หน้านี้ (หน้า {currentPage + 1})
            </div>
            <button
              type="button"
              onClick={() => {
                setIsBwContrastMenuOpen(false);
                onApplyBwContrastCurrentPage("black_on_white");
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
            >
              <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-black text-white border border-white text-[9px] font-bold shrink-0">
                ก
              </span>
              <span>ดำ-ขาว (ตัวดำ ขอบขาวหนา)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsBwContrastMenuOpen(false);
                onApplyBwContrastCurrentPage("white_on_black");
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
            >
              <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-white text-black border border-black text-[9px] font-bold shrink-0">
                ก
              </span>
              <span>ขาว-ดำ (ตัวขาว ขอบดำหนา)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsBwContrastMenuOpen(false);
                onApplyBwContrastCurrentPage("auto");
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
              <span>ออโต้ ขาว-ดำ (แยกตามพื้นหลัง)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsBwContrastMenuOpen(false);
                onApplyBwContrastCurrentPage("pure_black");
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
            >
              <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-zinc-900 text-white text-[9px] font-bold shrink-0">
                ก
              </span>
              <span>ดำล้วน (ไม่มีขอบขาว)</span>
            </button>

            <div className="my-1 border-t border-border/60" />
            <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
              ทุกหน้าในเล่ม ({pageCount} หน้า)
            </div>
            <button
              type="button"
              onClick={() => {
                setIsBwContrastMenuOpen(false);
                onApplyBwContrastAllPages("black_on_white");
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
            >
              <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-black text-white border border-white text-[9px] font-bold shrink-0">
                ก
              </span>
              <span>ดำ-ขาว ทุกหน้า (ตัวดำ ขอบขาวหนา)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsBwContrastMenuOpen(false);
                onApplyBwContrastAllPages("white_on_black");
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
            >
              <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-white text-black border border-black text-[9px] font-bold shrink-0">
                ก
              </span>
              <span>ขาว-ดำ ทุกหน้า (ตัวขาว ขอบดำหนา)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsBwContrastMenuOpen(false);
                onApplyBwContrastAllPages("auto");
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
              <span>ออโต้ ขาว-ดำ ทุกหน้า</span>
            </button>
          </div>
        )}
      </div>
    </>
  );
}
