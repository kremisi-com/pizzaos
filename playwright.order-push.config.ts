import { defineConfig } from "@playwright/test";

const clientOrigin = "http://127.0.0.1:4131";
const serviceOrigin = "http://127.0.0.1:4134";
process.env.PIZZAOS_E2E_CLIENT_URL = clientOrigin;

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "order-push.spec.ts",
  outputDir: "test-results/order-push",
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  use: { trace: "retain-on-failure" },
  webServer: [
    {
      command: "pnpm --filter @pizzaos/checkout-api exec tsx ../../tests/fixtures/individual-service.ts",
      url: `${serviceOrigin}/health`,
      env: { PIZZAOS_E2E_SERVICE_PORT: "4134" },
      timeout: 60_000,
      reuseExistingServer: false,
    },
    {
      command: "pnpm --filter @pizzaos/client exec next dev --hostname 127.0.0.1 --port 4131",
      url: `${clientOrigin}/api/deploy-probe`,
      env: {
        PIZZAOS_SERVICE_URL: serviceOrigin,
        PIZZAOS_PROXY_SECRET: "individual-e2e-proxy-secret-32-characters",
        PIZZAOS_BUILD_DIRECTORY: ".next-order-push-e2e",
        PIZZAOS_APP_ORIGIN: clientOrigin,
      },
      timeout: 180_000,
      reuseExistingServer: false,
    },
  ],
});
