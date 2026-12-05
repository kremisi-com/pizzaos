import { defineConfig } from "@playwright/test";

const clientOrigin = "http://127.0.0.1:4181";
process.env.PIZZAOS_E2E_CLIENT_URL = clientOrigin;

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "client-loading.spec.ts",
  outputDir: "test-results/client-loading",
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 15_000 },
  use: { viewport: { width: 390, height: 844 }, trace: "retain-on-failure" },
  webServer: [
    { command: "pnpm --filter @pizzaos/checkout-api exec tsx ../../tests/fixtures/individual-service.ts",
      url: "http://127.0.0.1:4184/health", timeout: 60_000, reuseExistingServer: false,
      env: { PIZZAOS_E2E_SERVICE_PORT: "4184", PIZZAOS_E2E_CLIENT_URL: clientOrigin } },
    { command: "pnpm --filter @pizzaos/client exec next start --hostname 127.0.0.1 --port 4181",
      url: `${clientOrigin}/ordina`, timeout: 120_000, reuseExistingServer: false,
      env: { PIZZAOS_BUILD_DIRECTORY: ".next-client-loading-build", PIZZAOS_SERVICE_URL: "http://127.0.0.1:4184",
        PIZZAOS_PROXY_SECRET: "individual-e2e-proxy-secret-32-characters", PIZZAOS_APP_ORIGIN: clientOrigin } },
  ],
});
