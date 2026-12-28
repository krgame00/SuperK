"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { useVirtualizer, type VirtualItem } from "@tanstack/react-virtual";
import { generateThumbnail } from "@/lib/thumbnail";
import type {
  PageFilmstripLayout,
  WorkspacePageItem,
} from "@/components/workspace/PageFilmstripItem";

const LG_BREAKPOINT_QUERY = "(min-width: 1024px)";
const VERTICAL_ITEM_ESTIMATE_PX = 114;
const HORIZONTAL_ITEM_ESTIMATE_PX = 68;
const VERTICAL_GAP_PX = 8;
const HORIZONTAL_GAP_PX = 12;
const VERTICAL_PADDING_PX = 8;
const HORIZONTAL_PADDING_PX = 16;
const FILMSTRIP_OVERSCAN = 6;
const MAX_CACHED_THUMBNAILS = 120;
const THUMBNAIL_FLUSH_BATCH_SIZE = 3;

function subscribeLgMediaQuery(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mql = window.matchMedia(LG_BREAKPOINT_QUERY);
  if (typeof mql.addEventListener === "function") {
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }
  return () => {};
}

function getLgMediaQuerySnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(LG_BREAKPOINT_QUERY).matches;
}

export interface UseFilmstripVirtualizationOptions {
  pages: WorkspacePageItem[];
  currentPage: number;
  layout: PageFilmstripLayout;
  isCollapsed: boolean;
  isFocusMode: boolean;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
}

export interface UseFilmstripVirtualizationResult {
  isVertical: boolean;
  virtualItems: VirtualItem[];
  totalSize: number;
  measureElement: (node: Element | null) => void;
  thumbnailSrcs: Map<string, string>;
}

export function useFilmstripVirtualization({
  pages,
  currentPage,
  layout,
  isCollapsed,
  isFocusMode,
  scrollContainerRef,
}: UseFilmstripVirtualizationOptions): UseFilmstripVirtualizationResult {
  const isLgViewport = useSyncExternalStore(
    subscribeLgMediaQuery,
    getLgMediaQuerySnapshot,
    () => false,
  );
  const isVertical =
    layout === "left-rail" || (layout === "responsive" && isLgViewport);

  const [thumbnailSrcs, setThumbnailSrcs] = useState<Map<string, string>>(
    () => new Map(),
  );
  const thumbnailSrcsRef = useRef(thumbnailSrcs);

  const estimateSize = useCallback(
    () => (isVertical ? VERTICAL_ITEM_ESTIMATE_PX : HORIZONTAL_ITEM_ESTIMATE_PX),
    [isVertical],
  );

  // eslint-disable-next-line react-hooks/incompatible-library -- useVirtualizer (TanStack Virtual) cannot be memoized by the React Compiler; its output is consumed read-only.
  const virtualizer = useVirtualizer({
    count: pages.length,
    getScrollElement: () => scrollContainerRef.current,
    horizontal: !isVertical,
    enabled: pages.length > 0 && !isCollapsed && !isFocusMode,
    estimateSize,
    gap: isVertical ? VERTICAL_GAP_PX : HORIZONTAL_GAP_PX,
    paddingStart: isVertical ? VERTICAL_PADDING_PX : HORIZONTAL_PADDING_PX,
    paddingEnd: isVertical ? VERTICAL_PADDING_PX : HORIZONTAL_PADDING_PX,
    overscan: FILMSTRIP_OVERSCAN,
    initialRect: isVertical
      ? { width: 88, height: 800 }
      : { width: 800, height: 96 },
    measureElement: (element, _entry, instance) => {
      const rect = element.getBoundingClientRect();
      const measured = instance.options.horizontal ? rect.width : rect.height;
      if (measured > 0) return measured;
      const idx = Number(element.getAttribute("data-index") ?? "0");
      return instance.options.estimateSize(Number.isFinite(idx) ? idx : 0);
    },
    observeElementRect: (instance, cb) => {
      const element = instance.scrollElement;
      if (!element) return;
      const fallbackWidth = instance.options.horizontal ? 800 : 88;
      const fallbackHeight = instance.options.horizontal ? 96 : 800;
      const handler = () => {
        const rect = element.getBoundingClientRect();
        const width = Math.round(rect.width) || element.offsetWidth || fallbackWidth;
        const height = Math.round(rect.height) || element.offsetHeight || fallbackHeight;
        cb({ width, height });
      };
      handler();
      if (typeof ResizeObserver !== "undefined") {
        const observer = new ResizeObserver(handler);
        observer.observe(element);
        return () => observer.disconnect();
      }
    },
  });

  const prevVerticalRef = useRef(isVertical);
  // Remeasure cached item sizes asynchronously whenever axis orientation changes.
  useEffect(() => {
    if (prevVerticalRef.current === isVertical) return;
    prevVerticalRef.current = isVertical;
    if (pages.length === 0 || isCollapsed || isFocusMode) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        virtualizer.measure();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isVertical, isCollapsed, isFocusMode, pages.length, virtualizer]);

  // Keep the active page visible even when jumping across 100+ virtualized pages.
  // Deferred to a microtask so TanStack Virtual's flushSync never runs inside React commit.
  useEffect(() => {
    if (pages.length === 0 || isCollapsed || isFocusMode) return;
    if (currentPage < 0 || currentPage >= pages.length) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        virtualizer.scrollToIndex(currentPage, { align: "auto" });
      } catch {
        // Fallback safely in minimal test environments where scroll APIs are stubbed.
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentPage, pages.length, isCollapsed, isFocusMode, isVertical, virtualizer]);

  const virtualItems = virtualizer.getVirtualItems();
  const visibleUrls: string[] = [];
  const visibleUrlSet = new Set<string>();
  for (const item of virtualItems) {
    const url = pages[item.index]?.url;
    if (url && !visibleUrlSet.has(url)) {
      visibleUrlSet.add(url);
      visibleUrls.push(url);
    }
  }
  const activeUrl = pages[currentPage]?.url;
  if (activeUrl && !visibleUrlSet.has(activeUrl)) {
    visibleUrlSet.add(activeUrl);
    visibleUrls.push(activeUrl);
  }
  const visibleUrlKey = visibleUrls.join("\n");

  // Generate lightweight thumbnails strictly for the currently mounted window,
  // with batched state updates and bounded LRU cache for 100+ page books.
  useEffect(() => {
    let cancelled = false;
    const activePageUrls = new Set(pages.map((p) => p.url));
    const targetUrls = visibleUrlKey ? visibleUrlKey.split("\n") : [];
    const targetUrlSet = new Set(targetUrls);

    const run = async () => {
      const working = new Map(thumbnailSrcsRef.current);
      let dirty = false;

      for (const url of working.keys()) {
        if (!activePageUrls.has(url)) {
          working.delete(url);
          dirty = true;
        }
      }

      const commitIfDirty = () => {
        if (!dirty || cancelled) return;
        const snapshot = new Map(working);
        thumbnailSrcsRef.current = snapshot;
        setThumbnailSrcs(snapshot);
        dirty = false;
      };

      let batchCount = 0;
      for (const url of targetUrls) {
        if (cancelled) return;
        if (working.has(url)) {
          // Refresh recency for LRU eviction.
          const existing = working.get(url)!;
          working.delete(url);
          working.set(url, existing);
          continue;
        }
        const thumb = await generateThumbnail(url);
        if (cancelled) return;
        working.set(url, thumb);
        dirty = true;
        batchCount += 1;

        while (working.size > MAX_CACHED_THUMBNAILS) {
          let evicted = false;
          for (const candidateUrl of working.keys()) {
            if (!targetUrlSet.has(candidateUrl)) {
              working.delete(candidateUrl);
              evicted = true;
              break;
            }
          }
          if (!evicted) break;
        }

        if (batchCount >= THUMBNAIL_FLUSH_BATCH_SIZE) {
          commitIfDirty();
          batchCount = 0;
        }
      }

      commitIfDirty();
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [pages, visibleUrlKey]);

  return {
    isVertical,
    virtualItems,
    totalSize: virtualizer.getTotalSize(),
    measureElement: virtualizer.measureElement,
    thumbnailSrcs,
  };
}
