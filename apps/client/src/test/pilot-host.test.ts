import { afterEach, expect, it, vi } from "vitest";
import { resolveClientHost } from "../composition/ordering-host";

afterEach(() => vi.unstubAllEnvs());

it("mantiene il client Pilot distinto dalle sedi e dagli altri ingressi", async () => {
  vi.stubEnv("PIZZAOS_APP_ORIGIN", "https://client.pizzaos.app");
  vi.stubEnv("PIZZAOS_ORDERING_DOMAIN", "pizzaos.app");
  vi.stubEnv("PIZZAOS_RELEASE_TARGET", "pilot");
  vi.stubEnv("PIZZAOS_ENVIRONMENT", "test");
  const resolve = (host: string) => resolveClientHost(new Headers({ host }));
  for (const host of ["client.pilot.pizzaos.app", "client.pizzaos.app"]) {
    expect(await resolve(host)).toEqual({ origin: "https://" + host, storefront: false });
  }
  expect(await resolve("roma.pizzaos.app")).toEqual({ origin: "https://roma.pizzaos.app", storefront: true });
  for (const host of ["pilot.pizzaos.app", "sandbox.pizzaos.app", "admin.pilot.pizzaos.app", "client.sandbox.pizzaos.app"]) {
    expect(await resolve(host)).toBeNull();
  }
  vi.stubEnv("PIZZAOS_RELEASE_TARGET", "sandbox");
  expect(await resolve("client.pilot.pizzaos.app")).toBeNull();
  vi.stubEnv("PIZZAOS_RELEASE_TARGET", "pilot");
  vi.stubEnv("PIZZAOS_ORDERING_DOMAIN", undefined);
  expect(await resolve("client.pilot.pizzaos.app")).toBeNull();
});
