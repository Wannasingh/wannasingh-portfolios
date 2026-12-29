import { defineConfig, devices } from "@playwright/test";

// Browser E2E against a running stack. Jenkins points it at a throwaway CI stack
// (MariaDB + API + Next.js on a private Docker network), never at staging or prod data.
const baseURL = process.env.E2E_BASE_URL;
if (!baseURL) throw new Error("Set E2E_BASE_URL (e.g. http://portfolio:3000)");

export default defineConfig({
  testDir: ".",
  outputDir: "./results",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 45_000,
  reporter: [["list"], ["junit", { outputFile: "./results/junit.xml" }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] }, grep: /@responsive/ },
  ],
});
