import { defineConfig } from "@playwright/test";

const common = { PIZZAOS_SERVICE_URL: "http://127.0.0.1:3114", PIZZAOS_PROXY_SECRET: "individual-e2e-proxy-secret-32-characters", PIZZAOS_BUILD_DIRECTORY: ".next-poc-e2e", PIZZAOS_E2E_POC_HTTPS: "1" };

export default defineConfig({
  testDir: "./tests/e2e",
  // These POC suites use exactly the four servers configured below.
  testMatch: [
    "apps-smoke.spec.ts",
    "client-order-flow.spec.ts",
    "client-group-order-flow.spec.ts",
    "client-reorder-flow.spec.ts"
  ],
  fullyParallel: true,
  retries: 0,
  webServer: [
    {
      command: "pnpm --filter @pizzaos/checkout-api exec tsx ../../tests/fixtures/individual-service.ts",
      url: "http://127.0.0.1:3114/health",
      env: { PIZZAOS_E2E_SERVICE_PORT: "3114", PIZZAOS_E2E_DEMO_PASSWORD: "session-demo-browser-password" },
      reuseExistingServer: false,
      timeout: 60_000
    },
    {
      command: "node scripts/poc-https-server.mjs landing",
      url: "https://127.0.0.1:3010",
      env: { ...common, PIZZAOS_APP_ORIGIN: "https://127.0.0.1:3010" },
      ignoreHTTPSErrors: true,
      reuseExistingServer: false,
      timeout: 120000
    },
    {
      command: "node scripts/poc-https-server.mjs client",
      url: "https://127.0.0.1:3001",
      env: { ...common, PIZZAOS_APP_ORIGIN: "https://127.0.0.1:3001" },
      ignoreHTTPSErrors: true,
      reuseExistingServer: false,
      timeout: 120000
    },
    {
      command: "node scripts/poc-https-server.mjs admin",
      url: "https://127.0.0.1:3002",
      env: { ...common, PIZZAOS_APP_ORIGIN: "https://127.0.0.1:3002" },
      ignoreHTTPSErrors: true,
      reuseExistingServer: false,
      timeout: 120000
    }
  ],
  use: {
    ignoreHTTPSErrors: true,
    trace: "retain-on-failure"
  }
});
