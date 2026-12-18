import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { test, expect } from "@playwright/test";

const samples = resolve(import.meta.dirname, "../../samples");
const screenshots = resolve(import.meta.dirname, "../../docs/screenshots");
const refreshScreenshots = process.env.UPDATE_README_SCREENSHOTS === "1";

async function uploadVersion(page, version, filename) {
  await page.getByRole("tab", { name: "Versions" }).click();
  await page.getByLabel("Version", { exact: true }).fill(version);
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "Choose OpenAPI JSON or YAML file" }).click(),
  ]);
  await chooser.setFiles(resolve(samples, filename));
  await page.getByRole("button", { name: "Upload spec" }).click();
  await expect(page.getByText(version, { exact: true })).toBeVisible();
}

test("renaming id identifies Mobile App and its owner", async ({ page, browser }) => {
  const email = `demo-${randomUUID()}@example.test`;
  const password = randomUUID();
  await page.goto("/register");
  await page.getByLabel("Name", { exact: true }).fill("Demo Developer");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Project name").fill("Users API");
  await page.getByRole("button", { name: "Create project" }).click();
  await page.getByRole("link", { name: "Users API" }).click();

  await uploadVersion(page, "1.0.0", "users-v1.json");
  await page.getByLabel("Actions for version 1.0.0").click();
  await page.getByRole("button", { name: "Use 1.0.0 as CI baseline" }).click();
  await expect(page.getByText("Baseline", { exact: true })).toBeVisible();

  // The field picker uses the latest upload. Only v1 still has id.
  await page.getByRole("tab", { name: "Clients" }).click();
  await page.getByLabel("App name").fill("Mobile App");
  await page.getByLabel("Owner name").fill("Alex Chen");
  await page.getByLabel("Owner contact").fill("alex@example.test");
  await page.getByLabel("Endpoint").selectOption({ label: "GET /users/{id}" });
  await page.getByRole("checkbox", { name: "response · id", exact: true }).check();
  await page.getByRole("button", { name: "Add client app" }).click();
  await expect(page.getByRole("region", { name: "Registered apps" })).toContainText("Mobile App");

  await uploadVersion(page, "2.0.0", "users-v2.json");
  await page.getByRole("tab", { name: "Compare" }).click();
  await expect(page).toHaveURL(/\/projects\/\d+\?tab=compare$/);
  const reload = await page.reload();
  expect(reload.status()).toBe(200);
  await expect(page.getByRole("tab", { name: "Compare", selected: true })).toBeVisible();
  await page.getByLabel("From version (baseline)").selectOption({ label: "1.0.0" });
  await page.getByLabel("To version (proposed)").selectOption({ label: "2.0.0" });
  const saved = page.waitForResponse(r => r.url().endsWith("/comparisons") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Compare versions" }).click();
  const { comparison } = await (await saved).json();

  const report = page.getByRole("region", { name: "1.0.0 to 2.0.0" });
  await expect(report.getByText("1 app affected", { exact: true })).toBeVisible();
  const map = report.getByRole("region", { name: "Change to app impact map" });
  await expect(map.getByText("GET /users/{id} response field id was removed")).toBeVisible();
  await expect(map.getByText("Mobile App", { exact: true })).toBeVisible();
  await expect(map.getByText("Alex Chen", { exact: true })).toBeVisible();
  await expect(map.getByText("alex@example.test", { exact: true })).toBeVisible();

  if (refreshScreenshots) {
    await expect(page.getByRole("button", { name: "Dismiss notification" })).toBeHidden({ timeout: 10000 });
    await report.screenshot({ path: resolve(screenshots, "rename-impact.png") });
    await map.screenshot({ path: resolve(screenshots, "impact-map.png") });
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await map.screenshot({ path: resolve(screenshots, "impact-map-dark.png") });
    await page.emulateMedia({ colorScheme: "light" });
  }

  const reviewer = await browser.newPage();
  try {
    const url = page.url() + "&report=" + comparison.id;
    await reviewer.goto(url);
    await expect(reviewer).toHaveURL(/\/login$/);
    await reviewer.getByLabel("Email address").fill(email);
    await reviewer.getByLabel("Password").fill(password);
    await reviewer.getByRole("button", { name: "Sign in" }).click();
    await expect(reviewer).toHaveURL(url);
    await expect(reviewer.getByRole("tab", { name: "Compare", selected: true })).toBeVisible();
    await expect(reviewer.getByRole("region", { name: "1.0.0 to 2.0.0" })).toBeVisible();
    await reviewer.goto(url + "99");
    await expect(reviewer.getByText(/This comparison is unavailable/)).toBeVisible();
  } finally {
    await reviewer.close();
  }

  await page.getByRole("link", { name: "All projects" }).click();
  await expect(page.getByText("1 app affected", { exact: true })).toBeVisible();
  if (refreshScreenshots) {
    await page.reload();
    await expect(page.getByText("1 app affected", { exact: true })).toBeVisible();
    await page.screenshot({ path: resolve(screenshots, "projects.png") });
  }
});
