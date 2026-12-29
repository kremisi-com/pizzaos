import { afterEach, expect, it, vi } from "vitest";
import { resolveOperationalHost } from "../composition/operational-host";

afterEach(() => vi.unstubAllEnvs());

it("riconosce soltanto la coppia Pilot verificata e mantiene i ruoli degli host storici", () => {
  vi.stubEnv("PIZZAOS_APP_ORIGIN", "https://admin.pizzaos.app");
  vi.stubEnv("PIZZAOS_RIDER_ORIGIN", "https://rider.pizzaos.app");
  vi.stubEnv("PIZZAOS_RELEASE_TARGET", "pilot");
  vi.stubEnv("PIZZAOS_ENVIRONMENT", "test");
  const resolve = (host: string) => resolveOperationalHost({
    url: "https://admin.pizzaos.app", headers: new Headers({ host, "x-forwarded-host": "admin.pilot.pizzaos.app" })
  });
  for (const surface of ["admin", "rider"]) {
    for (const host of [surface + ".pizzaos.app", surface + ".pilot.pizzaos.app"]) {
      expect(resolve(host)).toEqual({ origin: "https://" + host, surface, separateHosts: true });
    }
  }
  for (const host of ["admin.sandbox.pizzaos.app", "admin.pilot.pizzaos.app.invalid", "client.pilot.pizzaos.app", "admin.pilot.pizzaos.app:80"]) {
    expect(resolve(host)).toBeNull();
  }
  vi.stubEnv("PIZZAOS_ENVIRONMENT", "production");
  expect(resolve("admin.pilot.pizzaos.app")).toBeNull();
});
