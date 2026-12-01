import process from "node:process";
import { runPnpm, reportFailure } from "./run-pnpm-commands.mjs";
import { ensurePocCertificate } from "./poc-tls.mjs";

const environment = {
  PIZZAOS_SERVICE_URL: "http://127.0.0.1:3114",
  PIZZAOS_PROXY_SECRET: "individual-e2e-proxy-secret-32-characters",
  PIZZAOS_BUILD_DIRECTORY: ".next-poc-e2e",
};

try {
  ensurePocCertificate();
  // Build before Playwright starts its bounded server-readiness checks.
  for (const [name, origin] of [
    ["landing", "https://127.0.0.1:3010"],
    ["client", "https://127.0.0.1:3001"],
    ["admin", "https://127.0.0.1:3002"],
  ]) await runPnpm(["--filter", `@pizzaos/${name}`, "build"], { ...environment, PIZZAOS_APP_ORIGIN: origin });
  await runPnpm(["exec", "playwright", "test", ...process.argv.slice(2)], { PIZZAOS_E2E_POC_HTTPS: "1" });
} catch (error) { reportFailure(error); }
