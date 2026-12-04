import { defineConfig } from "@playwright/test";

const origin = "http://127.0.0.1:3852";
process.env.PIZZAOS_E2E_ADMIN_URL = origin;
export default defineConfig({
  testDir: "./tests/e2e", testMatch: "group-orders-queue.spec.ts", workers: 1,
  outputDir: "test-results/group-orders-queue", timeout: 90_000, expect: { timeout: 20_000 },
  use: { viewport: { width: 1580, height: 980 }, trace: "retain-on-failure" },
  webServer: [
    { command: "pnpm --filter @pizzaos/checkout-api exec tsx ../../tests/fixtures/individual-service.ts", url: "http://127.0.0.1:3854/health", env: { PIZZAOS_E2E_SERVICE_PORT: "3854", PIZZAOS_E2E_GROUP_PAYMENTS: "1" }, timeout: 60_000, reuseExistingServer: false },
    { command: "pnpm --filter @pizzaos/admin exec next dev --hostname 127.0.0.1 --port 3852", url: `${origin}/operazioni`, env: { PIZZAOS_SERVICE_URL: "http://127.0.0.1:3854", PIZZAOS_PROXY_SECRET: "individual-e2e-proxy-secret-32-characters", PIZZAOS_APP_ORIGIN: origin, PIZZAOS_BUILD_DIRECTORY: ".next-group-queue-e2e" }, timeout: 120_000, reuseExistingServer: false }
  ]
});
