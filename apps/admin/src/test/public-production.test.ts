// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { collectionMethods } from "../features/collection-methods";
import { GoogleTag } from "../../app/google-tag";
import { MicrosoftClarity } from "../../app/microsoft-clarity";
import { NextRequest } from "next/server";
import { middleware } from "../../middleware";
import { GET as probe } from "../../app/api/deploy-probe/route";
import { GET, POST } from "../../app/api/pilot/[...path]/route";
import { getExperienceMode } from "../composition/session-mode";

it("limita l’incasso fisico ai contanti solo in Produzione senza Stripe", () => {
  vi.stubEnv("NEXT_PUBLIC_PIZZAOS_PRODUCTION", "1");
  vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", undefined);
  expect(collectionMethods()).toEqual(["cash"]);
  vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "pk_live_example");
  expect(collectionMethods()).toEqual(["cash", "external"]);
  expect(collectionMethods(true)).toEqual(["cash"]);
  vi.stubEnv("NEXT_PUBLIC_PIZZAOS_PRODUCTION", undefined);
  vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", undefined);
  expect(collectionMethods()).toEqual(["cash", "external"]);
});

const sha = "a".repeat(40);
const host = "admin.pizzaos.app";
function visit(path: string, authority = host, method = "GET") {
  return new NextRequest("https://" + authority + path, { method,
    headers: { host: authority, "x-forwarded-host": host, origin: "https://" + authority } });
}
beforeEach(() => {
  for (const [key, value] of Object.entries({
    PIZZAOS_RELEASE_TARGET: "production", PIZZAOS_ENVIRONMENT: "production", PIZZAOS_PRODUCTION_MODE: "public",
    PIZZAOS_PAYMENTS_DISABLED: "true",
    PIZZAOS_SERVICE_URL: "https://api.pizzaos.app", PIZZAOS_APP_ORIGIN: "https://" + host,
    PIZZAOS_ORDERING_DOMAIN: "pizzaos.app", PIZZAOS_RELEASE_SHA: sha, PIZZAOS_PROXY_SECRET: "x".repeat(32),
    PIZZAOS_RIDER_ORIGIN: "https://rider.pizzaos.app",
  })) vi.stubEnv(key, value);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ mode: "demo" })));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("non carica gli analytics Pilot su Produzione", () => {
  vi.stubEnv("NEXT_PUBLIC_CLARITY_PROJECT_ID", "pilot");
  expect(GoogleTag()).toBeNull();
  expect(MicrosoftClarity()).toBeNull();
});

it("consente solo gli ingressi pubblici corretti, senza inviti o demo", async () => {
  expect((await middleware(visit("/"))).status).toBe(200);
  expect((await middleware(visit("/accesso"))).status).toBe(200);
  for (const path of ["/invito", "/poc", "/poc/ordini", "/tester/rider-path"]) expect((await middleware(visit(path))).status).toBe(404);
  for (const wrong of ["admin.pilot.pizzaos.app", "admin.sandbox.pizzaos.app", host + ":80", host + ".example"]) {
    expect((await middleware(visit("/", wrong))).status).toBe(404);
  }
  expect(await getExperienceMode(visit("/").headers, "__Host-pizzaos.demo-session=old")).toBe("live");
  expect(await (await GET(visit("/"), { params: Promise.resolve({ path: ["auth", "demo"] }) })).json()).toEqual({ active: false, enabled: false });
  expect((await POST(visit("/", host, "POST"), { params: Promise.resolve({ path: ["auth", "demo", "handoff"] }) })).status).toBe(403);
  expect(fetch).not.toHaveBeenCalled();
});
it("verifica il rilascio senza esporre credenziali", async () => {
  for (const surface of ["admin", "rider"]) {
    const response = await probe(visit("/api/deploy-probe", surface + ".pizzaos.app"));
    expect(await response.json()).toEqual({ surface, target: "production", mode: "public", sha });
  }
  vi.stubEnv("PIZZAOS_RELEASE_SHA", "incompleta");
  expect((await probe(visit("/api/deploy-probe"))).ok).toBe(false);
});
it.each([
  ["NEXT_PUBLIC_PIZZAOS_PRODUCTION", "0"],
  ["NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "pk_live_forbidden"],
  ["PIZZAOS_ENVIRONMENT", "test"], ["PIZZAOS_PRODUCTION_MODE", undefined], ["PIZZAOS_COPY_RECEIVER", "private"],
  ["PIZZAOS_SERVICE_URL", "https://api.pilot.pizzaos.app"], ["PIZZAOS_PROXY_SECRET", "weak"],
  ["PIZZAOS_SANDBOX_MODE", "operational"], ["PIZZAOS_ORDERING_DOMAIN", "pilot.pizzaos.app"],
  ["PIZZAOS_RIDER_ORIGIN", "https://admin.pizzaos.app"],
])("blocca il binding non valido di %s anche prima del proxy", async (key, value) => {
  vi.stubEnv(key, value);
  expect((await middleware(visit("/"))).status).toBe(404);
  expect((await GET(visit("/"), { params: Promise.resolve({ path: ["auth", "session"] }) })).ok).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});
it("separa Pilot dedicato evitando di riattivare gli ingressi pubblici", async () => {
  vi.stubEnv("PIZZAOS_PRODUCTION_MODE", undefined);
  vi.stubEnv("PIZZAOS_PILOT_ALIASES", "dedicated");
  vi.stubEnv("PIZZAOS_RELEASE_TARGET", "pilot");
  vi.stubEnv("PIZZAOS_ENVIRONMENT", "test");
  vi.stubEnv("PIZZAOS_APP_ORIGIN", "https://admin.pilot.pizzaos.app");
  vi.stubEnv("PIZZAOS_ORDERING_DOMAIN", "pilot.pizzaos.app");
  vi.stubEnv("PIZZAOS_SERVICE_URL", "https://api.pilot.pizzaos.app");
  vi.stubEnv("PIZZAOS_RIDER_ORIGIN", "https://rider.pilot.pizzaos.app");
  expect((await middleware(visit("/"))).status).toBe(404);
  expect((await middleware(visit("/", "admin.pilot.pizzaos.app"))).status).toBe(200);
});
