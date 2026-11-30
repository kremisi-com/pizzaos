import { defineConfig } from "@playwright/test";

const client = "http://127.0.0.1:3961";
const admin = "http://127.0.0.1:3962";
const service = "http://127.0.0.1:3964";
process.env.PIZZAOS_E2E_CLIENT_URL = client;
process.env.PIZZAOS_E2E_ADMIN_URL = admin;
const common = {
  PIZZAOS_SERVICE_URL: service, PIZZAOS_PROXY_SECRET: "individual-e2e-proxy-secret-32-characters",
  PIZZAOS_ORDERING_DOMAIN: "pizzaos.app", PIZZAOS_BUILD_DIRECTORY: ".next-store-information-e2e"
};

export default defineConfig({
  testDir: "./tests/e2e", testMatch: "store-information.spec.ts", workers: 1,
  outputDir: "test-results/store-information", timeout: 180_000, expect: { timeout: 20_000 },
  use: { trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: [
    { command: "pnpm --filter @pizzaos/checkout-api exec tsx ../../tests/fixtures/individual-service.ts", url: `${service}/health`,
      env: { PIZZAOS_E2E_SERVICE_PORT: "3964", PIZZAOS_E2E_ORDERING_DOMAIN: "pizzaos.app", PIZZAOS_E2E_DEMO_PASSWORD: "session-demo-browser-password" }, timeout: 60_000, reuseExistingServer: false },
    { command: "pnpm --filter @pizzaos/client exec next dev --hostname 127.0.0.1 --port 3961", url: `${client}/api/deploy-probe`,
      env: { ...common, PIZZAOS_APP_ORIGIN: client }, timeout: 120_000, reuseExistingServer: false },
    { command: "pnpm --filter @pizzaos/admin exec next dev --hostname 127.0.0.1 --port 3962", url: `${admin}/api/pilot/v1/pilot/session`,
      env: { ...common, PIZZAOS_APP_ORIGIN: admin }, timeout: 120_000, reuseExistingServer: false }
  ]
});
