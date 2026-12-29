import { defineConfig } from "@playwright/test";
import checkout from "./playwright.checkout-alignment.config";

const clientOrigin = "http://127.0.0.1:3981";
const serviceOrigin = "http://127.0.0.1:3984";
process.env.PIZZAOS_E2E_CLIENT_URL = clientOrigin;

export default defineConfig({ ...checkout, testMatch: ["checkout-profile.spec.ts", "customer-membership-profile.spec.ts"], outputDir: "test-results/checkout-profile", timeout: 240_000,
  webServer: [
    {
      command: "pnpm --filter @pizzaos/checkout-api exec tsx ../../tests/fixtures/individual-service.ts",
      url: `${serviceOrigin}/health`,
      env: { PIZZAOS_E2E_SERVICE_PORT: "3984", PIZZAOS_E2E_EMPTY_CONTACT: "1", PIZZAOS_E2E_PRIOR_COMPLETION: "bob" },
      timeout: 60_000,
      reuseExistingServer: false,
    },
    {
      command: "pnpm --filter @pizzaos/client exec next dev --hostname 127.0.0.1 --port 3981",
      url: `${clientOrigin}/ordina`,
      env: {
        PIZZAOS_SERVICE_URL: serviceOrigin,
        PIZZAOS_PROXY_SECRET: "individual-e2e-proxy-secret-32-characters",
        PIZZAOS_BUILD_DIRECTORY: ".next-checkout-profile-e2e",
        PIZZAOS_APP_ORIGIN: clientOrigin,
      },
      timeout: 120_000,
      reuseExistingServer: false,
    },
  ],
});
