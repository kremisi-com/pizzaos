// @vitest-environment node
import { NextRequest } from "../apps/admin/node_modules/next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { middleware as admin } from "../apps/admin/middleware";
import { middleware as client } from "../apps/client/middleware";
import * as adminProxy from "../apps/admin/app/api/pilot/[...path]/route";
import * as clientProxy from "../apps/client/app/api/pilot/[...path]/route";

describe.each([
  { surface: "admin", middleware: admin, proxy: adminProxy, demo: ["/poc/menu"], live: [
    "/rider", "/registrazione", "/operazioni", "/piattaforma", "/proposta"
  ] },
  { surface: "client", middleware: client, proxy: clientProxy, demo: ["/menu", "/product/margherita", "/checkout"], live: [
    "/ordina", "/ordina/checkout", "/ordina/carrello", "/termini"
  ] }
])("Sandbox $surface", ({ surface, middleware, proxy, demo, live }) => {
  const host = surface + ".sandbox.pizzaos.app";
  const origin = "https://" + host;
  const landing = "https://sandbox.pizzaos.app";
  const session = "__Host-pizzaos.demo-session=opaque";
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    vi.stubEnv("PIZZAOS_RELEASE_TARGET", "sandbox");
    vi.stubEnv("PIZZAOS_ENVIRONMENT", "test");
    vi.stubEnv("PIZZAOS_SANDBOX_MODE", "demo");
    vi.stubEnv("PIZZAOS_APP_ORIGIN", origin);
    vi.stubEnv("PIZZAOS_SERVICE_URL", "https://api.sandbox.pizzaos.app");
    vi.stubEnv("PIZZAOS_PROXY_SECRET", "s".repeat(32));
    vi.stubEnv("PIZZAOS_RIDER_ORIGIN", undefined);
    vi.stubEnv("PIZZAOS_ORDERING_DOMAIN", undefined);
    vi.stubGlobal("fetch", fetchMock.mockReset());
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  function page(path: string, cookie = "", authority = host) {
    return middleware(new NextRequest(origin + path, { headers: { host: authority, cookie } }));
  }

  function call(path: string, method: "POST" | "GET", source = origin) {
    const request = new NextRequest(origin + "/api/pilot/" + path + "?return=https://example.test", {
      method, headers: { host, origin: source, cookie: "authjs.session-token=private; " + session,
        "content-type": "application/x-www-form-urlencoded" },
      body: method === "POST" ? "pass=opaque" : undefined
    });
    return proxy[method](request, { params: Promise.resolve({ path: path.split("/") }) });
  }

  it("la Sandbox richiede la demo autorizzata anche con link diretto", async () => {
    for (const path of ["/", "/poc", ...demo]) {
      expect((await page(path)).headers.get("location")).toBe(landing + "/");
      fetchMock.mockResolvedValueOnce(Response.json({ mode: "live" }));
      expect((await page(path, session)).headers.get("location")).toBe(landing + "/");
      fetchMock.mockResolvedValueOnce(Response.json({ mode: "demo" }));
      const response = await page(path, "_ga=other; " + session);
      expect(response.headers.get("x-middleware-next")).toBe("1");
      expect(response.headers.get("content-security-policy")).toContain("connect-src 'self'");
    }
    expect(fetchMock.mock.calls.every(([url, init]) => String(url) === "https://api.sandbox.pizzaos.app/api/pilot/auth/mode" &&
      new Headers(init?.headers).get("x-pizzaos-origin") === origin &&
      new Headers(init?.headers).get("cookie") === session)).toBe(true);
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    expect((await page("/poc", session)).headers.get("location")).toBe(landing + "/");
  });

  it("esclude gli host estranei, le pagine operative e l'accesso diretto alle API", async () => {
    for (const path of ["/accesso", "/oauth/mcp/authorize", ...live]) {
      expect((await page(path, session)).headers.get("location")).toBe(landing + "/");
    }
    expect((await page("/poc", session, `${surface}.pilot.pizzaos.app`)).status).toBe(404);
    expect((await call("auth/demo/handoff", "POST", "https://pilot.pizzaos.app")).status).toBe(403);
    expect((await call("auth/demo/signout", "POST", landing)).status).toBe(403);
    expect((await call("auth/demo", "POST")).status).toBe(403);
    expect((await call("auth/callback/google", "GET")).status).toBe(403);
    expect((await call("v1/pilot/orders", "GET")).status).toBe(403);
    expect((await call("v1/pilot/checkout", "POST")).status).toBe(403);
    vi.stubEnv("PIZZAOS_SERVICE_URL", "https://api.pizzaos.app");
    expect((await page("/poc", session)).status).toBe(404);
    expect((await call("auth/demo/handoff", "POST", landing)).ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("inoltra l'invito soltanto alla Sandbox senza query o redirect esterni", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 303, headers: { location: "/poc" } }));
    expect((await call("auth/demo/handoff", "POST", landing)).headers.get("location")).toBe("/poc");
    const [url, options] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.sandbox.pizzaos.app/api/pilot/auth/demo/handoff");
    expect(new Headers(options?.headers).get("x-pizzaos-origin")).toBe(origin);
    expect(new Headers(options?.headers).get("cookie")).toBe(session);
    expect(options?.redirect).toBe("manual");
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 303, headers: { location: "//example.com" } }));
    expect((await call("auth/demo/handoff", "POST", landing)).status).toBe(502);
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 303, headers: { location: "/" } }));
    expect((await call("auth/demo/signout", "POST")).headers.get("location")).toBe("/");
  });

  it.each([
    ["PIZZAOS_RELEASE_TARGET", "pilot"], ["PIZZAOS_ENVIRONMENT", "production"],
    ["PIZZAOS_SANDBOX_MODE", undefined], ["PIZZAOS_APP_ORIGIN", "https://admin.pizzaos.app"],
    ["PIZZAOS_RIDER_ORIGIN", "https://rider.pizzaos.app"], ["PIZZAOS_ORDERING_DOMAIN", "pizzaos.app"],
    ["PIZZAOS_PROXY_SECRET", undefined]
  ])("in caso di configurazione incoerente blocca la demo prima della rete (%s)", async (key, value) => {
    vi.stubEnv(key, value);
    expect((await page("/", session)).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
