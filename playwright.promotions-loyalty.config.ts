import { defineConfig } from "@playwright/test";
import { orderingServers } from "./tests/fixtures/ordering-servers";

export default defineConfig({
  testDir: "./tests/e2e", testMatch: "promotions-loyalty.spec.ts", workers: 1,
  outputDir: "test-results/promotions-loyalty", timeout: 120_000, expect: { timeout: 20_000 },
  use: { trace: "retain-on-failure" },
  webServer: orderingServers({
    clientPort: 3601, adminPort: 3602, servicePort: 3604,
    buildDirectory: ".next-promotions-e2e",
  }),
});
