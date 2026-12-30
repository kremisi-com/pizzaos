import { afterEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "../../middleware";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const origin = "https://client.sandbox.pizzaos.app";

it("richiede una sessione valida anche sul dominio generale, senza wildcards", async () => {
  vi.stubEnv("PIZZAOS_RELEASE_TARGET", "sandbox");
  vi.stubEnv("PIZZAOS_ENVIRONMENT", "test");
  vi.stubEnv("PIZZAOS_SANDBOX_MODE", "operational");
  vi.stubEnv("PIZZAOS_APP_ORIGIN", origin);
  vi.stubEnv("PIZZAOS_SERVICE_URL", "https://api.sandbox.pizzaos.app");
  vi.stubEnv("PIZZAOS_PROXY_SECRET", "s".repeat(32));
  const read = vi.fn().mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce(Response.json(null)).mockResolvedValueOnce(Response.json({ user: { id: "test" } }));
  vi.stubGlobal("fetch", read);
  const visit = (path: string, host = new URL(origin).host) =>
    middleware(new NextRequest(origin + path, { headers: { host, cookie: "session=1", "x-pizzaos-sandbox-actor": "forged" } }));
  expect((await visit("/poc")).status).toBe(404);
  expect((await visit("/invito", "roma.sandbox.pizzaos.app")).status).toBe(404);
  expect((await visit("/invito")).status).toBe(200);
  const failure = await visit("/ordina");
  expect(failure.status).toBe(503);
  expect(failure.headers.has("location")).toBe(false);
  expect(await failure.text()).toContain("Controlla la sessione");
  expect((await visit("/ordina")).headers.get("location")).toBe(origin + "/invito");
  const allowed = await visit("/ordina");
  expect(allowed.status).toBe(200);
  expect(allowed.headers.get("x-middleware-request-x-pizzaos-sandbox-actor")).toBe("test");
  expect((await visit("/invito")).headers.has("x-middleware-request-x-pizzaos-sandbox-actor")).toBe(false);
  expect(read).toHaveBeenCalledTimes(3);
  expect(allowed.headers.get("content-security-policy")).toContain("frame-src 'none'");
  vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "pk_test_example");
  expect((await visit("/invito")).headers.get("content-security-policy")).toContain("frame-src 'none'");
  read.mockResolvedValueOnce(Response.json({ user: { id: "test" } }));
  const withCards = (await visit("/ordina")).headers.get("content-security-policy");
  expect(withCards).toContain("connect-src 'self' https://api.stripe.com");
  expect(withCards).toContain("frame-src https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com");
  expect(withCards).not.toContain("google");
  vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "pk_live_invalid");
  read.mockResolvedValueOnce(Response.json({ user: { id: "test" } }));
  expect((await visit("/ordina/checkout")).headers.get("content-security-policy")).toContain("frame-src 'none'");
});
