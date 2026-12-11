import type { MenuTelemetryApi } from "@pizzaos/domain";

export function createMenuTelemetryApi(enabled = process.env.NEXT_PUBLIC_PIZZAOS_MENU_TELEMETRY_ENABLED === "true"): MenuTelemetryApi | undefined {
  if (!enabled) return undefined;
  return {
    async send(storeId, batch) {
      await fetch(`/api/pilot/v1/pilot/stores/${encodeURIComponent(storeId)}/menu-telemetry`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        keepalive: true,
        body: JSON.stringify(batch),
      });
    },
  };
}
