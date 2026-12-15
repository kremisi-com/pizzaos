import { defineConfig } from "@playwright/test";

const origin = "http://127.0.0.1:3402";
const client = "http://127.0.0.1:3401";
process.env.PIZZAOS_E2E_CLIENT_URL = client;
process.env.PIZZAOS_E2E_ADMIN_URL = origin;

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "pilot-extensions.spec.ts",
  outputDir: "./.codex/test-results/pilot-extensions",
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  use: { trace: "retain-on-failure" },
  forbidOnly: true,
  webServer: [
    {
      command: "pnpm --filter @pizzaos/checkout-api exec tsx ../../tests/fixtures/individual-service.ts",
      env: { PIZZAOS_E2E_SERVICE_PORT: "3404" },
      url: "http://127.0.0.1:3404/health", timeout: 60_000, reuseExistingServer: false
    },
    {
      command: "pnpm --filter @pizzaos/client exec next dev --hostname 127.0.0.1 --port 3401",
      env: { PIZZAOS_BUILD_DIRECTORY: ".next-pilot-extensions", PIZZAOS_SERVICE_URL: "http://127.0.0.1:3404", PIZZAOS_PROXY_SECRET: "individual-e2e-proxy-secret-32-characters", PIZZAOS_APP_ORIGIN: client },
      url: `${client}/ordina`, timeout: 120_000, reuseExistingServer: false
    },
    {
      command: "pnpm --filter @pizzaos/admin exec next dev --hostname 127.0.0.1 --port 3402",
      env: { PIZZAOS_BUILD_DIRECTORY: ".next-pilot-extensions", PIZZAOS_SERVICE_URL: "http://127.0.0.1:3404", PIZZAOS_PROXY_SECRET: "individual-e2e-proxy-secret-32-characters", PIZZAOS_APP_ORIGIN: origin },
      url: `${origin}/operazioni`, timeout: 120_000, reuseExistingServer: false
    }
  ]
});
