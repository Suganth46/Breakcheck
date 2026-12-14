import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL: "http://127.0.0.1:8080",
    browserName: "chromium",
    screenshot: "only-on-failure",
    viewport: { width: 1280, height: 780 },
    colorScheme: "light",
    reducedMotion: "reduce",
  },
});
