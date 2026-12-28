import { defineConfig } from "@playwright/test";

/**
 * T406 soft-launch E2E.
 *
 * In CI the run reports to the console (list) and writes a standalone HTML report
 * to playwright-report/; a local run is list-only so it leaves no report directory.
 *
 * The suite runs against `next dev` started by the test-only launcher
 * (tests/e2e/launcher.mjs), which seeds the in-memory catalog/cart repositories in
 * the same process that serves SSR pages and /api/cart* route handlers. Workers are
 * pinned to 1 because that in-memory state is shared per server process.
 */
const port = Number.parseInt(process.env.E2E_PORT ?? "3111", 10);
const baseURL = `http://127.0.0.1:${port}`;

/** Fail closed: the dev server must never see a database URL. */
const webServerEnv: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) {
  if (typeof value === "string" && key !== "DATABASE_URL") webServerEnv[key] = value;
}
webServerEnv.E2E_PORT = String(port);
webServerEnv.NODE_ENV = "development";
webServerEnv.NEXT_TELEMETRY_DISABLED = "1";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  outputDir: "test-results",
  reporter: process.env.CI
    ? [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]]
    : "list",
  use: {
    baseURL,
    browserName: "chromium",
    viewport: { width: 1280, height: 800 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  projects: [{ name: "chromium" }],
  webServer: {
    command: "node tests/e2e/launcher.mjs",
    url: `${baseURL}/en`,
    reuseExistingServer: false,
    timeout: 240_000,
    stdout: "pipe",
    stderr: "pipe",
    env: webServerEnv
  }
});
