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

    // Hit-test the top area of the modal to prove the z-[60] header never intercepts clicks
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

    // Open Keyboard Shortcuts dialog (Shift+?) or toolbar button and verify zero overlap with StudioToolbar
    const shortcutsBtn = page.getByRole("button", { name: /คีย์ลัด|Shortcuts/i }).first();
    if (await shortcutsBtn.isVisible()) {
      await shortcutsBtn.click();
      const shortcutsDialog = page.getByRole("dialog", { name: /คีย์ลัด/i });
      await expect(shortcutsDialog).toBeVisible();

      const toolbarBox = await shortcutsBtn.boundingBox();
      const dialogBox = await shortcutsDialog.boundingBox();
      expect(rectsOverlap(toolbarBox, dialogBox)).toBe(false);

      await page.keyboard.press("Escape");
    }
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

    // Toggle Focus Mode via 'F' shortcut
    await page.keyboard.press("f");
    const zoomInBtn = page.getByRole("button", { name: /ขยาย|Zoom in/i }).first();
    const exportBtn = page.getByRole("button", { name: /ส่งออก|Export/i }).first();
    if ((await zoomInBtn.isVisible()) && (await exportBtn.isVisible())) {
      const zoomBox = await zoomInBtn.boundingBox();
      const exportBox = await exportBtn.boundingBox();
      expect(rectsOverlap(zoomBox, exportBox)).toBe(false);
    }
  });
});
