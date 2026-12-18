import { defineConfig } from "@playwright/test";

const basePort = Number(process.env.PIZZAOS_LANDING_TEST_BASE ?? 3900);
if (!Number.isInteger(basePort) || basePort < 1024 || basePort > 65531) throw new Error("Porta di test non valida.");

const client = `http://client.localhost:${basePort + 1}`;
const admin = `http://admin.localhost:${basePort + 2}`;
const landing = `http://landing.localhost:${basePort + 3}`;
const service = `http://127.0.0.1:${basePort + 4}`;
const secret = "browser-test-only-landing-handoff-secret";
const appEnv = {
  PIZZAOS_BUILD_DIRECTORY: ".next-landing-poc",
  PIZZAOS_SERVICE_URL: service,
  PIZZAOS_PROXY_SECRET: "individual-e2e-proxy-secret-32-characters",
};

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "landing-poc.spec.ts",
  workers: 1,
  timeout: 65_000,
  expect: { timeout: 20_000 },
  outputDir: "./.codex/test-results/landing-poc",
  use: { trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: [
    { command: "pnpm --filter @pizzaos/checkout-api exec tsx ../../tests/fixtures/individual-service.ts", url: `${service}/health`, reuseExistingServer: false,
      env: { PIZZAOS_E2E_SERVICE_PORT: String(basePort + 4), PIZZAOS_E2E_DEMO_PASSWORD: "demo-handoff-browser-password", PIZZAOS_E2E_DEMO_LANDING_ORIGIN: landing } },
    { command: `pnpm --filter @pizzaos/client exec next dev --hostname 127.0.0.1 --port ${basePort + 1}`, port: basePort + 1, reuseExistingServer: false,
      env: { ...appEnv, PIZZAOS_APP_ORIGIN: client } },
    { command: `pnpm --filter @pizzaos/admin exec next dev --hostname 127.0.0.1 --port ${basePort + 2}`, port: basePort + 2, reuseExistingServer: false,
      env: { ...appEnv, PIZZAOS_APP_ORIGIN: admin, PIZZAOS_RIDER_ORIGIN: `http://rider.localhost:${basePort + 2}` } },
    { command: `pnpm --filter @pizzaos/landing exec next dev --hostname 127.0.0.1 --port ${basePort + 3}`, port: basePort + 3, reuseExistingServer: false,
      env: { PIZZAOS_BUILD_DIRECTORY: ".next-landing-poc", PIZZAOS_SERVICE_URL: service, PIZZAOS_DEMO_HANDOFF_SECRET: secret, LINK_CLIENT: client, LINK_ADMIN: admin } },
  ],
});
