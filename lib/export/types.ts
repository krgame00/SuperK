// Shared export page contract (leaf type module so lib/export/* never imports from hooks/)

import type { PageExportSource } from "./pageSource";

export type WorkspaceExportPage = {
  id?: string;
  url: string;
  name: string;
  originUrl?: string;
  readerImageUrl?: string;
  exportSource?: PageExportSource;
  exportExcluded?: boolean;
  sourceFingerprint?: string;
  imageHash?: string;
  duplicatePolicy?: "shared" | "independent";
  duplicateOfPageId?: string;
};
