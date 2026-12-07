import { defineConfig } from "@playwright/test";

const client = "http://127.0.0.1:3771";
const rider = "http://127.0.0.1:3772";
const service = "http://127.0.0.1:3774";
const env = { PIZZAOS_SERVICE_URL: service, PIZZAOS_PROXY_SECRET: "individual-e2e-proxy-secret-32-characters",
  PIZZAOS_BUILD_DIRECTORY: ".next-delivery-tracking" };
process.env.PIZZAOS_E2E_CLIENT_URL = client;
process.env.PIZZAOS_E2E_ADMIN_URL = rider;

export default defineConfig({
  testDir: "./tests/e2e", testMatch: "delivery-tracking.spec.ts",
  outputDir: "test-results/delivery-tracking", workers: 1, timeout: 120_000,
  expect: { timeout: 15_000 }, use: { trace: "retain-on-failure" },
  webServer: [
    { command: "pnpm --filter @pizzaos/checkout-api exec tsx ../../tests/fixtures/individual-service.ts",
      url: `${service}/health`, env: { PIZZAOS_E2E_SERVICE_PORT: "3774", PIZZAOS_E2E_DELIVERY_TRACKING: "1" },
      reuseExistingServer: false },
    { command: "pnpm --filter @pizzaos/client exec next dev --hostname 127.0.0.1 --port 3771",
      url: `${client}/ordina/ordini`, env: { ...env, PIZZAOS_APP_ORIGIN: client,
        NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY: "test-maps-key", NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID: "test-map-id" },
      timeout: 120_000, reuseExistingServer: false },
    { command: "pnpm --filter @pizzaos/admin exec next dev --hostname 127.0.0.1 --port 3772",
      url: `${rider}/rider`, env: { ...env, PIZZAOS_APP_ORIGIN: rider }, timeout: 120_000,
      reuseExistingServer: false },
  ],
});
