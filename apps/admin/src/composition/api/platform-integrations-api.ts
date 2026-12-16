import type { IntegrationSettingsPatch, PlatformIntegrations, PlatformIntegrationsApi } from "@pizzaos/domain";

async function request(path = "", patch?: IntegrationSettingsPatch): Promise<PlatformIntegrations> {
  const response = await fetch(`/api/pilot/v1/pilot/platform/integrations${path}`, {
    method: patch ? "PATCH" : "GET", cache: "no-store", credentials: "same-origin",
    headers: patch ? { "Content-Type": "application/json" } : undefined,
    body: patch ? JSON.stringify(patch) : undefined
  });
  if (!response.ok) {
    const body: { message?: unknown; code?: unknown } | null = await response.json().catch(() => null);
    throw Object.assign(new Error(response.status < 500 && typeof body?.message === "string" ? body.message : "Integrazioni temporaneamente non disponibili. Riprova."), {
      code: typeof body?.code === "string" ? body.code : undefined
    });
  }
  return response.json() as Promise<PlatformIntegrations>;
}
export const platformIntegrationsApi: PlatformIntegrationsApi = {
  get: () => request(), save: (id, patch) => request(`?id=${encodeURIComponent(id)}`, patch)
};
