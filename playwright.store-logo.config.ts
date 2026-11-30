import { defineConfig } from "@playwright/test";

const client = "http://127.0.0.1:3941";
const admin = "http://127.0.0.1:3942";
const service = "http://127.0.0.1:3944";
process.env.PIZZAOS_E2E_CLIENT_URL = client;
process.env.PIZZAOS_E2E_ADMIN_URL = admin;
const common = {
  PIZZAOS_SERVICE_URL: service, PIZZAOS_PROXY_SECRET: "individual-e2e-proxy-secret-32-characters",
  PIZZAOS_ORDERING_DOMAIN: "pizzaos.app", PIZZAOS_BUILD_DIRECTORY: ".next-store-logo-e2e"
};

export default defineConfig({
  testDir: "./tests/e2e", testMatch: "store-logo.spec.ts", workers: 1,
  outputDir: "test-results/store-logo", timeout: 180_000, expect: { timeout: 20_000 },
  use: { trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: [
    { command: "pnpm --filter @pizzaos/checkout-api exec tsx ../../tests/fixtures/individual-service.ts", url: `${service}/health`,
      env: { PIZZAOS_E2E_SERVICE_PORT: "3944", PIZZAOS_E2E_ORDERING_DOMAIN: "pizzaos.app", PIZZAOS_E2E_DEMO_PASSWORD: "session-demo-browser-password" }, timeout: 60_000, reuseExistingServer: false },
    { command: "pnpm --filter @pizzaos/client exec next dev --hostname 127.0.0.1 --port 3941", url: `${client}/api/deploy-probe`,
      env: { ...common, PIZZAOS_APP_ORIGIN: client }, timeout: 120_000, reuseExistingServer: false },
    { command: "pnpm --filter @pizzaos/admin exec next dev --hostname 127.0.0.1 --port 3942", url: `${admin}/operazioni`,
      env: { ...common, PIZZAOS_APP_ORIGIN: admin }, timeout: 120_000, reuseExistingServer: false }
  ]
});
