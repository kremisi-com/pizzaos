import { defineConfig } from "@playwright/test";

const clientOrigin = "http://127.0.0.1:3981";
const serviceOrigin = "http://127.0.0.1:3984";
process.env.PIZZAOS_E2E_CLIENT_URL = clientOrigin;

export default defineConfig({
  testDir: "./tests/e2e", testMatch: "realtime.spec.ts", workers: 1,
  outputDir: "test-results/realtime", timeout: 90_000, expect: { timeout: 15_000 },
  use: { trace: "retain-on-failure" },
  webServer: [
    { command: "pnpm --filter @pizzaos/checkout-api exec tsx ../../tests/fixtures/individual-service.ts", url: `${serviceOrigin}/health`,
      env: { PIZZAOS_E2E_SERVICE_PORT: "3984", PIZZAOS_E2E_TWO_STORES: "1" }, timeout: 60_000, reuseExistingServer: false },
    { command: "pnpm --filter @pizzaos/client exec next dev --hostname 127.0.0.1 --port 3981", url: `${clientOrigin}/ordina`,
      env: { PIZZAOS_SERVICE_URL: serviceOrigin, PIZZAOS_PROXY_SECRET: "individual-e2e-proxy-secret-32-characters",
        PIZZAOS_APP_ORIGIN: clientOrigin, PIZZAOS_BUILD_DIRECTORY: ".next-realtime-e2e" }, timeout: 120_000, reuseExistingServer: false },
  ],
});
