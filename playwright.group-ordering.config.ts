import { defineConfig } from "@playwright/test";
import { orderingServers } from "./tests/fixtures/ordering-servers";

process.env.PIZZAOS_E2E_SERVICE_URL = "http://127.0.0.1:3504";

export default defineConfig({
  testDir: "./tests/e2e", testMatch: "persistent-group.spec.ts", workers: 1,
  outputDir: "test-results/group-ordering", timeout: 90_000, expect: { timeout: 20_000 },
  use: { trace: "retain-on-failure" },
  webServer: orderingServers({
    clientPort: 3501, adminPort: 3502, servicePort: 3504,
    buildDirectory: ".next-group-e2e",
    serviceEnv: { PIZZAOS_E2E_GROUP_PAYMENTS: "1" },
  }),
});
