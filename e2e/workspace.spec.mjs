import { expect, test } from "@playwright/test";

// Minimal 1x1 white PNG for fast real-browser upload tests
const TINY_PNG_BUFFER = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC",
  "base64",
);
// Distinct 1x1 black PNG so multi-page tests do not trigger DuplicatePagesModal
const TINY_BLACK_PNG_BUFFER = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC",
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

  test("5. desktop docks PageFilmstrip as a full-height left vertical rail clear of StudioToolbar", async ({ page }) => {
    await page.goto("/");
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles([
      { name: "e2e-left-01.png", mimeType: "image/png", buffer: TINY_PNG_BUFFER },
      { name: "e2e-left-02.png", mimeType: "image/png", buffer: TINY_BLACK_PNG_BUFFER },
    ]);

    await expect(page.locator("#pageContainer img")).toBeVisible();

    const rail = page.getByRole("region", { name: "รายการหน้ามังงะและเครื่องมือจัดการหน้า" });
    const studioToolbar = page.getByLabel("แถบเครื่องมือสตูดิโอ");
    await expect(rail).toBeVisible();
    await expect(studioToolbar).toBeVisible();

    const viewport = page.viewportSize();
    const railBox = await rail.boundingBox();
    const toolbarBox = await studioToolbar.boundingBox();
    expect(railBox).not.toBeNull();
    expect(toolbarBox).not.toBeNull();

    // Left-edge vertical rail extending full workspace height to bottom edge
    expect(railBox.x).toBeLessThan(4);
    expect(railBox.height).toBeGreaterThan(railBox.width * 3);
    expect(railBox.y + railBox.height).toBeGreaterThanOrEqual(viewport.height - 2);

    // StudioToolbar sits cleanly to the right of the left rail with zero overlap
    expect(toolbarBox.x).toBeGreaterThanOrEqual(railBox.x + railBox.width - 1);
    expect(rectsOverlap(railBox, toolbarBox)).toBe(false);

    // Zoom toolbar sits right near the bottom edge (no bottom filmstrip eating height)
    const zoomToolbar = page.getByRole("toolbar", { name: "เครื่องมือซูมและย่อขยายภาพ" });
    const zoomBox = await zoomToolbar.boundingBox();
    expect(zoomBox).not.toBeNull();
    expect(zoomBox.y + zoomBox.height).toBeGreaterThanOrEqual(viewport.height - 40);

    // Collapsing the left rail narrows it and shifts StudioToolbar left cleanly
    await page.getByRole("button", { name: "ซ่อนแถบหน้าตัวอย่าง" }).click();
    await page.waitForTimeout(200);
    const collapsedRailBox = await rail.boundingBox();
    const shiftedToolbarBox = await studioToolbar.boundingBox();
    expect(collapsedRailBox.width).toBeLessThan(railBox.width - 40);
    expect(shiftedToolbarBox.x).toBeLessThan(toolbarBox.x - 40);
    expect(rectsOverlap(collapsedRailBox, shiftedToolbarBox)).toBe(false);
  });

  test("6. mobile 375x812 keeps zero horizontal overflow, unclipped brand heading, and accessible menu dialog", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/");
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles([
      { name: "e2e-mobile-01.png", mimeType: "image/png", buffer: TINY_PNG_BUFFER },
      { name: "e2e-mobile-02.png", mimeType: "image/png", buffer: TINY_BLACK_PNG_BUFFER },
    ]);

    await expect(page.locator("#pageContainer img")).toBeVisible();

    const layoutCheck = await page.evaluate(() => {
      const h1 = document.querySelector("header h1");
      const header = document.querySelector("header");
      return {
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        brandText: h1?.innerText.replace(/\s+/g, "") ?? "",
        h1FitsHeader: Boolean(h1 && header && h1.getBoundingClientRect().right <= header.getBoundingClientRect().right),
      };
    });
    expect(layoutCheck.overflowX).toBeLessThanOrEqual(0);
    expect(layoutCheck.brandText).toContain("SuperK");
    expect(layoutCheck.h1FitsHeader).toBe(true);

    await page.getByRole("button", { name: "เปิดเมนู" }).click();
    const drawer = page.getByRole("dialog", { name: "เมนูหลัก SuperK" });
    await expect(drawer).toBeVisible();
    await expect(drawer).toHaveAttribute("aria-modal", "true");

    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
  });

  test("7. reloading after upload offers saved session recovery and restores the workspace", async ({ page }) => {
    await page.goto("/");
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles({
      name: "e2e-reload-01.png",
      mimeType: "image/png",
      buffer: TINY_PNG_BUFFER,
    });

    await expect(page.locator("#pageContainer img")).toBeVisible();
    // Wait deterministically for IndexedDB autosave commit rather than a fixed sleep (QA-F06).
    await expect(page.locator('[data-save-status="saved"]')).toBeAttached({ timeout: 8000 });

    await page.reload();
    const restoreBtn = page.getByRole("button", { name: /คืนค่างานเดิม/i });
    await expect(restoreBtn).toBeVisible();

    await restoreBtn.click();
    await expect(page.locator("#pageContainer img")).toBeVisible();
  });

  test("8. desktop header menus render unclipped via portal, blob fonts pass CSP, and Settings stays fixed", async ({ page }) => {
    const cspViolations = [];
    await page.exposeFunction("reportE2ECsp", (v) => cspViolations.push(v));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.evaluate(() => {
      document.addEventListener("securitypolicyviolation", (e) => {
        window.reportE2ECsp(`${e.violatedDirective} blocked ${e.blockedURI}`);
      });
    });

    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles({
      name: "e2e-menus-01.png",
      mimeType: "image/png",
      buffer: TINY_PNG_BUFFER,
    });
    await expect(page.locator("#pageContainer img")).toBeVisible();

    const desktopHeader = page.locator("[data-workspace-header-desktop]");
    for (const label of ["ตัวเลือกการแปล", "ส่งออก", "เครื่องมือ"]) {
      await desktopHeader.getByRole("button", { name: label, exact: true }).click();
      const menu = page.getByRole("menu");
      await expect(menu).toBeVisible();
      const box = await menu.boundingBox();
      expect(box, label).not.toBeNull();
      expect(box.height, label).toBeGreaterThanOrEqual(120);
      expect(box.y + box.height, label).toBeGreaterThan(160);
      const hitInside = await page.evaluate(
        ({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('[role="menu"]')),
        { x: box.x + box.width / 2, y: box.y + Math.min(box.height - 16, 100) },
      );
      expect(hitInside, label).toBe(true);
      if (label === "เครื่องมือ") {
        await page.getByRole("menuitem", { name: "ตั้งค่า API, ฟอนต์, คำศัพท์" }).click();
        const dialog = page.getByRole("dialog").first();
        await expect(dialog).toBeVisible();
        const position = await dialog.evaluate((el) => getComputedStyle(el).position);
        expect(position).toBe("fixed");
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
      } else {
        await page.keyboard.press("Escape");
        await expect(menu).toBeHidden();
      }
    }

    await desktopHeader.getByRole("button", { name: "ขนาดข้อความ", exact: true }).click();
    const sizeSelect = page.getByRole("combobox", { name: "เลือกจุดปรับขนาด" });
    await expect(sizeSelect).toBeVisible();
    const sizeBox = await sizeSelect.boundingBox();
    expect(sizeBox).not.toBeNull();
    expect(sizeBox.y).toBeGreaterThan(40);
    await page.keyboard.press("Escape");

    await page.evaluate(() => {
      const blob = new Blob([new Uint8Array([0, 1, 0, 0])], { type: "font/ttf" });
      const url = URL.createObjectURL(blob);
      const st = document.createElement("style");
      st.textContent = `@font-face { font-family: "E2ECspProbe"; src: url("${url}"); } .e2e-csp-probe { font-family: "E2ECspProbe"; }`;
      document.head.appendChild(st);
      const el = document.createElement("div");
      el.className = "e2e-csp-probe";
      el.textContent = "A";
      document.body.appendChild(el);
    });
    await page.waitForTimeout(300);
    expect(cspViolations).toEqual([]);
  });
});
