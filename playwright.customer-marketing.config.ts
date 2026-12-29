import { defineConfig } from "@playwright/test";

process.env.PIZZAOS_E2E_ADMIN_URL = "http://127.0.0.1:4052";
export default defineConfig({
  testDir: "./tests/e2e", testMatch: "customer-marketing.spec.ts", workers: 1,
  outputDir: "test-results/customer-marketing", timeout: 120_000, expect: { timeout: 20_000 },
  use: { trace: "retain-on-failure" },
  webServer: [
    { command: "pnpm --filter @pizzaos/checkout-api exec tsx ../../tests/fixtures/individual-service.ts", url: "http://127.0.0.1:4054/health", env: { PIZZAOS_E2E_SERVICE_PORT: "4054", PIZZAOS_E2E_PRIOR_COMPLETION: "alice", PIZZAOS_E2E_ADMIN_URL: "http://127.0.0.1:4052" }, timeout: 60_000, reuseExistingServer: false },
    { command: "pnpm --filter @pizzaos/admin exec next dev --hostname 127.0.0.1 --port 4052", url: "http://127.0.0.1:4052/operazioni", env: { PIZZAOS_SERVICE_URL: "http://127.0.0.1:4054", PIZZAOS_PROXY_SECRET: "individual-e2e-proxy-secret-32-characters", PIZZAOS_APP_ORIGIN: "http://127.0.0.1:4052", PIZZAOS_BUILD_DIRECTORY: ".next-customer-marketing-e2e" }, timeout: 120_000, reuseExistingServer: false }
  ]
});
