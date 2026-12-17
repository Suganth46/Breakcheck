import { test, expect } from "@playwright/test";

test("retiring Mobile 1 removes its match while retaining the contract break", async ({ page }) => {
  const writes = [];
  page.on("request", request => {
    if (request.method() !== "GET") writes.push(new URL(request.url()).pathname);
  });
  await page.goto("/rollout");
  await page.getByRole("button", { name: "Confirm rename and preview" }).click();
  await expect(page.getByText("Still blocked by Mobile 1 · Mobile team")).toBeVisible();
  await expect(page.getByRole("button", { name: /Serve both fields/ })).toContainText("0 breaking");
  await page.getByLabel("Retire Mobile 1", { exact: true }).check();
  await expect(page.getByText(/No registered blockers remain/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Remove old field/ })).toContainText("1 breaking · 0 matched");
  await expect(page.getByRole("button", { name: /Immediate switch/ })).toContainText("1 breaking · 1 matched");
  await expect(page.locator("pre")).toContainText("incomplete coverage: Mobile 2, Admin");
  await page.getByLabel("Retire Mobile 1", { exact: true }).uncheck();
  await expect(page.getByText("Still blocked by Mobile 1 · Mobile team")).toBeVisible();
  expect(writes).toEqual(["/api/sandbox","/api/sandbox","/api/sandbox"]);
});
