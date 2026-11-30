import { expect, test as base } from "@playwright/test";

export * from "@playwright/test";

/** Reset only the local test service before creating the next scenario's pages. */
export const test = base.extend<{ isolatedMenuState: void }>({
  isolatedMenuState: [async ({ request }, use) => {
    const service = process.env.PIZZAOS_E2E_SERVICE_URL;
    const admin = process.env.PIZZAOS_E2E_ADMIN_URL;
    if (!service || !admin || new URL(service).hostname !== "127.0.0.1") throw new Error("Il catalogo richiede il servizio locale isolato.");
    const response = await request.post(`${service}/_test/reset-menu-state`, { headers: {
      "x-pizzaos-proxy-secret": "individual-e2e-proxy-secret-32-characters",
      "x-pizzaos-fixture-reset": "menu-ordering-reset", "x-pizzaos-origin": admin, origin: admin,
    }, data: {} });
    expect(response.ok(), await response.text()).toBe(true);
    await use();
  }, { auto: true }],
});
