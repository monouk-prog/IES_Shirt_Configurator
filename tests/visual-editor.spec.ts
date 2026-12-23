import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";

const pageErrors = new WeakMap<Page, string[]>();

async function enableDevMode(page: Page): Promise<void> {
  const jsonTab = page.locator("#tab-json");
  if (await jsonTab.isVisible()) return;
  await page.locator("#project-menu > summary").click();
  await page.locator("#btn-dev-mode").click();
  await expect(jsonTab).toBeVisible();
  await page.keyboard.press("Escape");
}

async function readConfig(page: Page): Promise<any> {
  return JSON.parse(await page.locator("#json-editor").inputValue());
}

async function setJson(page: Page, config: unknown): Promise<void> {
  await enableDevMode(page);
  await page.locator("#tab-json").click();
  await page.locator("#json-editor").fill(typeof config === "string" ? config : JSON.stringify(config, null, 2));
  await page.locator("#tab-design").click();
}

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.locator("#design-fields")).toHaveJSProperty("disabled", false);
  await expect(page.locator("#loading-overlay")).toHaveClass(/hidden/, { timeout: 30_000 });
});

test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page)).toEqual([]);
});

test("branding title, developer mode toggle, and default empty Design details", async ({ page }) => {
  await expect(page).toHaveTitle("IP Shirt Studio");
  await expect(page.locator("header.topbar h1")).toHaveText("Shirt Studio");
  await expect(page.locator("#tab-json")).toBeHidden();
  await expect(page.locator("#btn-toggle-uv")).toBeHidden();

  await enableDevMode(page);
  await expect(page.locator("#tab-json")).toBeVisible();
  await expect(page.locator("#btn-toggle-uv")).toBeVisible();

  // Default Design details are empty with placeholder suggestions
  await page.getByText("Design details", { exact: true }).click();
  await expect(page.locator("#field-meta-class_name")).toHaveValue("");
  await expect(page.locator("#field-meta-design_name")).toHaveValue("");
  await expect(page.locator("#field-meta-authors")).toHaveValue("");
});

test("clicking a meta.* warning in Checks opens Design details and focuses the field", async ({ page }) => {
  const drawer = page.locator("#validation-drawer");
  await drawer.locator("summary").click();
  const metaIssue = page.locator("#validation-list .issue.is-clickable", { hasText: "meta.class_name" }).first();
  await expect(metaIssue).toBeVisible();
  await metaIssue.click();
  await expect(page.locator("#field-meta-class_name")).toBeFocused();
});

test("portaled color popover, hex input, and HSL sliders synchronize with JSON", async ({ page }) => {
  const bodyField = page.locator(".design-field").filter({ hasText: /^Body/ }).first();
  const hexInput = bodyField.getByRole("textbox", { name: "Body hex code", exact: true });
  await hexInput.fill("#FF0000");
  expect((await readConfig(page)).colors.body).toBe("#FF0000");

  await bodyField.locator("button.rich-color-trigger").click();
  const popover = page.locator(".rich-color-popover:visible").first();
  await expect(popover).toBeVisible();
  await popover.getByRole("slider", { name: /hue/i }).fill("120");
  await expect(hexInput).toHaveValue("#00FF00");
  expect((await readConfig(page)).colors.body).toBe("#00FF00");
});

test("fabric selector, Show trim, and Separate collar & trim update JSON", async ({ page }) => {
  await page.getByRole("button", { name: "Polyester", exact: true }).click();
  expect((await readConfig(page)).fabric).toBe("polyester");

  const showTrim = page.locator("#field-colors-show_trim");
  await expect(showTrim).toBeChecked();
  await showTrim.uncheck();
  expect((await readConfig(page)).colors.show_trim).toBe(false);
  await showTrim.check();
  expect((await readConfig(page)).colors.show_trim).toBe(true);

  const splitTrim = page.locator("#toggle-separate-collar-trim");
  await splitTrim.check();
  expect(typeof (await readConfig(page)).colors.trim).toBe("string");
  await splitTrim.uncheck();
  expect((await readConfig(page)).colors.trim).toBeNull();
});

test("body gradient toggle, stop add, and Line styling zeroed defaults", async ({ page }) => {
  await page.locator("#field-colors-body_gradient-enabled").check();
  expect((await readConfig(page)).colors.body_gradient.enabled).toBe(true);

  await page.getByText("Line styling", { exact: true }).click();
  await page.locator(".line-zone-btn", { hasText: "Collar" }).click();
  await page.getByRole("button", { name: "+ Add collar line", exact: true }).click();
  const afterCollar = await readConfig(page);
  expect(afterCollar.patterns.lines).toEqual([
    expect.objectContaining({ target: "collar", thickness: 5.5, height: 65, rotation: 0, pitch: 0 }),
  ]);

  await page.locator(".line-zone-btn", { hasText: "Left Trim" }).click();
  await page.getByRole("button", { name: "+ Add left trim line", exact: true }).click();
  const afterTrim = await readConfig(page);
  expect(afterTrim.patterns.lines[1]).toMatchObject({ target: "left_trim", thickness: 0.5, height: 23, rotation: 0, pitch: 0 });
});

test("each area has independent positions, rotation (.slider-num-wrap), scale, and camera", async ({ page }) => {
  for (const [zone, camera] of [["front_left_chest", "front"], ["back", "back"], ["left_sleeve", "left"], ["right_sleeve", "right"]]) {
    await page.locator("#placement-zone").selectOption(zone);
    const panel = page.locator(`[data-zone="${zone}"]`);
    await panel.getByText("Position & rotation", { exact: true }).click();
    const prefix = `#field-placements-${zone}`;
    await page.locator(`${prefix}-offset-x`).fill("12.5");
    await page.locator(`${prefix}-offset-y`).fill("-18");
    await panel.getByRole("slider", { name: "Rotation slider", exact: true }).fill("45");
    await expect(page.locator(`${prefix}-rotation`)).toHaveValue("45");
    await page.locator(`${prefix}-scale`).fill("1.25");
    expect((await readConfig(page)).placements[zone]).toMatchObject({ offset: { x: 12.5, y: -18 }, rotation: 45, scale: 1.25 });
    await expect(page.locator(`[data-cam="${camera}"]`)).toHaveClass(/active/);
    await panel.getByRole("button", { name: "Reset position, scale & rotation" }).click();
    expect((await readConfig(page)).placements[zone]).toMatchObject({ offset: { x: 0, y: 0 }, rotation: 0, scale: 1 });
  }
});

test("unified block editor supports adding, reordering, and auto-layout / freeform toggle", async ({ page }) => {
  await page.locator("#placement-zone").selectOption("back");
  const panel = page.locator('[data-zone="back"]');
  const initialCount = await panel.locator(".block-card").count();
  expect(initialCount).toBeGreaterThanOrEqual(2);
  await expect(panel.locator(".block-drag-handle").first()).toBeVisible();

  // Auto layout toggle starts ON; switching OFF converts positions to center-origin freeform coordinates
  const autoToggle = page.locator("#toggle-layout-back");
  await expect(autoToggle).toBeChecked();
  await panel.locator("#field-back-padding_top").fill("12");
  await panel.getByRole("button", { name: "Align top center", exact: true }).click();
  expect((await readConfig(page)).placements.back).toMatchObject({ padding_top: 12, align_v: "top", align_h: "center" });

  await autoToggle.uncheck();
  const freeformConfig = await readConfig(page);
  expect(freeformConfig.placements.back.auto_layout).toBe(false);
  expect(typeof freeformConfig.placements.back.blocks[0].offset.y).toBe("number");
  await autoToggle.check();
  expect((await readConfig(page)).placements.back.auto_layout).toBe(true);

  await panel.getByRole("button", { name: "+ Add text box", exact: true }).click();
  await expect(panel.locator(".block-card")).toHaveCount(initialCount + 1);
  expect((await readConfig(page)).placements.back.blocks).toHaveLength(initialCount + 1);

  expect(await page.evaluate(() => document.fonts.check("800 16px Montserrat") && document.fonts.check("600 16px Inter"))).toBe(true);
});

test("invalid JSON disables controls and recovers without losing edits", async ({ page }) => {
  const original = await readConfig(page);
  for (const invalid of ['{ "colors": [', '{"colors":{},"placements":{"back":{"blocks":"bad"}}}']) {
    await setJson(page, invalid);
    await expect(page.locator("#design-fields")).toHaveJSProperty("disabled", true);
    await expect(page.locator("#visual-editor-status")).toBeVisible();
    await expect(page.getByRole("button", { name: "Open shirt.json", exact: true })).toBeVisible();
    await expect(page.locator("#json-editor")).toHaveValue(invalid);
  }
  await page.getByRole("button", { name: "Open shirt.json", exact: true }).click();
  await expect(page.locator("#tab-json")).toHaveAttribute("aria-selected", "true");
  await setJson(page, original);
  await expect(page.locator("#design-fields")).toHaveJSProperty("disabled", false);
  await expect(page.locator("#visual-editor-status")).toBeHidden();
});

test("exported bundle contains visual edits and can be imported and reset", async ({ page }) => {
  await page.getByText("Design details", { exact: true }).click();
  await page.locator("#field-meta-design_name").fill("My visual design");
  await page.locator("#field-meta-authors").fill("Alice, Bob");
  await page.locator('[data-zone="front_left_chest"]').getByText("Position & rotation", { exact: true }).click();
  await page.locator("#field-placements-front_left_chest-offset-x").fill("33");
  const downloadPromise = page.waitForEvent("download");
  await page.locator("#btn-export-bundle").click();
  const download = await downloadPromise;
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(chunk);
  const buffer = Buffer.concat(chunks);
  const zip = await JSZip.loadAsync(buffer);
  const config = JSON.parse(await zip.file("shirt.json")!.async("text")) as any;
  expect(config.meta).toMatchObject({ design_name: "My visual design", authors: ["Alice", "Bob"] });
  expect(config.placements.front_left_chest.offset.x).toBe(33);
  expect(zip.file("assets/Institute_of_Technology_of_Cambodia_logo.png")).not.toBeNull();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Reset design", exact: true }).click();
  await expect(page.locator("#field-meta-design_name")).toHaveValue("");
  await page.locator("#input-load-project").setInputFiles({ name: "design.zip", mimeType: "application/zip", buffer });
  await expect(page.locator("#field-meta-design_name")).toHaveValue("My visual design");
  await expect(page.locator("#field-placements-front_left_chest-offset-x")).toHaveValue("33");
});

test("mobile layout keeps controls reachable without horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("#mobile-tabbar")).toBeVisible();
  await page.locator('.mobile-tab[data-mtab="artwork"]').click();
  await page.locator("#placement-zone").selectOption("right_sleeve");
  await expect(page.locator('[data-zone="right_sleeve"]')).toBeVisible();
  await page.locator('.mobile-tab[data-mtab="export"]').click();
  await expect(page.locator("#mobile-export-panel")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
