import { defineConfig } from "@playwright/test";
import base from "./playwright.store-logo.config";

process.env.PIZZAOS_E2E_CLIENT_URL = "http://127.0.0.1:4081";
process.env.PIZZAOS_E2E_ADMIN_URL = "http://127.0.0.1:4082";
export default defineConfig({ ...base,
  testMatch: "store-client-palette.spec.ts", outputDir: "test-results/store-client-palette",
  expect: { timeout: 60_000 },
  webServer: (Array.isArray(base.webServer) ? base.webServer : []).map(server => ({
    ...server,
    command: server.command.replace(/3941/g, "4081").replace(/3942/g, "4082"),
    url: server.url?.replace(/394/g, "408"),
    env: { ...server.env,
      ...(server.env?.PIZZAOS_E2E_SERVICE_PORT ? { PIZZAOS_E2E_SERVICE_PORT: "4084" } : {
        PIZZAOS_SERVICE_URL: "http://127.0.0.1:4084",
        PIZZAOS_APP_ORIGIN: server.env?.PIZZAOS_APP_ORIGIN?.replace(/394/g, "408") ?? "",
        PIZZAOS_BUILD_DIRECTORY: ".next-store-client-palette-e2e",
      }),
    },
  })),
});
