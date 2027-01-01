import type { PlaywrightTestConfig } from "@playwright/test";

interface OrderingServers {
  clientPort: number;
  adminPort: number;
  servicePort?: number;
  buildDirectory: string;
  serviceEnv?: Record<string, string>;
  clientEnv?: Record<string, string>;
}

const origin = (port: number) => `http://127.0.0.1:${port}`;

/** One fixture process and two Next servers per suite. Keep app-specific values out of the service. */
export function orderingServers({
  clientPort, adminPort, servicePort, buildDirectory, serviceEnv, clientEnv,
}: OrderingServers): PlaywrightTestConfig["webServer"] {
  const service = origin(servicePort ?? 3104);
  process.env.PIZZAOS_E2E_CLIENT_URL = origin(clientPort);
  process.env.PIZZAOS_E2E_ADMIN_URL = origin(adminPort);

  function appServer(app: "client" | "admin", port: number, route: string) {
    return {
      command: `pnpm --filter @pizzaos/${app} exec next dev --hostname 127.0.0.1 --port ${port}`,
      url: origin(port) + route,
      env: {
        PIZZAOS_APP_ORIGIN: origin(port),
        PIZZAOS_SERVICE_URL: service,
        PIZZAOS_PROXY_SECRET: "individual-e2e-proxy-secret-32-characters",
        PIZZAOS_BUILD_DIRECTORY: buildDirectory,
        ...(app === "client" ? clientEnv : {}),
      },
      timeout: 120_000,
      reuseExistingServer: false,
    };
  }

  return [
    {
      command: "pnpm --filter @pizzaos/checkout-api exec tsx ../../tests/fixtures/individual-service.ts",
      url: service + "/health",
      env: servicePort === undefined ? serviceEnv : { ...serviceEnv, PIZZAOS_E2E_SERVICE_PORT: String(servicePort) },
      timeout: 60_000,
      reuseExistingServer: false,
    },
    appServer("client", clientPort, "/ordina"),
    appServer("admin", adminPort, "/operazioni"),
  ];
}
