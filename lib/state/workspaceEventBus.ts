/**
 * Typed event bus wrapping `window` CustomEvents (`superk:*`).
 * Centralizes event names and payload shapes so publishers and subscribers
 * cannot drift or rely on raw `as CustomEvent` casts.
 */

export interface WorkspaceEventMap {
  "superk:bubble-selected": { bubbleId?: string; [key: string]: unknown } | null;
  "superk:inspector-toggle": { isOpen: boolean };
  "superk:remnant-toggle": { open: boolean };
  "superk:remnant-state": { hasFindings: boolean; openCount?: number };
  "superk:overlay-adjustments": { pageKey?: string; action?: "save" | "clear" };
  "superk:request-overlay-refresh": { pageUrl?: string } | undefined;
  "superk:focus-candidate-region": { candidateId?: string; box?: number[] };
  "superk:model-preference": { engine: string; model?: string };
  "superk:sfx-policy": "ignore" | "preserve" | "translate";
  "superk:export-image-format": "png" | "jpeg" | "webp";
  "superk:auto-proceed-review": boolean;
  "superk:auto-learn-glossary": boolean;
  "superk:auto-fit-contour": boolean;
  "superk:parallel-pages": number;
  "superk:batch-complete": { succeeded: number; failed: number };
  "superk:user-cancel": { reason?: string } | undefined;
  "superk:unmount": undefined;
}

export type WorkspaceEventName = keyof WorkspaceEventMap;

export function emitWorkspaceEvent<K extends WorkspaceEventName>(
  name: K,
  // `undefined extends P` (not `P extends undefined`) so payloads typed
  // `X | undefined` may be omitted at the call site — required by events
  // like "superk:request-overlay-refresh".
  ...args: undefined extends WorkspaceEventMap[K]
    ? [detail?: WorkspaceEventMap[K]]
    : [detail: WorkspaceEventMap[K]]
): void {
  if (typeof window === "undefined") return;
  const detail = args[0];
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

export function onWorkspaceEvent<K extends WorkspaceEventName>(
  name: K,
  handler: (detail: WorkspaceEventMap[K]) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const listener = (event: Event) => {
    handler((event as CustomEvent<WorkspaceEventMap[K]>).detail);
  };
  window.addEventListener(name, listener);
  return () => {
    window.removeEventListener(name, listener);
  };
}
