import { defineConfig } from "@playwright/test";
import { orderingServers } from "./tests/fixtures/ordering-servers";

export default defineConfig({
  testDir: "./tests/e2e", testMatch: "session-demo.spec.ts", workers: 1,
  outputDir: "./.codex/test-results/session-demo",
  timeout: 60_000, expect: { timeout: 15_000 },
  use: { trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: orderingServers({
    clientPort: 3301, adminPort: 3302, servicePort: 3304,
    buildDirectory: ".next-session-demo",
    serviceEnv: { PIZZAOS_E2E_DEMO_PASSWORD: "session-demo-browser-password" },
  }),
});
