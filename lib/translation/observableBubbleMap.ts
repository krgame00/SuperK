import type { TranslatedBubble } from "@/lib/translationOverlay";

export const EMPTY_BUBBLE_MAP: ReadonlyMap<string, TranslatedBubble[]> = new Map();

export class ObservableBubbleMap extends Map<string, TranslatedBubble[]> {
  private readonly listeners = new Set<() => void>();
  private snapshot: ReadonlyMap<string, TranslatedBubble[]> = new Map();
  private dirty = false;

  private notify(): void {
    this.dirty = true;
    for (const listener of this.listeners) {
      listener();
    }
  }

  override set(key: string, value: TranslatedBubble[]): this {
    super.set(key, value);
    this.notify();
    return this;
  }

  override delete(key: string): boolean {
    const removed = super.delete(key);
    if (removed) this.notify();
    return removed;
  }

  override clear(): void {
    if (this.size === 0) return;
    super.clear();
    this.notify();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): ReadonlyMap<string, TranslatedBubble[]> => {
    if (this.dirty) {
      this.snapshot = new Map(this);
      this.dirty = false;
    }
    return this.snapshot;
  };
}
