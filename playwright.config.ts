import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:3410";

export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1 --port 3410",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
