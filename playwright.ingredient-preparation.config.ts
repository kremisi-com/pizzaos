import { defineConfig } from "@playwright/test";
import publication from "./playwright.menu-publication.config";

process.env.PIZZAOS_E2E_ADMIN_URL = "http://127.0.0.1:3992";
process.env.PIZZAOS_E2E_SERVICE_URL = "http://127.0.0.1:3994";

export default defineConfig({ ...publication,
  testMatch: "ingredient-preparation.spec.ts",
  outputDir: "test-results/ingredient-preparation",
  timeout: 180_000,
  webServer: (Array.isArray(publication.webServer) ? publication.webServer : []).map(server => ({
    ...server,
    command: server.command.replace(/3932/g, "3992"),
    url: server.url?.replace(/393/g, "399"),
    env: { ...server.env,
      ...(server.env?.PIZZAOS_E2E_SERVICE_PORT ? { PIZZAOS_E2E_SERVICE_PORT: "3994" } : {
        PIZZAOS_SERVICE_URL: "http://127.0.0.1:3994", PIZZAOS_APP_ORIGIN: "http://127.0.0.1:3992",
        PIZZAOS_BUILD_DIRECTORY: ".next-ingredient-preparation-e2e",
      }),
    },
  })),
});
