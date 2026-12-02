"use client";

import { useRef, useEffect } from "react";
import { applyTranslationOverlay, type TranslatedBubble, type OverlayTextStyle } from "@/lib/translationOverlay";

export function VirtualPageItem({
  page,
  index,
  totalPages,
  bubbles = [],
  cleanedSrc,
  cachedTranslated,
  workspaceLayer,
  scrollZoomMode,
  textStyleRef,
  targetLang = "th",
  onPageChange,
  onViewLayoutChange,
}: {
  page: { url: string; name: string };
  index: number;
  totalPages: number;
  bubbles?: TranslatedBubble[];
  cleanedSrc: string;
  cachedTranslated: string | undefined;
  workspaceLayer: string;
  scrollZoomMode: "fit-width" | "actual-size";
  textStyleRef?: React.MutableRefObject<OverlayTextStyle>;
  targetLang?: string;
  onPageChange: (idx: number) => void;
  onViewLayoutChange: (layout: "single" | "scroll") => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const hasCachedImage = Boolean(cachedTranslated);
  const hasBubbles = Boolean(
    bubbles &&
      bubbles.some(
        (b) =>
          !b.deleted &&
          !b.hidden &&
          Boolean((b.t ?? b.translated ?? "").trim() || b.layoutAdjustment),
      ),
  );

  const imgSrc =
    workspaceLayer === "original"
      ? page.url
      : workspaceLayer === "translated" && hasCachedImage
        ? cachedTranslated
        : cleanedSrc;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let isCancelled = false;

    const cleanupOverlays = () => {
      container.querySelectorAll(".tl-overlay,.tl-canvas").forEach((el) => {
        const cleanup = (el as unknown as { _cleanupListeners?: () => void })._cleanupListeners;
        if (typeof cleanup === "function") cleanup();
        el.remove();
      });
    };

    if (workspaceLayer === "translated" && !hasCachedImage && hasBubbles && bubbles) {
      void applyTranslationOverlay(
        bubbles,
        "scroll",
        index,
        () => {},
        undefined,
        textStyleRef,
        container,
        page.url,
        undefined,
        targetLang,
      ).then(() => {
        if (isCancelled) {
          cleanupOverlays();
        }
      });
    } else {
      cleanupOverlays();
    }

    return () => {
      isCancelled = true;
      cleanupOverlays();
    };
  }, [workspaceLayer, hasCachedImage, hasBubbles, bubbles, index, page.url, textStyleRef, targetLang]);

  return (
    <div
      ref={containerRef}
      id={`spage-${index}`}
      role="button"
      tabIndex={0}
      aria-label={`หน้า ${index + 1} จาก ${totalPages}: คลิกเพื่อแก้ไขหน้านี้ในโหมดทีละหน้า`}
      className={`relative cursor-pointer hover:opacity-95 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 rounded-md ${
        scrollZoomMode === "actual-size" ? "w-auto max-w-none flex justify-center" : "w-full"
      }`}
      onClick={() => {
        onPageChange(index);
        onViewLayoutChange("single");
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onPageChange(index);
          onViewLayoutChange("single");
        }
      }}
      title="คลิกเพื่อแก้ไขหน้านี้ในโหมดทีละหน้า"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={imgSrc}
        alt={`Page ${index + 1}`}
        draggable={false}
        decoding="async"
        onDragStart={(e) => e.preventDefault()}
        className={`${
          scrollZoomMode === "actual-size"
            ? "w-auto max-w-none h-auto block m-0 p-0 shadow-md select-none"
            : "w-full h-auto object-contain block m-0 p-0 select-none"
        }`}
      />
      <div className="absolute top-2 left-2 bg-black/70 text-white text-xs px-2.5 py-1 rounded-md opacity-0 hover:opacity-100 pointer-events-none transition-opacity">
        {index + 1} / {totalPages}
      </div>
    </div>
  );
}
