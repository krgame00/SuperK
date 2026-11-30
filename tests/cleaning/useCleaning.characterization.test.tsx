import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import {
  findRecoveredRegionId,
  useCleaning,
} from "@/hooks/useCleaning";
import {
  CleaningClientError,
  createCleaningJob,
  getCleaningJob,
  getCleaningResult,
  retryCleaningRegion,
} from "@/lib/cleaning/client";
import type { CleaningRegion } from "@/lib/cleaning/types";
import {
  loadCleaningResultsMetadata,
  saveCleaningResultMetadata,
} from "@/lib/projectStore";

vi.mock("@/lib/cleaning/client", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/lib/cleaning/client")>();
  return {
    ...original,
    createCleaningJob: vi.fn(),
    getCleaningJob: vi.fn(),
    getCleaningResult: vi.fn(),
    retryCleaningRegion: vi.fn(),
  };
});

vi.mock("@/lib/projectStore", () => ({
  deleteAsset: vi.fn().mockResolvedValue(undefined),
  loadCleaningResultAssets: vi.fn().mockResolvedValue({
    cleanBlob: null,
    maskBlob: null,
    reviewMaskBlob: null,
    protectedMaskBlob: null,
  }),
  loadCleaningResultsMetadata: vi.fn(),
  saveCleaningAssets: vi.fn().mockResolvedValue({}),
  saveCleaningResultMetadata: vi.fn(),
}));

const mockLocalStorage = (() => {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      values.set(key, String(value));
    },
  } satisfies Storage;
})();

const makeRegion = (
  id: string,
  rect: { x: number; y: number; width: number; height: number },
  overrides: Partial<CleaningRegion> = {},
): CleaningRegion => ({
  id,
  rect,
  route: "flat",
  confidence: 0.9,
  status: "repaired",
  residualScore: 0,
  damageScore: 0,
  pageRole: "comic",
  textRole: "dialogue",
  eligibilityConfidence: 0.85,
  automaticAction: "clean",
  protectionReasons: [],
  ...overrides,
});

const cleaningResultWithReview = {
  cleaningMode: "safe" as const,
  jobId: "job-char-1",
  sourceHash: "b".repeat(64),
  width: 8,
  height: 8,
  cleanAsset: "/api/clean/v1/jobs/job-char-1/assets/clean.png",
  maskAsset: "/api/clean/v1/jobs/job-char-1/assets/mask.png",
  reviewMaskAsset: "/api/clean/v1/jobs/job-char-1/assets/review-mask.png",
  protectedMaskAsset: "/api/clean/v1/jobs/job-char-1/assets/protected-mask.png",
  regions: [
    makeRegion(
      "r-review",
      { x: 10, y: 10, width: 20, height: 12 },
      {
        status: "needs_review",
        textRole: "review",
        confidence: 0.4,
        protectionReasons: ["low-confidence"],
      },
    ),
  ],
  timingsMs: { total: 10 },
  pipelineVersion: "2.3.1-enclosed-backing",
  awaitingReview: true,
};

beforeEach(() => {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: mockLocalStorage,
  });
  if (typeof window !== "undefined") {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: mockLocalStorage,
    });
  }
  mockLocalStorage.clear();
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.mocked(createCleaningJob).mockReset();
  vi.mocked(getCleaningJob).mockReset();
  vi.mocked(getCleaningResult).mockReset();
  vi.mocked(retryCleaningRegion).mockReset();
  vi.mocked(loadCleaningResultsMetadata).mockResolvedValue(new Map());
  vi.mocked(saveCleaningResultMetadata).mockResolvedValue();
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn().mockResolvedValue({ width: 8, height: 8, close: vi.fn() }),
  );
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    const asset = new Blob(["asset"], { type: "image/png" });
    return {
      ok: true,
      status: 200,
      blob: async () => asset,
    } as Response;
  });
  let urlSeq = 0;
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => `blob:char-${++urlSeq}`),
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: vi.fn(),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("exposes the full public useCleaning contract keys", () => {
  const { result } = renderHook(() =>
    useCleaning({ pages: [], currentPage: 0 }),
  );
  expect(Object.keys(result.current).sort()).toEqual(
    [
      "cacheRevision",
      "cancelPolling",
      "cleanCurrentPage",
      "cleanPage",
      "cleanupResidues",
      "clearTextlessCleanResult",
      "confirmAllPageRemnants",
      "confirmArtworkCandidate",
      "confirmHumanImageInspection",
      "currentRemnantReview",
      "currentResult",
      "error",
      "getCurrentRemnantReview",
      "progress",
      "recheckPageRemnants",
      "registerTextlessCleanResult",
      "remnantReviews",
      "resolveMaskRegion",
      "resultsByPage",
      "retryRegion",
      "setPageRemnantTextEvidence",
      "unconfirmArtworkCandidate",
    ].sort(),
  );
});

test("findRecoveredRegionId matches exact ID, recovers shifted high-IoU region, and rejects distant shifts", () => {
  const prev = makeRegion("r1", { x: 100, y: 100, width: 80, height: 40 });
  expect(
    findRecoveredRegionId(prev, [makeRegion("r1", { x: 100, y: 100, width: 80, height: 40 })], "r1"),
  ).toBe("r1");

  const slightlyShifted = makeRegion("r2", { x: 104, y: 102, width: 80, height: 40 });
  expect(findRecoveredRegionId(prev, [slightlyShifted], "r1")).toBe("r2");

  const farShifted = makeRegion("r3", { x: 180, y: 180, width: 80, height: 40 });
  expect(findRecoveredRegionId(prev, [farShifted], "r1")).toBeUndefined();
});

test("cancelPolling stops active polling, clears progress, and leaves error unset", async () => {
  vi.mocked(createCleaningJob).mockResolvedValue({
    jobId: "job-poll",
    status: "queued",
    stage: "queued",
  });
  vi.mocked(getCleaningJob).mockResolvedValue({
    jobId: "job-poll",
    status: "running",
    stage: "cleaning",
    progress: {
      stage: "cleaning",
      completedRegions: 1,
      totalRegions: 4,
      elapsedMs: 100,
    },
  });

  const { result } = renderHook(() =>
    useCleaning({ pages: ["blob:page-1"], currentPage: 0 }),
  );

  let caught: unknown;
  const promise = result.current
    .cleanPage("blob:page-1", new Blob(["page"], { type: "image/png" }))
    .catch((err) => {
      caught = err;
    });

  await act(async () => {
    await vi.advanceTimersByTimeAsync(600);
  });
  expect(result.current.progress).toBeDefined();

  act(() => {
    result.current.cancelPolling();
  });

  await act(async () => {
    await vi.advanceTimersByTimeAsync(600);
    await promise;
  });

  expect(caught).toBeInstanceOf(Error);
  expect(result.current.progress).toBeUndefined();
  expect(result.current.error).toBeUndefined();
  expect(result.current.resultsByPage.has("blob:page-1")).toBe(false);
});

test("cleanCurrentPage returns undefined when no page is selected and maps 404/503 errors cleanly", async () => {
  const emptyHook = renderHook(() =>
    useCleaning({ pages: [], currentPage: 0 }),
  );
  await expect(
    emptyHook.result.current.cleanCurrentPage(new Blob(["p"], { type: "image/png" })),
  ).resolves.toBeUndefined();

  vi.mocked(createCleaningJob).mockRejectedValueOnce(
    new CleaningClientError(404, "Job expired", "Reclean"),
  );
  const { result } = renderHook(() =>
    useCleaning({ pages: ["blob:page-1"], currentPage: 0 }),
  );

  let outcome: unknown = "sentinel";
  await act(async () => {
    outcome = await result.current.cleanCurrentPage(new Blob(["p"], { type: "image/png" }));
  });
  expect(outcome).toBeUndefined();
  expect(result.current.error?.recovery).toBe("reclean");
});

test("cleanPage rejects immediately when AbortSignal is already aborted", async () => {
  const controller = new AbortController();
  controller.abort();
  const { result } = renderHook(() =>
    useCleaning({ pages: ["blob:page-1"], currentPage: 0 }),
  );

  await expect(
    result.current.cleanPage(
      "blob:page-1",
      new Blob(["p"], { type: "image/png" }),
      false,
      controller.signal,
    ),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(createCleaningJob).not.toHaveBeenCalled();
});

test("confirmAllPageRemnants promotes uncertain regions and clears awaitingReview", async () => {
  vi.mocked(createCleaningJob).mockResolvedValue({
    jobId: "job-char-1",
    status: "succeeded",
    stage: "complete",
  });
  vi.mocked(getCleaningResult).mockResolvedValue(cleaningResultWithReview);

  const { result } = renderHook(() =>
    useCleaning({ pages: ["blob:page-1"], currentPage: 0 }),
  );

  await act(async () => {
    await result.current.cleanPage("blob:page-1", new Blob(["p"], { type: "image/png" }));
  });

  let approved = false;
  act(() => {
    approved = result.current.confirmAllPageRemnants("blob:page-1");
  });

  expect(approved).toBe(true);
  const stored = result.current.resultsByPage.get("blob:page-1");
  expect(stored?.awaitingReview).toBe(false);
  expect(stored?.regions[0]?.status).toBe("repaired");
  expect(stored?.regions[0]?.textRole).toBe("dialogue");
  expect(stored?.regions[0]?.maskApproved).toBe(true);
  expect(stored?.regions[0]?.confidence).toBe(0.95);
  expect(stored?.regions[0]?.protectionReasons).toEqual([]);
});

test("recheckPageRemnants, retryRegion, and cleanupResidues return safely on missing targets", async () => {
  const { result } = renderHook(() =>
    useCleaning({ pages: ["blob:page-1"], currentPage: 0 }),
  );

  await expect(
    result.current.recheckPageRemnants("blob:missing"),
  ).resolves.toBeUndefined();

  await expect(
    result.current.retryRegion(
      "missing-region",
      new Blob(["m"], { type: "image/png" }),
      "auto",
      "force-clean",
    ),
  ).resolves.toBeUndefined();
  expect(retryCleaningRegion).not.toHaveBeenCalled();

  await expect(
    result.current.cleanupResidues("blob:page-1", []),
  ).resolves.toBeUndefined();
});
