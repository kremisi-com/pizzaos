// @vitest-environment node
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GoogleTag } from "../../app/google-tag";
import { MicrosoftClarity } from "../../app/microsoft-clarity";
import { trackDemoAcquisition } from "../features/home/acquisition-analytics";
import { NextRequest } from "next/server";
import { middleware } from "../../middleware";
import { GET } from "../../app/api/deploy-probe/route";
import { POST } from "../../app/api/demo-request/route";
import { createDemoAccess } from "../features/home/demo-handoff";
import { landingDestinations } from "../features/showcase/destinations";
import { readSite, serviceHeaders } from "../features/showcase/server";

const host = "www.pizzaos.app";
const sha = "a".repeat(40);
const secret = "s".repeat(32);
const env = { PIZZAOS_RELEASE_TARGET: "production", PIZZAOS_ENVIRONMENT: "production",
  PIZZAOS_PRODUCTION_MODE: "public", PIZZAOS_SERVICE_URL: "https://api.pizzaos.app",
  PIZZAOS_RELEASE_SHA: sha, PIZZAOS_SITE_PROXY_SECRET: secret };
const visit = (authority = host, path = "/") => new NextRequest("https://" + authority + path, { headers: { host: authority } });
beforeEach(() => {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  vi.stubGlobal("fetch", vi.fn());
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("non carica gli analytics Pilot su Produzione", () => {
  vi.stubEnv("NEXT_PUBLIC_CLARITY_PROJECT_ID", "pilot");
  expect(GoogleTag()).toBeNull();
  expect(MicrosoftClarity()).toBeNull();
  const gtag = vi.fn();
  vi.stubGlobal("window", { gtag, location: { search: "" } });
  trackDemoAcquisition("generate_lead", "demo-access");
  expect(gtag).not.toHaveBeenCalled();
});

it("mantiene CMS e registrazione in Produzione, demo solo sulla Sandbox", async () => {
  expect(landingDestinations(env, host)).toEqual({ registration: "https://admin.pizzaos.app", cms: "https://admin.pizzaos.app",
    client: "https://client.sandbox.pizzaos.app", admin: "https://admin.sandbox.pizzaos.app", api: env.PIZZAOS_SERVICE_URL });
  expect(serviceHeaders()).toEqual({ "x-pizzaos-origin": "https://admin.pizzaos.app",
    "x-pizzaos-proxy-secret": createHmac("sha256", secret).update("pizzaos:site-proxy:v1").digest("hex") });
  expect(middleware(visit()).status).toBe(200);
  expect(await GET(visit()).json()).toEqual({ target: "production", mode: "public", surface: "landing", sha });
  expect((await POST(visit())).status).toBe(404);
  expect(middleware(visit(host, "/api/demo-request")).status).toBe(404);
  vi.stubEnv("PIZZAOS_DEMO_HANDOFF_SECRET", "x".repeat(32));
  vi.stubEnv("PIZZAOS_SITE_PROXY_SECRET", undefined);
  expect(createDemoAccess(host)).toBeUndefined();
  expect(GET(visit()).status).toBe(503);
  await expect(readSite()).rejects.toThrow("Listino non disponibile");
  expect(fetch).not.toHaveBeenCalled();
});
const contact = { requestType: "contact", emailOrPhone: "info@example.test", message: "Domanda", name: "Mario",
  requestId: "5fb55aa7-fe4a-4165-926d-ebaca303e22f" };
function submission(fields: Record<string, string>, origin = "https://" + host) {
  return new NextRequest("https://" + host + "/api/demo-request", {
    method: "POST", headers: { host, origin }, body: new URLSearchParams(fields),
  });
}

it("inoltra il contatto FAQ al solo CMS pubblico, senza concedere un pass", async () => {
  vi.stubEnv("PIZZAOS_DEMO_HANDOFF_SECRET", "x".repeat(32));
  const save = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ok: true }));
  vi.stubGlobal("fetch", save);
  const request = submission(contact);
  expect(middleware(request).status).toBe(200);
  const response = await POST(request);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ success: true });
  expect(save).toHaveBeenCalledTimes(1);
  const [url, options] = save.mock.calls[0];
  expect(String(url)).toBe("https://api.pizzaos.app/v1/site/leads");
  expect(options?.headers).toMatchObject(serviceHeaders());
  expect(JSON.parse(new TextDecoder().decode(options?.body as Uint8Array))).toEqual({
    kind: "contact", name: contact.name, contact: contact.emailOrPhone, requestId: contact.requestId, message: contact.message,
  });
});

it("rifiuta demo, dati di contatto mancanti e mittenti estranei prima di inoltrare", async () => {
  expect((await POST(submission({ ...contact, emailOrPhone: "" }))).status).toBe(400);
  expect((await POST(submission({ ...contact, requestType: "demo", email: contact.emailOrPhone,
    pizzeriaName: "Sede", policyConsent: "accepted" }))).status).toBe(404);
  expect((await POST(submission(contact, "https://pilot.pizzaos.app"))).status).toBe(403);
  expect(fetch).not.toHaveBeenCalled();
});
it("rifiuta configurazioni miste, ingressi Pilot e accessi diretti alle demo", () => {
  for (const patch of [{ NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_live_invalid" }, { PIZZAOS_COPY_RECEIVER: "private" }, { PIZZAOS_SANDBOX_MODE: "demo" },
    { PIZZAOS_PRODUCTION_MODE: undefined }, { PIZZAOS_ENVIRONMENT: "test" }, { PIZZAOS_SERVICE_URL: "https://api.pilot.pizzaos.app" },
    { LINK_ADMIN: "https://admin.pizzaos.app/poc" }, { LINK_CLIENT: "https://client.pizzaos.app/poc" }]) {
    expect(() => landingDestinations({ ...env, ...patch }, host)).toThrow();
  }
  expect(middleware(visit("pilot.pizzaos.app")).status).toBe(404);
  expect(GET(visit("sandbox.pizzaos.app")).status).toBe(404);
});
it("usa solo il Pilot dedicato dopo il trasferimento", () => {
  const pilot = { PIZZAOS_RELEASE_TARGET: "pilot", PIZZAOS_ENVIRONMENT: "test", PIZZAOS_PILOT_ALIASES: "dedicated",
    PIZZAOS_SERVICE_URL: "https://api.pilot.pizzaos.app", LINK_ADMIN: "https://admin.pilot.pizzaos.app/poc",
    LINK_CLIENT: "https://client.pilot.pizzaos.app/poc" };
  expect(landingDestinations(pilot, "pilot.pizzaos.app")).toMatchObject({
    cms: "https://admin.pilot.pizzaos.app", registration: "https://admin.pilot.pizzaos.app", api: pilot.PIZZAOS_SERVICE_URL,
  });
  expect(() => landingDestinations(pilot, host)).toThrow();
});
