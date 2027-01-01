import { defineConfig } from "@playwright/test";
import { orderingServers } from "./tests/fixtures/ordering-servers";

const emailNote = "email-e2e-private-note";
process.env.PIZZAOS_E2E_EMAIL_NOTE = emailNote;

export default defineConfig({
  testDir: "./tests/e2e", testMatch: "operational-emails.spec.ts", workers: 1,
  outputDir: "test-results/operational-emails", timeout: 120_000, expect: { timeout: 25_000 },
  use: { trace: "retain-on-failure" },
  webServer: orderingServers({
    clientPort: 3701, adminPort: 3702, servicePort: 3704,
    buildDirectory: ".next-emails-e2e",
    serviceEnv: { PIZZAOS_E2E_EMAIL_NOTE: emailNote },
  }),
});
