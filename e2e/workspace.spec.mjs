import { expect, test } from "@playwright/test";

// Minimal 1x1 white PNG for fast real-browser upload tests
const TINY_PNG_BUFFER = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC",
  "base64",
);

function rectsOverlap(a, b) {
  if (!a || !b) return false;
  return !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
}

test.describe("SuperK Workspace Real-Browser UI & Layout Invariants", () => {
  test("1. boots cleanly with zero uncaught page errors", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto("/");
    await expect(page.locator("header")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("2. Settings modal sits above Workspace header and close button is clickable", async ({ page }) => {
    await page.goto("/");
    const settingsBtn = page.getByRole("button", { name: /ตั้งค่า|Settings/i }).first();
    await settingsBtn.click();

    const dialog = page.getByRole("dialog").first();
    await expect(dialog).toBeVisible();

    // Hit-test the top area of the modal to prove the Workspace header never intercepts clicks
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    const topElementIsInsideDialog = await page.evaluate(
      ({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        return Boolean(el && el.closest('[role="dialog"]'));
      },
      { x: box.x + box.width / 2, y: box.y + 20 },
    );
    expect(topElementIsInsideDialog).toBe(true);

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("3. uploading a manga page renders image and keeps StudioToolbar clear of dialogs", async ({ page }) => {
    await page.goto("/");
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles({
      name: "e2e-page-01.png",
      mimeType: "image/png",
      buffer: TINY_PNG_BUFFER,
    });

    await expect(page.locator("#pageContainer img")).toBeVisible();

    // StudioToolbar is visible on both lg (1024px) and xl (1440px) projects — assert strictly (no silent skip)
    const studioToolbar = page.getByLabel("แถบเครื่องมือสตูดิโอ");
    await expect(studioToolbar).toBeVisible();

    const shortcutsBtn = studioToolbar.getByRole("button", { name: "ดูคีย์ลัด" });
    await expect(shortcutsBtn).toBeVisible();
    await shortcutsBtn.click();

    const shortcutsDialog = page.getByRole("dialog", { name: /คีย์ลัด/i });
    await expect(shortcutsDialog).toBeVisible();

    const toolbarBox = await studioToolbar.boundingBox();
    const dialogBox = await shortcutsDialog.boundingBox();
    expect(toolbarBox).not.toBeNull();
    expect(dialogBox).not.toBeNull();
    expect(rectsOverlap(toolbarBox, dialogBox)).toBe(false);

    await page.keyboard.press("Escape");
    await expect(shortcutsDialog).toBeHidden();
  });

  test("4. Focus Mode keeps Quick Export and PageZoomToolbar non-overlapping", async ({ page }) => {
    await page.goto("/");
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles({
      name: "e2e-focus-01.png",
      mimeType: "image/png",
      buffer: TINY_PNG_BUFFER,
    });
    await expect(page.locator("#pageContainer img")).toBeVisible();

    // Enter Focus Mode and reveal the Focus toolbar so Quick Export mounts
    await page.keyboard.press("f");
    const showFocusToolbarBtn = page.getByRole("button", { name: "แสดงแถบเครื่องมือคลีน (Ctrl+B)" });
    await expect(showFocusToolbarBtn).toBeVisible();
    await showFocusToolbarBtn.click();

    const zoomInBtn = page.getByRole("button", { name: "ซูมเข้า" });
    const exportRegion = page.getByLabel("ตัวเลือกการส่งออก");
    await expect(zoomInBtn).toBeVisible();
    await expect(exportRegion).toBeVisible();

    const zoomBox = await zoomInBtn.boundingBox();
    const exportBox = await exportRegion.boundingBox();
    expect(zoomBox).not.toBeNull();
    expect(exportBox).not.toBeNull();
    expect(rectsOverlap(zoomBox, exportBox)).toBe(false);
  });
});
