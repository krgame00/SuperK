import { describe, expect, it, vi } from "vitest";
import { createObservableRef } from "@/lib/state/observableRef";
import { ObservableBubbleMap } from "@/lib/translation/observableBubbleMap";
import type { TranslatedBubble } from "@/lib/translationOverlay";

const bubble = (t: string): TranslatedBubble => ({ box: [0, 0, 10, 10], t });

describe("ObservableBubbleMap", () => {
  it("behaves as a Map with referentially stable cached snapshots until mutated", () => {
    const map = new ObservableBubbleMap();
    const listener = vi.fn();
    const unsubscribe = map.subscribe(listener);

    expect(map).toBeInstanceOf(Map);
    const snap0 = map.getSnapshot();
    expect(map.getSnapshot()).toBe(snap0);

    // No-op clear/delete must not notify or allocate a new snapshot
    map.clear();
    expect(map.delete("missing")).toBe(false);
    expect(listener).not.toHaveBeenCalled();
    expect(map.getSnapshot()).toBe(snap0);

    map.set("p1", [bubble("สวัสดี")]);
    expect(listener).toHaveBeenCalledTimes(1);
    const snap1 = map.getSnapshot();
    expect(snap1).not.toBe(snap0);
    expect(snap1.get("p1")?.[0].t).toBe("สวัสดี");
    expect(map.getSnapshot()).toBe(snap1);

    expect(map.delete("p1")).toBe(true);
    expect(listener).toHaveBeenCalledTimes(2);
    const snap2 = map.getSnapshot();
    expect(snap2.size).toBe(0);

    map.set("p2", [bubble("ลาก่อน")]);
    map.clear();
    expect(listener).toHaveBeenCalledTimes(4);
    expect(map.getSnapshot().size).toBe(0);

    unsubscribe();
    map.set("p3", [bubble("เงียบ")]);
    expect(listener).toHaveBeenCalledTimes(4);
  });
});

describe("createObservableRef", () => {
  it("notifies subscribers only when current changes by Object.is", () => {
    const ref = createObservableRef<{ count: number } | null>(null);
    const listener = vi.fn();
    const unsubscribe = ref.subscribe(listener);

    expect(ref.current).toBeNull();
    expect(ref.getSnapshot()).toBeNull();

    ref.current = null;
    expect(listener).not.toHaveBeenCalled();

    const next = { count: 1 };
    ref.current = next;
    expect(listener).toHaveBeenCalledTimes(1);
    expect(ref.current).toBe(next);
    expect(ref.getSnapshot()).toBe(next);

    ref.current = next;
    expect(listener).toHaveBeenCalledTimes(1);

    ref.current = null;
    expect(listener).toHaveBeenCalledTimes(2);
    expect(ref.getSnapshot()).toBeNull();

    unsubscribe();
    ref.current = { count: 2 };
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
