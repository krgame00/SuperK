"use client";

import { useState, useEffect, useCallback, type SetStateAction } from "react";
import { hydrateStoredCustomFonts } from "@/lib/customFonts";
import { getWorkspaceSetting, useWorkspaceSetting } from "@/lib/state/workspaceSettingsStore";
import type { WorkspaceLayer } from "@/components/cleaning/CleaningToolbar";

export type ViewLayout = "single" | "scroll";
export type ToolbarPosition = "top" | "bottom";

export interface WorkspaceToolbarViewOptions {
  initialLayer?: WorkspaceLayer;
  initialLayout?: ViewLayout;
}

export function useWorkspaceToolbarView(options: WorkspaceToolbarViewOptions = {}) {
  const [workspaceLayer, setWorkspaceLayer] = useState<WorkspaceLayer>(
    options.initialLayer ?? "original"
  );
  const [viewLayout, setViewLayout] = useState<ViewLayout>(
    options.initialLayout ?? "single"
  );
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isThumbnailsCollapsed, setIsThumbnailsCollapsed] = useState(false);
  const [isSplitView, setIsSplitView] = useState(false);
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [isFocusToolbarVisible, setIsFocusToolbarVisible] = useState(false);
  const [toolbarPosition, setToolbarPositionStore] = useWorkspaceSetting("cleanToolbarPosition");
  const [isToolbarCollapsed, setIsToolbarCollapsedStore] = useWorkspaceSetting("cleanToolbarCollapsed");

  const setToolbarPosition = useCallback(
    (update: SetStateAction<ToolbarPosition>) => {
      const next =
        typeof update === "function"
          ? update(getWorkspaceSetting("cleanToolbarPosition"))
          : update;
      setToolbarPositionStore(next);
    },
    [setToolbarPositionStore],
  );

  const setIsToolbarCollapsed = useCallback(
    (update: SetStateAction<boolean>) => {
      const next =
        typeof update === "function"
          ? update(getWorkspaceSetting("cleanToolbarCollapsed"))
          : update;
      setIsToolbarCollapsedStore(next);
    },
    [setIsToolbarCollapsedStore],
  );

  // Hydrate custom fonts on mount
  useEffect(() => {
    void hydrateStoredCustomFonts();
  }, []);

  const toggleToolbarPosition = useCallback(() => {
    const next: ToolbarPosition =
      getWorkspaceSetting("cleanToolbarPosition") === "top" ? "bottom" : "top";
    setToolbarPositionStore(next);
  }, [setToolbarPositionStore]);

  const toggleToolbarCollapsed = useCallback(() => {
    setIsToolbarCollapsedStore(!getWorkspaceSetting("cleanToolbarCollapsed"));
  }, [setIsToolbarCollapsedStore]);

  // Reset focus toolbar visibility whenever entering focus mode
  const [prevFocusMode, setPrevFocusMode] = useState(isFocusMode);
  if (isFocusMode !== prevFocusMode) {
    setPrevFocusMode(isFocusMode);
    if (isFocusMode) {
      setIsFocusToolbarVisible(false);
    }
  }

  const toggleFocusMode = useCallback(() => {
    setIsFocusMode((prev) => !prev);
  }, []);

  const exitFocusMode = useCallback(() => {
    setIsFocusMode(false);
  }, []);

  const toggleFocusToolbar = useCallback(() => {
    setIsFocusMode((focus) => {
      if (focus) {
        setIsFocusToolbarVisible((prev) => !prev);
      } else {
        toggleToolbarCollapsed();
      }
      return focus;
    });
  }, [toggleToolbarCollapsed]);

  const toggleViewLayout = useCallback(() => {
    setViewLayout((prev) => (prev === "single" ? "scroll" : "single"));
  }, []);

  const toggleSplitView = useCallback(() => {
    setIsSplitView((prev) => !prev);
  }, []);

  const toggleMobileMenu = useCallback(() => {
    setIsMobileMenuOpen((prev) => !prev);
  }, []);

  const closeMobileMenu = useCallback(() => {
    setIsMobileMenuOpen(false);
  }, []);

  const toggleThumbnailsCollapse = useCallback(() => {
    setIsThumbnailsCollapsed((prev) => !prev);
  }, []);

  return {
    workspaceLayer,
    setWorkspaceLayer,
    viewLayout,
    setViewLayout,
    toggleViewLayout,
    isSplitView,
    setIsSplitView,
    toggleSplitView,
    isMobileMenuOpen,
    setIsMobileMenuOpen,
    toggleMobileMenu,
    closeMobileMenu,
    isThumbnailsCollapsed,
    setIsThumbnailsCollapsed,
    toggleThumbnailsCollapse,
    isFocusMode,
    setIsFocusMode,
    toggleFocusMode,
    exitFocusMode,
    isFocusToolbarVisible,
    setIsFocusToolbarVisible,
    toggleFocusToolbar,
    toolbarPosition,
    setToolbarPosition,
    toggleToolbarPosition,
    isToolbarCollapsed,
    setIsToolbarCollapsed,
    toggleToolbarCollapsed,
  };
}
