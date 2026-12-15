import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";

test("a blocked health check leaves registration, sign-in and session restore usable", async ({ page }) => {
  const probes = [];
  await page.route("**/health*", route => {
    probes.push(new URL(route.request().url()).pathname);
    return route.abort("blockedbyclient");
  });

  const email = `blocked-${randomUUID()}@example.test`;
  const password = randomUUID();
  await page.goto("/register");
  await expect(page.getByText(/content blocker/i)).toBeVisible();
  await expect(page.getByText(/waking up/i)).toHaveCount(0);
  expect(probes).toEqual(["/api/health", "/api/health"]);

  await page.getByLabel("Name", { exact: true }).fill("Demo Developer");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText(/content blocker/i)).toBeVisible();

  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  const projects = page.getByRole("heading", { name: "Projects", exact: true });
  await expect(projects).toBeVisible();
  await page.reload();
  await expect(projects).toBeVisible();
  await expect(page.getByText(/content blocker|waking up/i)).toHaveCount(0);
});
