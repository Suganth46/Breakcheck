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
  const checkbox = page.getByLabel("Retire Mobile 1", { exact: true });
  await checkbox.click();
  await expect(checkbox).toBeChecked();
  await expect(page.getByText(/No registered blockers remain/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Remove old field/ })).toContainText("1 breaking · 0 matched");
  await expect(page.getByRole("button", { name: /Immediate switch/ })).toContainText("1 breaking · 1 matched");
  await expect(page.locator("pre")).toContainText("incomplete coverage: Mobile 2, Admin");
  await checkbox.click();
  await expect(checkbox).not.toBeChecked();
  await expect(page.getByText("Still blocked by Mobile 1 · Mobile team")).toBeVisible();
  expect(writes).toEqual(["/api/sandbox","/api/sandbox","/api/sandbox"]);
});

test("pending and failed retirements preserve the last confirmed checklist", async ({ page }) => {
  await page.goto("/rollout");
  await page.getByRole("button", { name: "Confirm rename and preview" }).click();
  const checkbox = page.getByLabel("Retire Mobile 1", { exact: true });
  const checklist = page.locator("pre");
  await expect(checklist).toContainText("none selected");
  const original = await checklist.innerText();
  const pending = Promise.withResolvers();
  await page.route("**/api/sandbox", route => pending.resolve(route), { times: 1 });
  await checkbox.click();
  const request = await pending.promise;
  await expect(checkbox).toBeDisabled();
  expect(await checklist.innerText()).toBe(original);
  await request.fulfill({ status: 503, json: { error: "Preview unavailable" } });
  await expect(page.getByRole("alert")).toHaveText("Preview unavailable");
  await expect(checkbox).not.toBeChecked();
  await expect(checklist).toHaveText(original);
});
