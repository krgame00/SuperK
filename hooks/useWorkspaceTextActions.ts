"use client";

import { useCallback, useRef, type SetStateAction } from "react";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import type { WorkspaceExportPage } from "@/hooks/useExportOrchestrator";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import type { WorkspaceLayer } from "@/components/cleaning/CleaningToolbar";
import type { ReplaceOptions } from "@/components/editing/FindReplaceDialog";
import type { GlossaryEntry } from "@/lib/translation/glossary";

export interface UseWorkspaceTextActionsOptions {
  pages: WorkspaceExportPage[];
  currentPage: number;
  activeBubbles: TranslatedBubble[];
  bubbleCacheRef: { current: Map<string, TranslatedBubble[]> };
  bubbleCacheSnapshot?: ReadonlyMap<string, TranslatedBubble[]>;
  translatedImages?: Map<string, string>;
  translationCacheRevision: number;
  setWorkspaceLayer: (value: SetStateAction<WorkspaceLayer>) => void;
  glossary: GlossaryEntry[];
  setGlossary: (items: GlossaryEntry[]) => void;
  cleaningResultsByPage: Map<string, PageCleaningResult>;
  replaceBubbleText: (options: {
    pageUrls: string[];
    backgroundUrls: Record<string, string>;
    transform: (b: TranslatedBubble) => boolean;
  }) => number;
}

export function useWorkspaceTextActions({
  pages,
  currentPage,
  activeBubbles,
  bubbleCacheRef,
  bubbleCacheSnapshot,
  translatedImages,
  setWorkspaceLayer,
  glossary,
  setGlossary,
  cleaningResultsByPage,
  replaceBubbleText,
}: UseWorkspaceTextActionsOptions) {
  const currentPageItem = pages[currentPage];
  const currentPageUrl = currentPageItem?.url;
  const pageKeys = [
    currentPageUrl,
    currentPageItem?.originUrl,
    currentPageItem?.id,
  ].filter(Boolean) as string[];
  const translatedImagesMap = translatedImages ?? new Map<string, string>();
  const hasPageBubbles = Boolean(
    currentPageUrl &&
      ((activeBubbles.length > 0 && activeBubbles.some((b) => !b.deleted)) ||
        pageKeys.some((k) =>
          bubbleCacheSnapshot?.get(k)?.some((b) => !b.deleted),
        )),
  );
  const hasRenderedTranslation = Boolean(
    currentPageUrl && pageKeys.some((k) => translatedImagesMap.has(k)),
  );
  const hasCurrentTranslation = Boolean(
    currentPageUrl && (hasPageBubbles || hasRenderedTranslation),
  );

  const lastNonOriginalLayerRef = useRef<"clean" | "translated" | "mask">("translated");

  const toggleOriginalTranslated = useCallback(() => {
    setWorkspaceLayer((currentLayer) => {
      if (currentLayer === "original") {
        const preferred = lastNonOriginalLayerRef.current;
        if (preferred === "translated" && hasCurrentTranslation) return "translated";
        if (preferred === "mask") return "mask";
        return hasCurrentTranslation ? "translated" : "clean";
      }
      lastNonOriginalLayerRef.current = currentLayer;
      return "original";
    });
  }, [hasCurrentTranslation, setWorkspaceLayer]);

  const handleAutoExtractGlossary = useCallback(async () => {
    const { extractGlossaryCandidatesFromBubbles } = await import("@/lib/translation/glossary");
    const allBubbles: TranslatedBubble[] = [];
    for (const p of pages) {
      const list = bubbleCacheRef.current.get(p.url);
      if (list && list.length > 0) allBubbles.push(...list);
    }
    const candidates = extractGlossaryCandidatesFromBubbles(allBubbles, glossary);
    const toast = (await import("react-hot-toast")).default;
    if (candidates.length === 0) {
      toast("ไม่พบชื่อเฉพาะหรือคำศัพท์ซ้ำใหม่ๆ จากหน้าที่แปลแล้ว", { icon: "ℹ️" });
      return;
    }
    setGlossary([...glossary, ...candidates]);
    toast.success(`✨ เพิ่มคำศัพท์/ชื่อเฉพาะใหม่ ${candidates.length} คำเข้า Glossary แล้ว!`);
  }, [pages, bubbleCacheRef, glossary, setGlossary]);

  const handleFindReplace = useCallback(
    ({ find, replace, scope, caseSensitive }: ReplaceOptions) => {
      if (!find) return;

      // Compare the replaced output instead of regex.test() - /g regexes are
      // stateful under .test(), which silently skips matches on later bubbles.
      const regex = new RegExp(
        find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        caseSensitive ? "g" : "gi",
      );
      let count = 0;
      const transform = (b: TranslatedBubble): boolean => {
        const text =
          typeof b.t === "string"
            ? b.t
            : typeof b.translated === "string"
              ? b.translated
              : "";
        if (!text) return false;
        // Function replacer: treat `replace` literally - "$&"/"$1" typed by
        // the user must not be interpreted as replacement metacharacters.
        const newText = text.replace(regex, () => replace);
        if (newText === text) return false;
        b.t = newText;
        if (typeof b.translated === "string") b.translated = newText;
        count++;
        return true;
      };

      if (scope === "this-page") {
        const currentUrl = pages[currentPage]?.url;
        if (currentUrl) {
          count = replaceBubbleText({
            pageUrls: [currentUrl],
            backgroundUrls: {
              [currentUrl]:
                cleaningResultsByPage.get(currentUrl)?.cleanUrl ?? currentUrl,
            },
            transform,
          });
        }
      } else {
        const pageUrls = Array.from(
          new Set([
            ...pages.map((p) => p.url),
            ...bubbleCacheRef.current.keys(),
          ]),
        );
        count = replaceBubbleText({
          pageUrls,
          backgroundUrls: Object.fromEntries(
            pageUrls.map((url) => [
              url,
              cleaningResultsByPage.get(url)?.cleanUrl ?? url,
            ]),
          ),
          transform,
        });
      }

      import("react-hot-toast").then((m) => {
        const toast = m.default;
        if (count > 0) {
          toast.success(`🔄 แทนที่ข้อความสำเร็จ ${count} จุด`, { duration: 2500 });
        } else {
          toast("ไม่พบข้อความที่ตรงกับคำค้นหา", { icon: "ℹ️", duration: 2500 });
        }
      });
    },
    [pages, currentPage, bubbleCacheRef, cleaningResultsByPage, replaceBubbleText],
  );

  return {
    currentPageUrl,
    translatedImagesMap,
    hasPageBubbles,
    hasRenderedTranslation,
    hasCurrentTranslation,
    toggleOriginalTranslated,
    handleAutoExtractGlossary,
    handleFindReplace,
  };
}
