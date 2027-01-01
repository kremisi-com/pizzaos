import { defineConfig } from "@playwright/test";
import { orderingServers } from "./tests/fixtures/ordering-servers";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "pilot-extensions.spec.ts",
  outputDir: "./.codex/test-results/pilot-extensions",
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  use: { trace: "retain-on-failure" },
  forbidOnly: true,
  webServer: orderingServers({
    clientPort: 3401, adminPort: 3402, servicePort: 3404,
    buildDirectory: ".next-pilot-extensions",
  }),
});
