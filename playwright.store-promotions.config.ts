import { defineConfig } from "@playwright/test";

const clientOrigin = "http://127.0.0.1:4061";
const adminOrigin = "http://127.0.0.1:4062";
const serviceOrigin = "http://127.0.0.1:4064";
process.env.PIZZAOS_E2E_CLIENT_URL = clientOrigin;
process.env.PIZZAOS_E2E_ADMIN_URL = adminOrigin;
process.env.PIZZAOS_E2E_SERVICE_URL = serviceOrigin;
const common = { PIZZAOS_SERVICE_URL: serviceOrigin, PIZZAOS_PROXY_SECRET: "individual-e2e-proxy-secret-32-characters" };

export default defineConfig({
  testDir: "./tests/e2e", testMatch: "store-promotions.spec.ts", workers: 1,
  outputDir: "test-results/store-promotions", timeout: 120_000, expect: { timeout: 20_000 },
  use: { trace: "retain-on-failure", actionTimeout: 20_000 },
  webServer: [
    { command: "pnpm --filter @pizzaos/checkout-api exec tsx ../../tests/fixtures/individual-service.ts", url: `${serviceOrigin}/health`, env: { PIZZAOS_E2E_SERVICE_PORT: "4064", PIZZAOS_E2E_PROMOTION_BANNERS: "1" }, timeout: 60_000, reuseExistingServer: false },
    { command: "pnpm --filter @pizzaos/client exec next dev --hostname 127.0.0.1 --port 4061", url: `${clientOrigin}/ordina`, env: { ...common, PIZZAOS_APP_ORIGIN: clientOrigin, PIZZAOS_BUILD_DIRECTORY: ".next-store-promotions-e2e" }, timeout: 120_000, reuseExistingServer: false },
    { command: "pnpm --filter @pizzaos/admin exec next dev --hostname 127.0.0.1 --port 4062", url: `${adminOrigin}/operazioni`, env: { ...common, PIZZAOS_APP_ORIGIN: adminOrigin, PIZZAOS_BUILD_DIRECTORY: ".next-store-promotions-e2e" }, timeout: 120_000, reuseExistingServer: false },
  ],
});
