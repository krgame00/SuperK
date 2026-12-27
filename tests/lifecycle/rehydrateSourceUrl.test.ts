import { afterEach, describe, expect, it, vi } from "vitest";
import { pageBlobStore } from "@/lib/lifecycle/pageBlobStore";
import { workspaceResourceManager } from "@/lib/lifecycle/workspaceResourceManager";

describe("workspaceResourceManager.rehydrateSourceUrl", () => {
  afterEach(() => {
    workspaceResourceManager.clear();
    vi.restoreAllMocks();
  });

  it("rehydrates an evicted source URL from pageBlobStore", () => {
    const createSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:http://127.0.0.1:3000/rehydrated-1");

    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: "image/png" });
    pageBlobStore.set("pg-evicted", blob, "image/png");

    const rehydrated = workspaceResourceManager.rehydrateSourceUrl("pg-evicted");
    expect(rehydrated).toBe("blob:http://127.0.0.1:3000/rehydrated-1");
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(workspaceResourceManager.getResource("pg-evicted", "source")).toBe(rehydrated);
  });
});
