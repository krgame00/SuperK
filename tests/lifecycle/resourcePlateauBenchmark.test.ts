import { describe, expect, it } from "vitest";

import { PageBlobStoreClass } from "@/lib/lifecycle/pageBlobStore";
import { WorkspaceResourceManager } from "@/lib/lifecycle/workspaceResourceManager";

describe("Resource Budget Integration & Memory Plateau Benchmark (Ticket PR-4 / ADR 0013)", () => {
  describe("Optimized Bounded Resource Budget with Warm Neighborhood", () => {
    it("verifies PageBlobStore manages blob lifecycle without leaks", () => {
      const store = new PageBlobStoreClass();
      const mockBlob = new Blob(["dummy manga content"], { type: "image/png" });

      const entry = store.set("p-1", mockBlob);
      expect(entry.sizeBytes).toBe(mockBlob.size);
      expect(store.has("p-1")).toBe(true);
      expect(store.get("p-1")).toBe(mockBlob);

      const url = store.getOrCreateObjectUrl("p-1");
      expect(url).toBeDefined();

      const revoked = store.revokeObjectUrl("p-1");
      expect(revoked).toBe(true);

      store.delete("p-1");
      expect(store.has("p-1")).toBe(false);
      expect(store.size()).toBe(0);
    });

    it("WorkspaceResourceManager keeps warm renders and drops cold renders for recomputation", () => {
      const manager = new WorkspaceResourceManager({ minCapMB: 10, maxCapMB: 10 });
      const pageIds = Array.from({ length: 20 }, (_, i) => `page_${i}`);

      // Set active navigation to page 5 (Warm set: [4, 5, 6])
      manager.updateNavigation(pageIds, 5);

      expect(manager.isWarm("page_4")).toBe(true);
      expect(manager.isWarm("page_5")).toBe(true);
      expect(manager.isWarm("page_6")).toBe(true);
      expect(manager.isWarm("page_0")).toBe(false);
      expect(manager.isWarm("page_19")).toBe(false);

      // Register rendered images across multiple pages
      // Each ~3 MB -> 4 pages = 12 MB (exceeds 10 MB budget)
      manager.registerResource("page_0", "translated-render", "data:rendered-0", 3 * 1024 * 1024);
      manager.registerResource("page_1", "translated-render", "data:rendered-1", 3 * 1024 * 1024);
      manager.registerResource("page_4", "translated-render", "data:rendered-4", 3 * 1024 * 1024);
      manager.registerResource("page_5", "translated-render", "data:rendered-5", 3 * 1024 * 1024);

      // Warm pages (4 and 5) MUST remain resident in memory!
      expect(manager.hasResource("page_4", "translated-render")).toBe(true);
      expect(manager.hasResource("page_5", "translated-render")).toBe(true);

      // Cold page 0 must not survive in a second unbudgeted in-memory cache.
      expect(manager.hasResource("page_0", "translated-render")).toBe(false);

      // A miss makes the caller use its existing re-render path.
      const restored = manager.restoreRenderedImage("page_0", "default");
      expect(restored).toBeNull();
    });

    it("does not restore an in-memory render from another revision", () => {
      const manager = new WorkspaceResourceManager({ minCapMB: 10, maxCapMB: 10 });
      manager.registerRenderedImage("p1", "rev-1", "data:old", 100);
      expect(manager.restoreRenderedImage("p1", "rev-2")).toBeNull();
    });

    it("restores the render when the signature matches", () => {
      const manager = new WorkspaceResourceManager({ minCapMB: 10, maxCapMB: 10 });
      manager.registerRenderedImage("p1", "rev-2", "data:new", 100);
      expect(manager.restoreRenderedImage("p1", "rev-2")).toBe("data:new");
    });

    it("does not restore an evicted render from another revision", () => {
      const manager = new WorkspaceResourceManager({ minCapMB: 2, maxCapMB: 2 });
      // Evict p1 by filling budget
      manager.registerRenderedImage("p1", "rev-1", "data:old-render", 1.5 * 1024 * 1024);
      manager.registerRenderedImage("p2", "rev-1", "data:other-render", 1.5 * 1024 * 1024);

      // p1 is now evicted.
      // Attempting to restore with "rev-2" must return null
      expect(manager.restoreRenderedImage("p1", "rev-2")).toBeNull();
    });
  });
});
