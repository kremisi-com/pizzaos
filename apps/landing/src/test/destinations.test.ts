import { expect, test } from "vitest";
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
