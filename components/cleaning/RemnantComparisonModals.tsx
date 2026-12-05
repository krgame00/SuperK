"use client";

import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { RemnantCandidate } from "@/lib/cleaning/backgroundRemnantInspection";

export function WholeImageComparison({ comparison, dimensions, canConfirm, onLoaded, onConfirm, onClose }: {
  comparison: { revisionKey: string; sourceUrl: string; cleanUrl: string; loaded: number };
  dimensions: { width: number; height: number }; canConfirm: boolean;
  onLoaded: () => void; onConfirm: () => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => { dialog.current?.focus(); }, []);
  const loaded = useRef(new Set<string>());
  const markLoaded = (key: string) => { if (!loaded.current.has(key)) { loaded.current.add(key); onLoaded(); } };
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-label="เทียบภาพต้นฉบับกับภาพคลีนทั้งหน้า" tabIndex={-1}
        className="max-h-[94dvh] max-w-[96vw] overflow-auto rounded-lg bg-surface p-4 text-foreground"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); onClose(); } }}>
        <p className="mb-3 font-semibold">ตรวจภาพทั้งหน้า · การยืนยันอนุมัติเฉพาะภาพและ Mask รอบนี้</p>
        <div className="flex flex-wrap items-start justify-center gap-4">
          {[["ภาพต้นฉบับ", comparison.sourceUrl, "source"], ["ภาพคลีน", comparison.cleanUrl, "clean"]].map(([label, url, key]) => (
            <figure key={key} className="min-w-0">
              <figcaption className="mb-2">{label}</figcaption>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={label} draggable={false} onLoad={() => markLoaded(key)}
                style={{ display: "block", width: "auto", height: "auto", maxWidth: "43vw", maxHeight: "76dvh", objectFit: "contain", aspectRatio: `${dimensions.width}/${dimensions.height}` }} />
            </figure>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded bg-surface-hover px-3 py-2">ปิด</button>
          <button type="button" disabled={!canConfirm || comparison.loaded < 2} onClick={onConfirm}
            className="rounded bg-primary px-3 py-2 font-semibold text-primary-content disabled:opacity-40">
            {comparison.loaded < 2 ? "กำลังโหลดภาพ…" : canConfirm ? "ยืนยันว่าตรวจภาพทั้งหน้าแล้ว" : "ยังยืนยันไม่ได้"}
          </button>
        </div>
      </div>
    </div>
  );
}


export function CandidateComparison({ candidate, sourceUrl, cleanUrl, dimensions, onClose }: {
  candidate: RemnantCandidate; sourceUrl: string; cleanUrl: string;
  dimensions: { width: number; height: number }; onClose: () => void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    dialog.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-3 sm:p-4 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label="เปรียบเทียบจุดสงสัย"
        tabIndex={-1}
        className="flex flex-col max-h-[92dvh] max-w-[95vw] sm:max-w-4xl w-full rounded-2xl border border-border/80 bg-surface shadow-2xl text-foreground overflow-hidden animate-in zoom-in-95 duration-150"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
          if (event.key === "Tab") {
            event.preventDefault();
            closeButtonRef.current?.focus();
          }
        }}
      >
        {/* Sticky Header with Title and Close (X) button */}
        <div className="flex items-center justify-between border-b border-border/70 px-4 py-3 bg-surface-hover/30 shrink-0">
          <div className="flex items-center gap-2">
            <span className="flex h-2 w-2 rounded-full bg-primary animate-pulse" />
            <p className="font-semibold text-sm">
              เปรียบเทียบจุดสงสัย · x{candidate.rect.x} y{candidate.rect.y}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างเปรียบเทียบ"
            title="ปิดหน้าต่าง (กด Esc หรือคลิกด้านนอก)"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-border/70 bg-surface text-muted hover:text-foreground hover:bg-surface-hover active:scale-95 transition-all cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Comparison Area */}
        <div className="flex-1 overflow-auto p-4 flex flex-wrap justify-center gap-6">
          {[["ภาพต้นฉบับ", sourceUrl], ["ภาพคลีน", cleanUrl]].map(([label, url]) => (
            <figure key={label} className="flex flex-col items-center">
              <figcaption className="mb-2 text-xs font-semibold text-muted flex items-center gap-1.5">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-foreground/40" />
                {label}
              </figcaption>
              <div
                className="rounded-lg border border-border/80 bg-background/50 shadow-inner"
                style={{ position: "relative", overflow: "hidden", width: candidate.rect.width, height: candidate.rect.height }}
              >
                {/* Immutable page assets, clipped in source pixels; no canvas or mask writes. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt={label}
                  draggable={false}
                  style={{ position: "absolute", maxWidth: "none", width: dimensions.width, height: dimensions.height, left: -candidate.rect.x, top: -candidate.rect.y }}
                />
              </div>
            </figure>
          ))}
        </div>

        {/* Sticky Footer with Close button (Always visible on screen!) */}
        <div className="border-t border-border/70 px-4 py-3 bg-surface-hover/30 flex justify-end shrink-0">
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="rounded-xl bg-primary hover:bg-primary-hover active:scale-95 px-4 py-2 text-xs font-semibold text-primary-content shadow-xs transition-all cursor-pointer"
          >
            ปิดการเปรียบเทียบ
          </button>
        </div>
      </div>
    </div>
  );
}
