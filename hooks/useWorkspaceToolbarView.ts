"use client";

import { useState, useEffect, useCallback } from "react";
import { hydrateStoredCustomFonts } from "@/lib/customFonts";
import { getWorkspaceSetting, setWorkspaceSetting } from "@/lib/state/workspaceSettingsStore";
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
  const [toolbarPosition, setToolbarPosition] = useState<ToolbarPosition>("top");
  const [isToolbarCollapsed, setIsToolbarCollapsed] = useState(false);

  // Restore toolbar preferences from central settings store and hydrate custom fonts
  useEffect(() => {
    void hydrateStoredCustomFonts();
    setToolbarPosition(getWorkspaceSetting("cleanToolbarPosition"));
    setIsToolbarCollapsed(getWorkspaceSetting("cleanToolbarCollapsed"));
  }, []);

  const toggleToolbarPosition = useCallback(() => {
    setToolbarPosition((prev) => {
      const next: ToolbarPosition = prev === "top" ? "bottom" : "top";
      setWorkspaceSetting("cleanToolbarPosition", next);
      return next;
    });
  }, []);

  const toggleToolbarCollapsed = useCallback(() => {
    setIsToolbarCollapsed((prev) => {
      const next = !prev;
      setWorkspaceSetting("cleanToolbarCollapsed", next);
      return next;
    });
  }, []);

  // Reset focus toolbar visibility whenever entering focus mode
  useEffect(() => {
    if (isFocusMode) {
      setIsFocusToolbarVisible(false);
    }
  }, [isFocusMode]);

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
