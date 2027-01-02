import { createHmac, generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createDemoAccess } from "./demo-access";

const landingOrigin = "https://landing.example.test";
const clientOrigin = "https://client.example.test";
const adminOrigin = "https://admin.example.test";
const handoffPath = "/api/pilot/auth/demo/handoff";
const modePath = "/api/pilot/auth/mode";
const handoffSecret = "test-only-landing-handoff-signature-secret";

const sessionOptions = {
  secret: "test-only-demo-session-secret",
  handoff: { secret: handoffSecret, origin: landingOrigin },
};

function signPass(origin: string, expires = Date.now() + 60_000) {
  const payload = Buffer.from(JSON.stringify({ purpose: "landing-demo", origin, expires })).toString("base64url");
  const signature = createHmac("sha256", handoffSecret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function requestHandoff(
  target: string,
  { pass, origin, method = "POST" }: { pass?: string; origin?: string; method?: string },
) {
  return new Request(`${target}${handoffPath}`, {
    method,
    headers: origin === undefined ? undefined : { Origin: origin },
    body: method === "POST" ? new URLSearchParams(pass === undefined ? {} : { pass }) : undefined,
  });
}

describe("POST /api/pilot/auth/demo/handoff", () => {
  it.each(["client", "admin"])("verifica il pass pubblico solo sul destinatario Pilot %s", async role => {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const source = "https://www.pizzaos.app";
    const target = `https://${role}.pilot.pizzaos.app`;
    const technical = "https://pilot.pizzaos.app";
    const { handle } = createDemoAccess({ ...sessionOptions, password: "fixture-password",
      handoff: { secret: handoffSecret, origin: technical }, pocPublicKey: publicKey });
    function signed(change = {}, key = privateKey) {
      const payload = Buffer.from(JSON.stringify({ purpose: "landing-demo", origin: target, expires: Date.now() + 60_000, ...change })).toString("base64url");
      return payload + "." + sign(null, Buffer.from(payload), key).toString("base64url");
    }
    const post = (pass: string, origin = source, destination = target) => handle(requestHandoff(destination, { origin, pass }));
    const response = await post(signed());
    expect(response?.headers.get("location")).toBe("/poc");
    expect(response?.headers.get("set-cookie")).toContain("__Host-pizzaos.demo-session");
    expect((await post(signPass(target), technical))?.headers.get("location")).toBe("/poc");
    for (const pass of [signPass(target), signed({ origin: clientOrigin }), signed({ purpose: "other" }),
      signed({ expires: Date.now() - 1 }), signed({ expires: Date.now() + 660_000 }), signed({ email: "fixture@example.org" }),
      signed({}, generateKeyPairSync("ed25519").privateKey), signed() + "=", signed() + ".extra"]) {
      expect((await post(pass))?.headers.has("set-cookie")).toBe(false);
    }
    for (const destination of ["https://rider.pilot.pizzaos.app", "https://client.pizzaos.app", "https://admin.pizzaos.app"]) {
      expect((await post(signed({ origin: destination }), source, destination))?.status).toBe(403);
    }
    expect((await post(signed(), technical))?.headers.has("set-cookie")).toBe(false);
    expect((await post(signed(), "https://other.example.org"))?.status).toBe(403);
  });
  it.each(["client", "admin"])("separa la demo %s del Pilot dagli indirizzi storici", async role => {
    const { handle } = createDemoAccess({ ...sessionOptions, password: "test-demo-password",
      handoff: { secret: handoffSecret, origin: "https://www.pizzaos.app" } });
    const target = `https://${role}.pilot.pizzaos.app`;
    const pass = signPass(target);
    expect((await handle(requestHandoff(target, { origin: "https://pilot.pizzaos.app", pass })))?.headers.get("location")).toBe("/poc");
    expect((await handle(requestHandoff(target, { origin: "https://www.pizzaos.app", pass })))?.status).toBe(403);
    expect((await handle(requestHandoff(`https://${role}.pizzaos.app`, { origin: "https://pilot.pizzaos.app", pass })))?.status).toBe(403);
  });
  const { handle } = createDemoAccess({ ...sessionOptions, password: "test-demo-password" });

  it.each([clientOrigin, adminOrigin])("opens /poc and creates a host-only demo session on %s", async (target) => {
    const pass = signPass(target);
    const request = () => requestHandoff(target, { origin: landingOrigin, pass });
    const response = await handle(request());

    expect(response?.status).toBe(303);
    expect(response?.headers.get("location")).toBe("/poc");
    const cookie = response?.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/;\s*HttpOnly(?:;|$)/i);
    expect(cookie).not.toMatch(/;\s*Domain=/i);

    const cookiePair = cookie.split(";", 1)[0];
    const modeResponse = await handle(new Request(`${target}${modePath}`, { headers: { Cookie: cookiePair } }));
    expect(modeResponse?.status).toBe(200);
    expect(await modeResponse?.json()).toMatchObject({ mode: "demo" });

    expect((await handle(request()))?.headers.get("set-cookie")).toMatch(/;\s*HttpOnly(?:;|$)/i);
  });

  it.each([
    ["admin", clientOrigin, adminOrigin],
    ["client", adminOrigin, clientOrigin],
  ])("refuses to open the %s POC with the other host's pass", async (_surface, signedOrigin, target) => {
    const response = await handle(requestHandoff(target, { origin: landingOrigin, pass: signPass(signedOrigin) }));

    expect(response?.status).toBe(303);
    expect(response?.headers.get("location")).toBe("/poc?errore=invito");
    expect(response?.headers.has("set-cookie")).toBe(false);
  });

  it.each([
    ["missing", () => undefined],
    ["expired", () => signPass(clientOrigin, Date.now() - 60_000)],
    ["altered", () => {
      const [payload, signature] = signPass(clientOrigin).split(".");
      const replacement = signature[0] === "A" ? "B" : "A";
      return `${payload}.${replacement}${signature.slice(1)}`;
    }],
  ])("rejects a %s pass without issuing a session cookie", async (_description, createPass) => {
    const response = await handle(requestHandoff(clientOrigin, { origin: landingOrigin, pass: createPass() }));

    expect(response?.status).toBe(303);
    expect(response?.headers.get("location")).toBe("/poc?errore=invito");
    expect(response?.headers.has("set-cookie")).toBe(false);
  });

  it.each([undefined, "https://other.example.test", "null"])("refuses browser origin %s", async (origin) => {
    const response = await handle(requestHandoff(clientOrigin, { origin, pass: signPass(clientOrigin) }));

    expect(response?.status).toBe(403);
    expect(response?.headers.has("set-cookie")).toBe(false);
  });

  it("refuses methods other than POST", async () => {
    const response = await handle(requestHandoff(clientOrigin, { origin: landingOrigin, method: "GET" }));

    expect(response?.status).toBe(405);
    expect(response?.headers.has("set-cookie")).toBe(false);
  });

  it("cannot create a session when normal demo access is disabled", async () => {
    const disabled = createDemoAccess(sessionOptions);
    const response = await disabled.handle(requestHandoff(clientOrigin, {
      origin: landingOrigin,
      pass: signPass(clientOrigin),
    }));

    expect(response?.headers.has("set-cookie") ?? false).toBe(false);
    expect(response?.headers.get("location")).not.toBe("/poc");
  });
});
