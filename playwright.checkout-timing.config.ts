import { defineConfig } from "@playwright/test";

const clientOrigin = "http://127.0.0.1:3961";
const serviceOrigin = "http://127.0.0.1:3964";

export default defineConfig({
  testDir: "./tests/e2e", testMatch: "checkout-timing.spec.ts",
  outputDir: "test-results/checkout-timing", workers: 1, timeout: 90_000,
  expect: { timeout: 15_000 }, use: { trace: "retain-on-failure" },
  webServer: [
    {
      command: "pnpm --filter @pizzaos/checkout-api exec tsx ../../tests/fixtures/individual-service.ts",
      url: `${serviceOrigin}/health`,
      env: { PIZZAOS_E2E_SERVICE_PORT: "3964", PIZZAOS_E2E_ORDER_CALENDAR: "1" },
      timeout: 60_000, reuseExistingServer: false,
    },
    {
      command: "pnpm --filter @pizzaos/client exec next dev --hostname 127.0.0.1 --port 3961",
      url: `${clientOrigin}/ordina`,
      env: {
        PIZZAOS_SERVICE_URL: serviceOrigin,
        PIZZAOS_PROXY_SECRET: "individual-e2e-proxy-secret-32-characters",
        PIZZAOS_BUILD_DIRECTORY: ".next-checkout-timing-e2e",
        PIZZAOS_APP_ORIGIN: clientOrigin,
      },
      timeout: 120_000, reuseExistingServer: false,
    },
  ],
});
