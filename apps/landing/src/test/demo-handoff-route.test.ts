// @vitest-environment node

import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { POST } from "../../app/api/demo-request/route";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const landingOrigin = "https://pizzaos.example.test";
const handoffSecret = "test-only-landing-handoff-signature-secret";
const service = "https://service.example.test";
const demoFields = {
  name: "Richiedente Test",
  email: "richiedente@example.test",
  pizzeriaName: "Pizzeria di prova",
  city: "Roma",
  message: "Vorrei provare la demo",
  policyConsent: "accepted",
};

type DemoRouteResult = {
  success: boolean;
  demoAccess?: {
    client: { action: string; pass: string };
    admin: { action: string; pass: string };
  };
};

const saveLead = vi.fn<typeof fetch>();

async function submit(fields: Record<string, string> = demoFields, host?: string) {
  const requestBody = new FormData();
  requestBody.set("requestId","request");
  for (const [name, value] of Object.entries(fields)) requestBody.set(name, value);

  return POST(new NextRequest(`${landingOrigin}/api/demo-request`, {
    headers: host ? { host } : undefined,
    method: "POST",
    body: requestBody,
  }));
}

beforeEach(() => {
  vi.stubEnv("PIZZAOS_DEMO_HANDOFF_SECRET", handoffSecret);
  vi.stubEnv("PIZZAOS_SERVICE_URL", service);
  vi.stubEnv("LINK_CLIENT", undefined);
  vi.stubEnv("LINK_ADMIN", undefined);
  saveLead.mockReset().mockImplementation(async () => Response.json({
    ok: true,
  }));
  vi.stubGlobal("fetch", saveLead);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("POST /api/demo-request", () => {
  it("mantiene le demo sul dominio Pilot", async () => {
    vi.stubEnv("PIZZAOS_RELEASE_TARGET", "pilot");
    vi.stubEnv("PIZZAOS_ENVIRONMENT", "test");
    vi.stubEnv("PIZZAOS_SERVICE_URL", "https://api.pizzaos.app");
    const response = await submit(demoFields, "pilot.pizzaos.app");
    const body = await response.json() as DemoRouteResult;
    for (const role of ["client", "admin"] as const) {
      expect(body.demoAccess?.[role].action).toBe(`https://${role}.pilot.pizzaos.app/api/pilot/auth/demo/handoff`);
    }
  });
  it("issues two short-lived, host-bound passes after the service saves a demo request", async () => {
    vi.stubEnv("LINK_CLIENT", "https://cliente.example.test/poc");
    vi.stubEnv("LINK_ADMIN", "https://ristorante.example.test/poc");
    const response = await submit();
    const completedAt = Date.now();
    const body = await response.json() as DemoRouteResult;

    expect(response.ok).toBe(true);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.success).toBe(true);
    expect(saveLead).toHaveBeenCalledTimes(1);
    expect(String(saveLead.mock.calls[0]?.[0])).toBe(service+"/v1/site/leads");
    const payload=JSON.parse(new TextDecoder().decode(saveLead.mock.calls[0]?.[1]?.body as Uint8Array));
    expect(payload).toMatchObject({kind:"demo",name:demoFields.name,contact:demoFields.email,store:demoFields.pizzeriaName});
    expect(payload.message).toContain(demoFields.city);

    const recipients = [
      [body.demoAccess?.client, "https://cliente.example.test"],
      [body.demoAccess?.admin, "https://ristorante.example.test"],
    ] as const;

    for (const [access, origin] of recipients) {
      expect(access?.action).toBe(`${origin}/api/pilot/auth/demo/handoff`);
      const pass = access?.pass ?? "";
      expect(pass).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
      const [payload, signature] = pass.split(".");
      expect(signature).toBe(createHmac("sha256", handoffSecret).update(payload).digest("base64url"));

      const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
      expect(claims).toEqual({ purpose: "landing-demo", origin, expires: expect.any(Number) });
      expect(claims.expires).toBeGreaterThan(completedAt);
      expect(claims.expires).toBeLessThanOrEqual(completedAt + 600_000);
    }
  });

  it("uses the public client and admin hosts after a free-trial request when links are unset", async () => {
    const response = await submit({
      ...demoFields,
      message: 'Richiesta inviata dopo il click sul pulsante "Inizia la prova gratuita".',
    });
    const body = await response.json() as DemoRouteResult;

    expect(body.demoAccess?.client.action).toBe("https://client.pizzaos.app/api/pilot/auth/demo/handoff");
    expect(body.demoAccess?.admin.action).toBe("https://admin.pizzaos.app/api/pilot/auth/demo/handoff");
  });

  it.each([undefined, "too-short"])("fails closed when the handoff secret is %s", async (secret) => {
    vi.stubEnv("PIZZAOS_DEMO_HANDOFF_SECRET", secret);
    const response = await submit();
    const body = await response.json();

    expect(response.ok).toBe(false);
    expect(body).toMatchObject({ success: false });
    expect(body).not.toHaveProperty("demoAccess");
  });

  it("does not grant access after a successful contact request", async () => {
    const response = await submit({
      requestType: "contact",
      name: demoFields.name,
      emailOrPhone: demoFields.email,
      message: demoFields.message,
      policyConsent: demoFields.policyConsent,
    });
    const body = await response.json();

    expect(response.ok).toBe(true);
    expect(body).toMatchObject({ success: true });
    expect(body).not.toHaveProperty("demoAccess");
  });

  it("does not call the service or grant access when a submission is invalid", async () => {
    const response = await submit({ ...demoFields, email: "" });
    const body = await response.json();

    expect(response.ok).toBe(false);
    expect(body).toMatchObject({ success: false });
    expect(body).not.toHaveProperty("demoAccess");
    expect(saveLead).not.toHaveBeenCalled();
  });

  it("nega i pass senza consenso e senza conferma del servizio",async()=>{
    expect((await submit({...demoFields,policyConsent:""})).status).toBe(400);
    expect(saveLead).not.toHaveBeenCalled();
    saveLead.mockResolvedValueOnce(Response.json({ok:false}));
    expect(await (await submit()).json()).not.toHaveProperty("demoAccess");
  });
  it("does not grant access when lead storage fails", async () => {
    saveLead.mockResolvedValueOnce(Response.json({ success: false }, { status: 502 }));
    const response = await submit();
    const body = await response.json();

    expect(response.ok).toBe(false);
    expect(body).toMatchObject({ success: false });
    expect(body).not.toHaveProperty("demoAccess");
  });
});
