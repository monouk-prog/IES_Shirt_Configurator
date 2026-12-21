import { expect, test, type Page } from "@playwright/test";
import yaml from "js-yaml";
import JSZip from "jszip";

const pageErrors = new WeakMap<Page, string[]>();

async function readConfig(page: Page): Promise<any> {
  return yaml.load(await page.locator("#yaml-editor").inputValue());
}

async function setYaml(page: Page, config: unknown): Promise<void> {
  await page.getByRole("tab", { name: "shirt.yaml", exact: true }).click();
  await page.locator("#yaml-editor").fill(typeof config === "string" ? config : yaml.dump(config));
  await page.getByRole("tab", { name: "Visual editor", exact: true }).click();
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

test("color picker, hex and HSL sliders synchronize with YAML", async ({ page }) => {
  const body = page.locator(".design-field").filter({ has: page.locator("#field-colors-body") });
  await body.getByRole("textbox", { name: "Body hex code", exact: true }).fill("#FF0000");
  await expect(page.locator("#field-colors-body")).toHaveValue("#ff0000");
  await body.getByText("Color sliders", { exact: true }).click();
  await body.getByRole("slider", { name: "Body hue", exact: true }).fill("120");
  await expect(body.getByRole("textbox", { name: "Body hex code", exact: true })).toHaveValue("#00FF00");
  expect((await readConfig(page)).colors.body).toBe("#00FF00");
  await body.getByRole("slider", { name: "Body lightness", exact: true }).fill("25");
  expect((await readConfig(page)).colors.body).toBe("#008000");
  // Native OS color dialogs are outside browser automation; use their input event.
  await page.locator("#field-colors-body").evaluate((input: HTMLInputElement) => {
    input.value = "#0011ff";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(body.getByRole("textbox", { name: "Body hex code", exact: true })).toHaveValue("#0011FF");
  await expect(body.getByRole("slider", { name: "Body hue", exact: true })).toHaveValue("236");
});

test("each area has independent positions, rotation, scale, and camera", async ({ page }) => {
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

test("rotation dial dragging and keyboard slider update YAML", async ({ page }) => {
  const panel = page.locator('[data-zone="front_left_chest"]');
  await panel.getByText("Position & rotation", { exact: true }).click();
  const dial = panel.locator(".rotation-dial");
  await dial.scrollIntoViewIfNeeded();
  const bounds = (await dial.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 5);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 5, bounds.y + bounds.height / 2, { steps: 8 });
  await page.mouse.up();
  expect((await readConfig(page)).placements.front_left_chest.rotation).toBe(90);
  await panel.getByRole("slider", { name: "Rotation slider", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  expect((await readConfig(page)).placements.front_left_chest.rotation).toBe(91);
});

test("text and font choices persist and back lines move independently", async ({ page }) => {
  await page.locator("#field-placements-front_left_chest-type").selectOption("both");
  await page.getByLabel("Chest text", { exact: true }).fill("Class of 2027");
  await page.locator("#field-placements-front_left_chest-font").selectOption("Georgia, serif");
  await page.locator("#placement-zone").selectOption("back");
  await page.locator("#field-placements-back-department_text-text").fill("International Programme 2027");
  await page.locator("#field-placements-back-program_text-text").fill("CS • Business • Engineering");
  await page.locator("#field-placements-back-department_text-offset-x").fill("25");
  await page.locator("#field-placements-back-program_text-offset-y").fill("30");
  const config = await readConfig(page);
  expect(config.placements.front_left_chest).toMatchObject({ type: "both", text: "Class of 2027", font: "Georgia, serif" });
  expect(config.placements.back.department_text.offset).toEqual({ x: 25, y: 0 });
  expect(config.placements.back.program_text.offset).toEqual({ x: 0, y: 30 });
  await page.locator("#placement-zone").selectOption("left_sleeve");
  await page.locator('[data-zone="left_sleeve"]').getByLabel("Generation", { exact: true }).fill("Gen 4");
  await page.locator('[data-zone="left_sleeve"]').getByLabel("Major abbreviation", { exact: true }).fill("EE");
  expect((await readConfig(page)).placements.left_sleeve).toMatchObject({ generation: "Gen 4", major: "EE" });
  expect(await page.evaluate(() => document.fonts.check("800 16px Montserrat") && document.fonts.check("600 16px Inter"))).toBe(true);
});

test("YAML edits synchronize controls and preserve unrelated project fields", async ({ page }) => {
  const config = await readConfig(page);
  config.meta.design_name = "Imported design";
  config.colors.body = "#abcdef";
  config.placements.front_left_chest.offset.x = -24.5;
  config.placements.front_left_chest.rotation = 270;
  config.placements.left_sleeve.font = "Custom College Font";
  config.print_notes = { fabric: "Cotton", dpi: 300 };
  await setYaml(page, config);
  await expect(page.locator("#field-colors-body")).toHaveValue("#abcdef");
  await page.locator('[data-zone="front_left_chest"]').getByText("Position & rotation", { exact: true }).click();
  await expect(page.locator("#field-placements-front_left_chest-offset-x")).toHaveValue("-24.5");
  await expect(page.locator("#field-placements-front_left_chest-rotation")).toHaveValue("270");
  await page.locator("#field-placements-front_left_chest-offset-y").fill("7");
  expect((await readConfig(page)).print_notes).toEqual(config.print_notes);
  await page.locator("#placement-zone").selectOption("left_sleeve");
  await expect(page.locator("#field-placements-left_sleeve-font")).toHaveValue("Custom College Font");
});

test("invalid YAML or wrong field types disable controls and recover without losing edits", async ({ page }) => {
  const original = await readConfig(page);
  for (const invalid of ["colors: [", "colors: {}\nplacements:\n  left_sleeve:\n    generation: 5", "colors: {}\nplacements:\n  back:\n    department_text:\n      offset: {x: .nan}"]) {
    await setYaml(page, invalid);
    await expect(page.locator("#design-fields")).toHaveJSProperty("disabled", true);
    await expect(page.locator("#field-colors-body")).toBeDisabled();
    await expect(page.locator("#visual-editor-status")).toBeVisible();
    await expect(page.getByRole("button", { name: "Open shirt.yaml", exact: true })).toBeVisible();
    await expect(page.locator("#yaml-editor")).toHaveValue(invalid);
  }
  await page.getByRole("button", { name: "Open shirt.yaml", exact: true }).click();
  await expect(page.getByRole("tab", { name: "shirt.yaml", exact: true })).toHaveAttribute("aria-selected", "true");
  await setYaml(page, original);
  await expect(page.locator("#design-fields")).toHaveJSProperty("disabled", false);
  await expect(page.locator("#visual-editor-status")).toBeHidden();
});

test("exported bundle contains visual edits and can be imported and reset", async ({ page }) => {
  await page.getByText("Design details", { exact: true }).click();
  await page.getByLabel("Design name", { exact: true }).fill("My visual design");
  await page.getByLabel("Authors (separate with commas)", { exact: true }).fill("Alice, Bob");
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
  const config = yaml.load(await zip.file("shirt.yaml")!.async("text")) as any;
  expect(config.meta).toMatchObject({ design_name: "My visual design", authors: ["Alice", "Bob"] });
  expect(config.placements.front_left_chest.offset.x).toBe(33);
  expect(zip.file("assets/Institute_of_Technology_of_Cambodia_logo.png")).not.toBeNull();
  await page.getByRole("button", { name: "Reset design", exact: true }).click();
  await expect(page.getByLabel("Design name", { exact: true })).toHaveValue("Classic Navy Trim");
  await page.locator("#input-load-project").setInputFiles({ name: "design.zip", mimeType: "application/zip", buffer });
  await expect(page.getByLabel("Design name", { exact: true })).toHaveValue("My visual design");
  await expect(page.locator("#field-placements-front_left_chest-offset-x")).toHaveValue("33");
});

test("mobile layout keeps controls reachable without horizontal overflow", async ({ page }) => {
  await page.screenshot({ path: "test-results/desktop-editor.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#placement-zone").selectOption("right_sleeve");
  const major = page.locator('[data-zone="right_sleeve"]').getByLabel("Major abbreviation", { exact: true });
  await major.fill("CS");
  await expect(major).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/mobile-editor.png", fullPage: true });
});
