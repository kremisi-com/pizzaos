import { defineConfig } from "@playwright/test";
import publication from "./playwright.menu-publication.config";

process.env.PIZZAOS_E2E_ADMIN_URL = "http://127.0.0.1:3972";
process.env.PIZZAOS_E2E_SERVICE_URL = "http://127.0.0.1:3974";

export default defineConfig({ ...publication,
  testMatch: "menu-preview-availability.spec.ts",
  outputDir: "test-results/menu-preview-availability",
  webServer: (Array.isArray(publication.webServer) ? publication.webServer : []).map(server => ({
    ...server,
    command: server.command.replace(/3932/g, "3972"),
    url: server.url?.replace(/393/g, "397"),
    env: { ...server.env,
      ...(server.env?.PIZZAOS_E2E_SERVICE_PORT ? { PIZZAOS_E2E_SERVICE_PORT: "3974" } : {
        PIZZAOS_SERVICE_URL: "http://127.0.0.1:3974", PIZZAOS_APP_ORIGIN: "http://127.0.0.1:3972",
        PIZZAOS_BUILD_DIRECTORY: ".next-menu-preview-availability-e2e",
      }),
    },
  })),
});
