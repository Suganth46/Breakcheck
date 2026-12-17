import { test, expect } from "@playwright/test";
import { resolve } from "node:path";

for (const width of [1280, 390]) {
  test("sandbox traces two fictional clients at width " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto("/try");
    const load = page.getByRole("button", { name:"Load sample" });
    await expect(load).toBeVisible();
    for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
    await expect(load).toBeFocused();
    await page.keyboard.press("Enter");
    const map = page.getByRole("region", { name:"Change to app impact map" });
    await expect(map.getByText("Mobile team")).toBeVisible();
    await expect(map.getByText("Mobile", { exact:true })).toBeVisible();
    await expect(map).not.toContainText("Admin");
    await expect(page.getByText(/Admin still receives name/)).toBeVisible();
    await expect(page.getByText("1 app affected", { exact:true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (process.env.UPDATE_README_SCREENSHOTS === "1") {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path:resolve(import.meta.dirname, "../../docs/screenshots/sandbox-" + width + ".png") });
    }
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name:"Serve both fields" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByText(/Both apps can still read/)).toBeVisible();
    await expect(page.getByText("No registered apps affected")).toBeVisible();
    await page.locator("summary").filter({hasText:"Compare your own specs"}).click();
    await page.getByLabel("Proposed version").fill('{"openapi":"3.1.0","paths":{}}');
    await page.getByRole("button", { name:"Compare specs" }).click();
    const custom = page.getByRole("region", { name:"Baseline to proposed version" });
    await expect(custom).toBeVisible();
    await expect(custom).not.toContainText("Mobile");
    await expect(custom).not.toContainText("Admin");
  });
}
