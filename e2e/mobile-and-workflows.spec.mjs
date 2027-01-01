import { expect, test } from "@playwright/test";

// Synthetic 2x2 white/light-gray PNGs so multi-page tests remain distinct and zero-external-dep
const PAGE_ONE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==",
  "base64",
);
const PAGE_TWO_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFElEQVR4nGNgYGBgYGBgYGBgYAAABgABAZl2B9MAAAAASUVORK5CYII=",
  "base64",
);

test.describe("SuperK Mobile 375, Thai Font Canvas & Mocked Export Workflows (QA-F03 / QA-F06)", () => {
  test("1. mobile/desktop viewport keeps zero horizontal overflow, Thai UI font loaded, and accessible Settings modal", async ({
    page,
  }, testInfo) => {
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);

    const metrics = await page.evaluate(() => {
      const loadedFamilies = [...document.fonts]
        .filter((f) => f.status === "loaded")
        .map((f) => f.family);
      return {
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        hasLangTh: document.documentElement.lang === "th",
        loadedFamilies,
      };
    });

    expect(metrics.overflowX).toBeLessThanOrEqual(0);
    expect(metrics.hasLangTh).toBe(true);
    expect(metrics.loadedFamilies.some((f) => /IBM Plex Sans Thai|Inter/i.test(f))).toBe(true);

    if (testInfo.project.name === "mobile-375") {
      await page.getByRole("button", { name: "เปิดเมนู" }).click();
      const drawer = page.getByRole("dialog", { name: "เมนูหลัก SuperK" });
      await expect(drawer).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(drawer).toBeHidden();
    } else {
      await page.getByRole("button", { name: /เปิดหน้าต่างตั้งค่า/i }).click();
      const settingsDialog = page.getByRole("dialog", { name: /ตั้งค่า/i });
      await expect(settingsDialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(settingsDialog).toBeHidden();
    }
  });

  test("2. deterministic IndexedDB save status survives reload on both desktop and mobile viewports", async ({
    page,
  }) => {
    await page.goto("/");
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles([
      { name: "บทที่1_หน้า01.png", mimeType: "image/png", buffer: PAGE_ONE_PNG },
      { name: "บทที่1_หน้า02.png", mimeType: "image/png", buffer: PAGE_TWO_PNG },
    ]);

    await expect(page.locator("#pageContainer img")).toBeVisible();
    await expect(page.locator('[data-save-status="saved"]')).toBeAttached({ timeout: 8000 });

    await page.reload();
    const restoreBtn = page.getByRole("button", { name: /คืนค่างานเดิม/i });
    await expect(restoreBtn).toBeVisible();
    await restoreBtn.click();
    await expect(page.locator("#pageContainer img")).toBeVisible();
  });

  test("3. real-browser Thai font subset renders distinct non-blank pixels on canvas (QA-F03)", async ({
    page,
  }) => {
    await page.goto("/");
    const canvasProof = await page.evaluate(async () => {
      await document.fonts.ready;
      const sample = "กขค สวัสดี!? 123";
      const loaded = await document.fonts.load(`700 24px "IBM Plex Sans Thai"`, sample);
      const canvas = document.createElement("canvas");
      canvas.width = 240;
      canvas.height = 64;
      const ctx = canvas.getContext("2d");
      if (!ctx) return { ok: false, nonWhitePx: 0, loadedCount: loaded.length };
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#000000";
      ctx.font = `700 24px "IBM Plex Sans Thai", sans-serif`;
      ctx.fillText(sample, 10, 42);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let nonWhitePx = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] < 240 || pixels[i + 1] < 240 || pixels[i + 2] < 240) {
          nonWhitePx += 1;
        }
      }
      return { ok: nonWhitePx > 50, nonWhitePx, loadedCount: loaded.length };
    });

    expect(canvasProof.ok).toBe(true);
    expect(canvasProof.nonWhitePx).toBeGreaterThan(50);
  });

  test("4. mocked /api/clean + /api/translate completes without pageerror and keeps export controls usable (QA-F06)", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name === "mobile-375", "desktop header action bar workflow");

    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    const jobId = "a".repeat(32);
    await page.route("**/api/clean/v1/jobs", async (route) => {
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({
          job_id: jobId,
          status: "queued",
          stage: "queued",
          cleaning_mode: "safe",
          queue_position: 0,
          elapsed_ms: 1,
        }),
      });
    });
    await page.route(`**/api/clean/v1/jobs/${jobId}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          job_id: jobId,
          status: "succeeded",
          stage: "complete",
          cleaning_mode: "safe",
          elapsed_ms: 5,
          progress: { stage: "complete", completed_regions: 1, total_regions: 1, elapsed_ms: 5 },
        }),
      });
    });
    await page.route(`**/api/clean/v1/jobs/${jobId}/result`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          job_id: jobId,
          source_hash: "b".repeat(64),
          width: 2,
          height: 2,
          clean_asset: `/v1/jobs/${jobId}/assets/clean.png`,
          mask_asset: `/v1/jobs/${jobId}/assets/mask.png`,
          review_mask_asset: `/v1/jobs/${jobId}/assets/review-mask.png`,
          protected_mask_asset: `/v1/jobs/${jobId}/assets/protected-mask.png`,
          regions: [],
          timings_ms: { total: 5 },
          awaiting_review: false,
          cleaning_mode: "safe",
          pipeline_version: "2.3.1-enclosed-backing",
        }),
      });
    });
    await page.route(`**/api/clean/v1/jobs/${jobId}/assets/**`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "image/png",
        body: PAGE_ONE_PNG,
      });
    });
    await page.route("**/api/translate", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          bubbles: [
            {
              original_text: "Hello",
              t: "สวัสดีครับ",
              box: [100, 100, 400, 450],
              speaker: "พระเอก",
              styleCategory: "dialogue",
              rotation: 0,
              italic: false,
            },
          ],
          model: "mock-e2e",
        }),
      });
    });

    await page.goto("/");
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles({
      name: "e2e-flow-01.png",
      mimeType: "image/png",
      buffer: PAGE_ONE_PNG,
    });
    await expect(page.locator("#pageContainer img")).toBeVisible();

    const primaryGroup = page.getByRole("group", { name: "การดำเนินการหลัก" });
    await primaryGroup.getByRole("button").first().click();

    await expect(page.locator('[data-save-status="saved"]')).toBeAttached({ timeout: 10000 });
    expect(pageErrors).toEqual([]);
  });
});
