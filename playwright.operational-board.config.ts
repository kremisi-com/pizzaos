import { defineConfig } from "@playwright/test";

const admin = "http://127.0.0.1:3862";
const service = "http://127.0.0.1:3864";
process.env.PIZZAOS_E2E_ADMIN_URL = admin;

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "operational-board.spec.ts",
  outputDir: "test-results/operational-board",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: { trace: "retain-on-failure", viewport: { width: 1440, height: 900 } },
  webServer: [
    {
      command: "pnpm --filter @pizzaos/checkout-api exec tsx ../../tests/fixtures/individual-service.ts",
      url: `${service}/health`,
      env: { PIZZAOS_E2E_SERVICE_PORT: "3864" },
      timeout: 60_000,
      reuseExistingServer: false,
    },
    {
      command: "pnpm --filter @pizzaos/admin exec next dev --hostname 127.0.0.1 --port 3862",
      url: `${admin}/operazioni`,
      env: {
        PIZZAOS_APP_ORIGIN: admin,
        PIZZAOS_SERVICE_URL: service,
        PIZZAOS_PROXY_SECRET: "individual-e2e-proxy-secret-32-characters",
        PIZZAOS_BUILD_DIRECTORY: ".next-operational-board-e2e",
      },
      timeout: 120_000,
      reuseExistingServer: false,
    },
  ],
});
