// @vitest-environment node
import { createHmac } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { POST } from "../../app/api/demo-request/route";
import { POST as postGeneric } from "../../app/api/site/[action]/route";
import { createDemoRequestMessage } from "../features/home/demo-request-mail";
import { POLICY_CONSENT_MESSAGE } from "../features/home/policy-links";
import { readSite } from "../features/showcase/server";
import { sandboxRoutingValid } from "../features/showcase/sandbox";
import LandingPage, { generateMetadata } from "../../app/page";
import { headers } from "next/headers";
import { NextRequest } from "next/server";
import { middleware } from "../../middleware";

vi.mock("next/headers", () => ({ headers: vi.fn() }));

const host = "sandbox.pizzaos.app";
const origin = "https://" + host;
const api = "https://api.sandbox.pizzaos.app";
const handoff = "isolated-demo-handoff-test-only-credential";
const proxy = "isolated-site-proxy-test-only-credential";
const config = {
  PIZZAOS_RELEASE_TARGET: "sandbox", PIZZAOS_ENVIRONMENT: "test", PIZZAOS_SANDBOX_MODE: "demo",
  PIZZAOS_SERVICE_URL: api, LINK_ADMIN: "https://admin.sandbox.pizzaos.app/poc",
  LINK_CLIENT: "https://client.sandbox.pizzaos.app/poc",
};
const fields = {
  name: "Nome prova", pizzeriaName: "Sede prova", city: "Pisa", email: "test@example.test",
  requestId: "5fb55aa7-fe4a-4165-926d-ebaca303e22f",
  policyConsent: "accepted", message: createDemoRequestMessage("demo-access"),
};
const save = vi.fn<typeof fetch>();

function request(extra = {}, headers = {}) {
  return new Request(origin + "/api/demo-request", {
    method: "POST", headers: { host, origin, ...headers }, body: new URLSearchParams({ ...fields, ...extra }),
  });
}

beforeEach(() => {
  for (const [name, value] of Object.entries(config)) vi.stubEnv(name, value);
  vi.stubEnv("PIZZAOS_DEMO_HANDOFF_SECRET", handoff);
  vi.stubEnv("PIZZAOS_SITE_PROXY_SECRET", proxy);
  save.mockReset().mockImplementation(async () => Response.json({ ok: true }));
  vi.stubGlobal("fetch", save);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("anche in anteprima espone solo il modulo e richiede l'host Sandbox", async () => {
  const props = { searchParams: Promise.resolve({ preview: "1" }) };
  vi.mocked(headers).mockResolvedValue(new Headers({ host }));
  const page = renderToStaticMarkup(await LandingPage(props));
  expect(page).toContain("Scopri PizzaOS per la tua pizzeria");
  expect(page).toContain("demo-policy");
  expect(page).not.toMatch(/registrazione|demo-modal-close|demo-modal-admin-link|googletagmanager|clarity\.ms/);
  expect(page).not.toContain(handoff);
  expect(page).not.toContain(proxy);
  expect(await generateMetadata(props)).toEqual({});
  vi.mocked(headers).mockResolvedValue(new Headers({ host: "pilot.pizzaos.app" }));
  await expect(LandingPage(props)).rejects.toThrow();
  expect(save).not.toHaveBeenCalled();
});

test("salva solo il lead Sandbox confermato prima di concedere i due pass vincolati", async () => {
  save.mockRejectedValueOnce(new Error("network"));
  const first = await POST(request());
  expect(first.status).toBe(503);
  expect(await first.json()).not.toHaveProperty("demoAccess");
  const response = await POST(request());
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(save).toHaveBeenCalledTimes(2);
  for (const [url, options] of save.mock.calls) {
    expect(String(url)).toBe(api + "/v1/site/leads");
    expect(options).toMatchObject({ method: "POST", redirect: "error", headers: {
      "x-pizzaos-origin": "https://admin.sandbox.pizzaos.app", "x-pizzaos-proxy-secret": proxy,
    } });
    expect(JSON.parse(new TextDecoder().decode(options?.body as Uint8Array))).toEqual({
      requestId: fields.requestId, name: fields.name, store: fields.pizzeriaName, contact: fields.email,
      kind: "demo", message: [fields.message, "Città Pisa", POLICY_CONSENT_MESSAGE].join("\n"),
    });
  }
  const { demoAccess } = await response.json();
  for (const role of ["client", "admin"]) {
    const target = "https://" + role + ".sandbox.pizzaos.app";
    expect(demoAccess[role].action).toBe(target + "/api/pilot/auth/demo/handoff");
    const [claims, signature] = demoAccess[role].pass.split(".");
    expect(signature).toBe(createHmac("sha256", handoff).update(claims).digest("base64url"));
    expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toMatchObject({ origin: target });
  }
});

test.each(Object.keys(config))("rifiuta il profilo non verificabile per %s", async key => {
  vi.stubEnv(key, "pilot");
  expect(sandboxRoutingValid()).toBe(false);
  expect((await POST(request())).status).toBe(403);
  expect(save).not.toHaveBeenCalled();
});

test("nessun accesso a CMS, moduli non previsti, origini esterne o credenziali incomplete", async () => {
  await expect(readSite()).rejects.toThrow();
  for (const action of ["events", "leads"]) {
    expect((await postGeneric(request(), { params: Promise.resolve({ action }) })).status).toBe(404);
  }
  for (const extra of [{ policyConsent: "" }, { requestType: "contact", emailOrPhone: fields.email },
    { message: createDemoRequestMessage("free-trial") }, { attribution: "{}" }]) {
    expect((await POST(request(extra))).status).toBe(400);
  }
  for (const headers of [{ origin: "https://www.pizzaos.app" }, { host: host + ".example" }]) {
    expect((await POST(request({}, headers))).status).toBe(403);
  }
  for (const secret of [handoff, undefined, "short"]) {
    vi.stubEnv("PIZZAOS_SITE_PROXY_SECRET", secret);
    expect((await POST(request())).status).toBe(403);
  }
  expect(save).not.toHaveBeenCalled();
});

test("un errore del servizio o un conflitto non concede alcun pass", async () => {
  for (const status of [200, 202, 409, 429, 500]) {
    save.mockResolvedValueOnce(Response.json({ ok: status === 202 }, { status }));
    expect(await (await POST(request())).json()).toEqual({ success: false });
  }
});

test("il modulo può mostrare logo e sfondo ma non apre il sito commerciale", () => {
  for (const path of ["/", "/brand/pattern.svg", "/brand/logo-horizontal-color.svg", "/_next/static/main.js"]) {
    expect(middleware(new NextRequest(origin + path, { headers: { host } })).status).toBe(200);
  }
  for (const path of ["/funzionalita", "/api/site/leads", "/brand/altro.svg", "/registrazione"]) {
    expect(middleware(new NextRequest(origin + path, { headers: { host } })).status).toBe(404);
  }
});

test("anche un alias Sandbox erroneamente sul Pilot è bloccato prima del CMS o del salvataggio", async () => {
  vi.stubEnv("PIZZAOS_RELEASE_TARGET", "pilot");
  vi.stubEnv("PIZZAOS_SANDBOX_MODE", "");
  vi.stubEnv("PIZZAOS_SERVICE_URL", "https://api.pizzaos.app");
  vi.stubEnv("LINK_ADMIN", "https://admin.pizzaos.app/poc");
  vi.stubEnv("LINK_CLIENT", "https://client.pizzaos.app/poc");
  for (const path of ["/", "/funzionalita", "/api/site/leads", "/api/demo-request"]) {
    expect(middleware(new NextRequest(origin + path, { headers: { host } })).status).toBe(404);
  }
  expect((await POST(request())).status).toBe(403);
  expect((await postGeneric(request(), { params: Promise.resolve({ action: "leads" }) })).status).toBe(404);
  expect(save).not.toHaveBeenCalled();
});

test("la Sandbox operativa mostra gli ingressi privati e non invia richieste demo", async () => {
  vi.stubEnv("PIZZAOS_SANDBOX_MODE", "operational");
  vi.mocked(headers).mockResolvedValue(new Headers({ host }));
  const page = renderToStaticMarkup(await LandingPage({ searchParams: Promise.resolve({}) }));
  expect(page).not.toContain("<form");
  for (const area of ["admin", "client", "rider"]) expect(page).toContain("https://" + area + ".sandbox.pizzaos.app");
  expect(middleware(new NextRequest(origin + "/api/demo-request", { headers: { host } })).status).toBe(404);
  expect((await POST(request())).status).toBe(403);
  expect(save).not.toHaveBeenCalled();
});
