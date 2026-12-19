import { expect, test, vi } from "vitest";
import { landingDestinations } from "../features/showcase/destinations";

const pilot = { VERCEL_ENV: "production", PIZZAOS_RELEASE_TARGET: "pilot", PIZZAOS_ENVIRONMENT: "test" };

test("the test pilot keeps its registration even on the production alias", () => {
  expect(landingDestinations(pilot)).toMatchObject({
    registration: "https://admin.pizzaos.app", cms: "https://admin.pizzaos.app",
    api: "https://api.pizzaos.app",
  });
});

test("no fallback to pilot on missing, inconsistent or inactive commercial bindings", () => {
  expect(() => landingDestinations({ NODE_ENV: "production" })).toThrow();
  for (const patch of [
    { PIZZAOS_RELEASE_TARGET: undefined }, { PIZZAOS_ENVIRONMENT: undefined },
    { PIZZAOS_RELEASE_TARGET: "sandbox" }, { PIZZAOS_ENVIRONMENT: "production" },
    { PIZZAOS_RELEASE_TARGET: "production", PIZZAOS_ENVIRONMENT: "production" },
    { LINK_ADMIN: "http://admin.invalid" }, { LINK_CLIENT: "https://user@client.pizzaos.app" },
    { LINK_ADMIN: "https://admin.example" }, { LINK_CLIENT: "https://client.example" },
    { PIZZAOS_SERVICE_URL: "https://api.pizzaos.app.example" },
  ]) expect(() => landingDestinations({ ...pilot, ...patch })).toThrow();
});

test("the deployment checks the real server resolver while loading the root layout", async () => {
  try {
    for (const [key, value] of Object.entries(pilot)) vi.stubEnv(key, value);
    vi.stubEnv("LINK_ADMIN", "https://wrong.example");
    vi.resetModules();
    await expect(import("../../app/layout")).rejects.toThrow("Destinazioni landing");
    vi.stubEnv("LINK_ADMIN", "https://admin.pizzaos.app/poc");
    vi.stubEnv("LINK_CLIENT", "https://client.pizzaos.app/poc");
    vi.stubEnv("PIZZAOS_SERVICE_URL", "https://api.pizzaos.app");
    vi.resetModules();
    await expect(import("../../app/layout")).resolves.toHaveProperty("default");
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});
