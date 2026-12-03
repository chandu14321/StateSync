import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

const configured = URL.parse(process.env.APP_ORIGIN ?? "");
const judging = process.env.STATESYNC_DEPLOYMENT === "judging" && configured?.protocol === "https:" &&
  ["localhost", "127.0.0.1", "[::1]"].includes(configured.hostname);
const baseURL = judging ? configured.origin : "http://127.0.0.1:3410";

export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    baseURL,
    ignoreHTTPSErrors: judging,
    trace: judging ? "off" : "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: judging ? undefined : {
    command: "npm run dev -- --hostname 127.0.0.1 --port 3410",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      APP_ORIGIN: baseURL,
      STATESYNC_DEPLOYMENT: "local",
      DEMO_AUTH_ENABLED: "false",
      AUTH_SECRET: randomBytes(32).toString("hex"),
      AUTH_GOOGLE_ID: "synthetic-google-client",
      AUTH_GOOGLE_SECRET: "synthetic-placeholder",
    },
  },
});
