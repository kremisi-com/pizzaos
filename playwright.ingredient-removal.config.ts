import { defineConfig } from "@playwright/test";
import base from "./playwright.menu-ordering.config";

const isolated = (value: string) => value.replaceAll("3731", "4171").replaceAll("3732", "4172").replaceAll("3734", "4174");
process.env.PIZZAOS_E2E_CLIENT_URL = "http://127.0.0.1:4171";
process.env.PIZZAOS_E2E_ADMIN_URL = "http://127.0.0.1:4172";
process.env.PIZZAOS_E2E_SERVICE_URL = "http://127.0.0.1:4174";

export default defineConfig({
  ...base, testMatch: "ingredient-removal.spec.ts", outputDir: "test-results/ingredient-removal",
  webServer: (Array.isArray(base.webServer) ? base.webServer : []).filter(server => !server.command.includes("@pizzaos/client")).map(server => ({
    ...server, timeout: 180_000, stdout: "pipe", command: isolated(server.command), url: server.url && isolated(server.url),
    env: Object.fromEntries(Object.entries(server.env ?? {}).map(([key, value]) => [key,
      key === "PIZZAOS_BUILD_DIRECTORY" ? ".next-ingredient-removal-e2e" : value === undefined ? undefined : isolated(value)]))
  }))
});
