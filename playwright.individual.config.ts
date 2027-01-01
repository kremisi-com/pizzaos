import { defineConfig } from "@playwright/test";
import { orderingServers } from "./tests/fixtures/ordering-servers";

export default defineConfig({
  testDir: "./tests/e2e", testMatch: ["individual-ordering.spec.ts","individual-recovery.spec.ts","restaurant-proposal.spec.ts"], outputDir: "test-results/individual-ordering", workers: 1,
  timeout: 60_000, expect: { timeout: 15_000 },
  use: { trace: "retain-on-failure" },
  forbidOnly: true,
  webServer: orderingServers({
    clientPort: 3101, adminPort: 3102,
    buildDirectory: ".next-individual-e2e",
    clientEnv: { NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_browser_fixture" },
  }),
});
