// @vitest-environment node
// Real Auth.js + PostgreSQL; only SMTP is a local in-process protocol fixture.
import { randomUUID } from "node:crypto";
import { createServer, type Server, type Socket } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Pool } from "pg";
import Fastify, { type FastifyInstance } from "fastify";
import type { OrderingService } from "./ordering-contract";
import { createCustomerDocuments } from "./customer-documents";
import { createOrderingAuth } from "./auth-runtime";
import { buildOrderingApp } from "./http-app";
import { createDiagnostics, type DiagnosticEvent } from "./diagnostics";

const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL;
if (databaseUrl && new URL(databaseUrl).pathname !== "/pizzaos_individual_test") throw new Error("Auth tests require the dedicated pizzaos_individual_test database.");
const origin = "https://app.example.it";
const staffOrigins = ["https://admin.example.it", "https://rider.example.it",
  "https://admin.pizzaos.app", "https://admin.pilot.pizzaos.app",
  "https://rider.pizzaos.app", "https://rider.pilot.pizzaos.app"];
const proxySecret = "only-a-local-test-proxy-secret";
const proxyHeaders = (host: string) => ({ "x-pizzaos-origin": host, "x-pizzaos-proxy-secret": proxySecret, origin: host });
const trusted = proxyHeaders(origin);
const unexpected = async (): Promise<never> => { throw new Error("Unexpected ordering operation during auth acceptance test"); };
function orderingPort(): OrderingService {
  return { session: async (actor) => ({ actor, superadmin: false, storeIds: [] }), stores: unexpected, catalog: unexpected, quote: unexpected, checkout: unexpected, operatorQuote: unexpected, operatorOrder: unexpected, operatorContact: unexpected, recoverOperatorOrder: unexpected, additionQuote: unexpected, additions: unexpected, orders: unexpected, reconcile: unexpected, action: unexpected, notes: unexpected, searchStoreAddresses: unexpected, duplicateStore: unexpected, saveStore: unexpected, invite: unexpected, tick: unexpected, reconcileJob: unexpected };
}

class CookieJar {
  private values = new Map<string, string>();
  absorb(value: string | string[] | number | undefined): void {
    const cookies = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
    for (const cookie of cookies) {
      const pair = cookie.split(";", 1)[0]!;
      const equals = pair.indexOf("=");
      if (equals >= 0) this.values.set(pair.slice(0, equals), pair.slice(equals + 1));
    }
  }
  get header(): string { return [...this.values].map(([name, value]) => `${name}=${value}`).join("; "); }
}

describe("Pilot permanente", () => {
  const pool = new Pool({ connectionString: databaseUrl });
  const roles = ["client", "admin", "rider"];
  const client = "https://client.pizzaos.app";
  const origins = roles.flatMap(role => [`https://${role}.pizzaos.app`, `https://${role}.pilot.pizzaos.app`]);
  const auth = createOrderingAuth({ pool, proxySecret, origins, orderingAuthOrigin: client, orderingDomain: "pizzaos.app",
    secret: "local-test-auth-secret-at-least-thirty-two-characters",
    googleClientId: "local-test-google-client", googleClientSecret: "local-test-google-secret",
    smtpUrl: "smtp://localhost", emailFrom: "test@example.invalid" });
  const app = buildOrderingApp({ service: orderingPort(), customerOrigin: client, ...auth });
  afterAll(async () => { await app.close(); await pool.end(); });

  it.each(roles)("Google ritorna alla superficie %s originale e al nuovo host tramite stato Auth.js", async role => {
    const host = `https://${role}.pilot.pizzaos.app`;
    const canonical = `https://${role}.pizzaos.app`;
    const headers = proxyHeaders(host);
    const csrf = await app.inject({ method: "GET", url: "/api/pilot/auth/csrf", headers });
    expect(csrf.statusCode).toBe(200);
    const cookies = new CookieJar();
    cookies.absorb(csrf.headers["set-cookie"]);
    const signIn = (adult: boolean) => app.inject({ method: "POST", url: "/api/pilot/auth/signin/google",
      headers: { ...headers, cookie: cookies.header, "content-type": "application/x-www-form-urlencoded" },
      payload: new URLSearchParams({ csrfToken: csrf.json().csrfToken, callbackUrl: host + "/", ...(adult ? { adult: "1" } : {}) }).toString() });
    if (role === "client") expect((await signIn(false)).statusCode).toBe(403);
    const start = await signIn(role === "client");
    const google = new URL(String(start.headers.location));
    const callback = "/api/pilot/auth/callback/google";
    expect(google.searchParams.get("redirect_uri")).toBe(canonical + callback);
    expect(google.searchParams.get("state")).toBeTruthy();
    expect(String(start.headers["set-cookie"])).not.toMatch(/;\s*Domain=/i);
    const query = new URLSearchParams({ state: String(google.searchParams.get("state")), error: "access_denied" });
    const back = await app.inject({ method: "GET", url: callback + "?" + query, headers: proxyHeaders(canonical) });
    expect(new URL(String(back.headers.location)).origin).toBe(host);
    expect(new URL(String(back.headers.location)).pathname).toBe(callback);
  });
});

describe("Auth.js diagnostics without external providers", () => {
  it("captures malformed actions and two distinct session failures through the normal runtime", async () => {
    const events: DiagnosticEvent[] = [];
    const lines: string[] = [];
    const diagnostics = createDiagnostics({ stream: { write(line) { lines.push(line); } }, reporter: { capture(event) { events.push(event); }, async flush() {} } });
    const pool = new Pool();
    vi.spyOn(pool, "query").mockRejectedValue(Object.assign(new Error("private-db-detail"), { code: "42P01" }));
    const auth = createOrderingAuth({ pool, diagnostics, secret: "local-test-auth-secret-at-least-thirty-two-characters", proxySecret,
      origins: [origin, ...staffOrigins], googleClientId: "local-test-google-client", googleClientSecret: "local-test-google-secret", smtpUrl: "smtp://localhost", emailFrom: "test@example.invalid" });
    const app = Fastify();
    app.get("/api/pilot/auth/*", async request => diagnostics.run({ operation: "http", requestId: request.id }, async () => {
      const response = await auth.authHandler(request); return { status: response.status };
    }));
    try {
      for (const provider of ["google", "nodemailer"]) {
        const result = await app.inject({ method: "GET", url: `/api/pilot/auth/signin/${provider}`, headers: proxyHeaders(staffOrigins[0]!) });
        expect(result.json()).toEqual({ status: 302 });
      }
      expect(events).toHaveLength(0);
      expect(lines.filter(line => line.includes('"code":"auth_signin_method_not_allowed"'))).toHaveLength(2);
      await app.inject({ method: "GET", url: "/api/pilot/auth/session/private-segment", headers: proxyHeaders(staffOrigins[0]!) });
      await app.inject({ method: "GET", url: "/api/pilot/auth/session", headers: { ...proxyHeaders(staffOrigins[0]!), cookie: "__Secure-authjs.session-token=private-cookie" } });
      expect(events).toEqual(expect.arrayContaining([
        expect.objectContaining({ authPhase: "unknown", error: expect.objectContaining({ type: "UnknownAction" }) }),
        expect.objectContaining({ authPhase: "session", error: expect.objectContaining({ type: "AdapterError", cause: expect.objectContaining({ code: "42P01" }) }) }),
        expect.objectContaining({ authPhase: "session", error: expect.objectContaining({ type: "SessionTokenError" }) }),
      ]));
      expect(JSON.stringify(events)).not.toContain("private-");
    } finally { await app.close(); await pool.end(); }
  });
});

describe.skipIf(!databaseUrl)("real magic-link identity runtime", () => {
  let pool: Pool;
  let smtp: Server;
  let app: FastifyInstance;
  let auth: ReturnType<typeof createOrderingAuth>;
  const sockets = new Set<Socket>();
  const delivered: string[] = [];

  beforeAll(async () => {
    pool = new Pool({ connectionString: databaseUrl, max: 3 });
    smtp = createServer((socket) => {
      sockets.add(socket); socket.on("close", () => sockets.delete(socket));
      socket.setEncoding("utf8"); socket.write("220 localhost ESMTP test fixture\r\n");
      let buffer = "";
      let message: string[] | null = null;
      socket.on("data", (chunk: string) => {
        buffer += chunk;
        while (buffer.includes("\r\n")) {
          const boundary = buffer.indexOf("\r\n");
          const line = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2);
          if (message !== null) {
            if (line === ".") { delivered.push(message.join("\r\n")); message = null; socket.write("250 Message accepted\r\n"); }
            else message.push(line.startsWith("..") ? line.slice(1) : line);
          } else if (/^EHLO|^HELO/i.test(line)) socket.write("250-localhost\r\n250 8BITMIME\r\n");
          else if (/^DATA$/i.test(line)) { message = []; socket.write("354 End with a dot\r\n"); }
          else if (/^QUIT$/i.test(line)) socket.end("221 Bye\r\n");
          else socket.write("250 OK\r\n");
        }
      });
    });
    await new Promise<void>((resolve) => smtp.listen(0, "127.0.0.1", resolve));
    const address = smtp.address();
    if (!address || typeof address === "string") throw new Error("Missing local SMTP address");
    auth = createOrderingAuth({ pool, secret: "local-test-auth-secret-at-least-thirty-two-characters", proxySecret, origins: [origin, ...staffOrigins], googleClientId: "local-test-google-client", googleClientSecret: "local-test-google-secret", smtpUrl: `smtp://127.0.0.1:${address.port}`, emailFrom: "PizzaOS <ordini@example.it>" });
    app = buildOrderingApp({ service: orderingPort(), customerDocuments: createCustomerDocuments(pool), ...auth });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  afterAll(async () => {
    await app?.close();
    for (const socket of sockets) socket.destroy();
    if (smtp) await new Promise<void>((resolve, reject) => smtp.close((error) => error ? reject(error) : resolve()));
    await pool?.end();
  });

  async function startSignIn(provider: string, email: string, host: string, adult?: string) {
    const headers = proxyHeaders(host);
    const cookies = new CookieJar();
    const csrf = await app.inject({ method: "GET", url: "/api/pilot/auth/csrf", headers });
    expect(csrf.statusCode).toBe(200); cookies.absorb(csrf.headers["set-cookie"]);
    const csrfBody: { csrfToken: string } = csrf.json();
    const payload = new URLSearchParams({ csrfToken: csrfBody.csrfToken, callbackUrl: `${host}/ordina` });
    if (provider === "nodemailer") payload.set("email", email);
    if (adult !== undefined) payload.set("adult", adult);
    return app.inject({ method: "POST", url: `/api/pilot/auth/signin/${provider}`, headers: { ...headers, cookie: cookies.header, "content-type": "application/x-www-form-urlencoded" }, payload: payload.toString() });
  }
  async function magicLink(email: string, host = origin): Promise<string> {
    const before = delivered.length;
    const signin = await startSignIn("nodemailer", email, host, host === origin ? "1" : undefined);
    expect(signin.statusCode).toBeGreaterThanOrEqual(200); expect(signin.statusCode).toBeLessThan(400);
    expect(delivered.length).toBe(before + 1);
    const decoded = delivered.at(-1)!.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
    const link = decoded.match(/https?:\/\/[^\s<>"']+\/api\/pilot\/auth\/callback\/nodemailer\?[^\s<>"']+/)?.[0];
    expect(link, "SMTP email should contain an actual Auth.js magic callback URL").toBeTruthy();
    return link!.replace(/&amp;/g, "&");
  }
  const callbackPath = (link: string) => { const parsed = new URL(link); return `${parsed.pathname}${parsed.search}`; };

  it("trusts only the configured proxy secret and canonical app origin", () => {
    const request = (headers: Record<string, string>) => ({ headers }) as Parameters<typeof auth.authorizeProxy>[0];
    expect(auth.authorizeProxy(request(trusted))).toBe(true);
    expect(auth.authorizeProxy(request({ ...trusted, "x-pizzaos-proxy-secret": "forged" }))).toBe(false);
    expect(auth.authorizeProxy(request({ ...trusted, "x-pizzaos-origin": "https://foreign.example" }))).toBe(false);
    expect(auth.authorizeProxy(request({}))).toBe(false);
  });

  it("rejects noncanonical sign-in paths before creating provider state", async () => {
    const response = await app.inject({ method: "POST", url: "/api/pilot/auth//signin/google", headers: trusted });
    expect(response.statusCode).toBe(403);
  });

  for (const provider of ["google", "nodemailer"]) {
    it.each([undefined, "0", "false"])(`rejects ${provider} before contacting the provider with adult=%s`, async adult => {
      const before = delivered.length;
      const providerRequest = vi.fn(unexpected);
      vi.stubGlobal("fetch", providerRequest);
      const response = await startSignIn(provider, `missing-${randomUUID()}@example.it`, origin, adult);
      expect(response.statusCode).toBe(403);
      expect(response.headers.location).toBeUndefined();
      expect(providerRequest).not.toHaveBeenCalled();
      expect(delivered).toHaveLength(before);
    });
  }

  it.each(staffOrigins)("keeps %s login independent from customer declarations", async host => {
    const email = `staff-${randomUUID()}@example.it`;
    const link = await magicLink(email, host);
    expect(new URL(link).origin).toBe(host);
    const headers = proxyHeaders(host);
    const callback = await app.inject({ method: "GET", url: callbackPath(link), headers });
    const cookies = new CookieJar(); cookies.absorb(callback.headers["set-cookie"]);
    const session = await app.inject({ method: "GET", url: "/v1/pilot/session", headers: { ...headers, cookie: cookies.header } });
    expect(session.json()).toMatchObject({ actor: { email } });
    const customer = await app.inject({ method: "GET", url: "/v1/pilot/session", headers: { ...trusted, cookie: `${cookies.header}; adult=1` } });
    expect(customer.json()).toMatchObject({ actor: null });
    expect((await pool.query("SELECT adult_declared_at FROM users WHERE email=$1", [email])).rows).toEqual([{ adult_declared_at: null }]);
  });

  it("does not register a customer from a valid staff link with a self-asserted flag", async () => {
    const email = `unapproved-${randomUUID()}@example.it`;
    const link = await magicLink(email, staffOrigins[0]);
    const callback = await app.inject({ method: "GET", url: `${callbackPath(link)}&adult=1`, headers: { ...trusted, cookie: "adult=1" } });
    expect(String(callback.headers["set-cookie"])).not.toMatch(/session-token=[^;]/i);
    expect((await pool.query("SELECT id FROM users WHERE email=$1", [email])).rows).toEqual([]);
  });

  it("delivers a real one-time magic link, creates HttpOnly session and resolves authenticated identity", async () => {
    const email = `magic-${randomUUID()}@example.it`;
    const link = await magicLink(email);
    expect((await pool.query("SELECT id FROM users WHERE email=$1", [email])).rows).toEqual([]);
    const callback = await app.inject({ method: "GET", url: callbackPath(link), headers: trusted });
    expect(callback.statusCode).toBeGreaterThanOrEqual(300); expect(callback.statusCode).toBeLessThan(400);
    const setCookies = callback.headers["set-cookie"];
    expect(JSON.stringify(setCookies)).toMatch(/session-token=.*HttpOnly/i);
    const cookies = new CookieJar(); cookies.absorb(setCookies);
    const session = await app.inject({ method: "GET", url: "/v1/pilot/session", headers: { ...trusted, cookie: cookies.header } });
    expect(session.statusCode).toBe(200);
    expect(session.json()).toMatchObject({ actor: { id: expect.any(String), email }, superadmin: false });
    expect((await pool.query("SELECT adult_declared_at FROM users WHERE email=$1", [email])).rows).toEqual([{ adult_declared_at: expect.any(Date) }]);
    const replay = await app.inject({ method: "GET", url: callbackPath(link), headers: trusted });
    const replayCookies = new CookieJar(); replayCookies.absorb(replay.headers["set-cookie"]);
    const replaySession = await app.inject({ method: "GET", url: "/v1/pilot/session", headers: { ...trusted, cookie: replayCookies.header } });
    expect(replaySession.json()).toMatchObject({ actor: null });
  });

  it("records only explicit customer declarations, once per revision even after a concurrent retry", async () => {
    const link = await magicLink(`documents-${randomUUID()}@example.it`);
    const callback = await app.inject({ method: "GET", url: callbackPath(link), headers: trusted });
    const cookies = new CookieJar(); cookies.absorb(callback.headers["set-cookie"]);
    const headers = { ...trusted, cookie: cookies.header };
    const session = async () => (await app.inject({ method: "GET", url: "/v1/pilot/session", headers })).json();
    const { actor, documents } = await session();
    expect(documents).toMatchObject({ registration: true, termsAccepted: false, privacyRead: false });
    const expected = { expectedCustomerId: actor.id, termsVersion: documents.termsVersion, privacyVersion: documents.privacyVersion };
    const both = { ...expected, termsAccepted: true, privacyRead: true };
    const confirm = (payload: object, from: Record<string, string> = headers) =>
      app.inject({ method: "PUT", url: "/v1/pilot/customer-documents", headers: from, payload });
    const evidence = async () => (await pool.query(
      "SELECT action, version, recorded_at FROM customer_document_evidence WHERE user_id=$1 ORDER BY action,version", [actor.id])).rows;
    expect((await confirm(both, trusted)).statusCode).toBe(401);
    expect((await confirm(both, { ...headers, origin: staffOrigins[0]! })).statusCode).toBe(403);
    expect((await confirm(both, { ...headers, ...proxyHeaders(staffOrigins[0]!) })).statusCode).toBe(403);
    for (const payload of [expected, { ...expected, termsAccepted: true }, { ...expected, privacyRead: true },
      { ...both, marketing: true }, { ...both, privacyRead: "true" }, { ...both, termsAccepted: null }, { ...both, termsAccepted: false }]) {
      expect((await confirm(payload)).statusCode).toBe(400);
    }
    for (const stale of [{ expectedCustomerId: "other" }, { termsVersion: "obsolete" }, { privacyVersion: "obsolete" }]) {
      expect((await confirm({ ...both, ...stale })).statusCode).toBe(409);
    }
    expect(await evidence()).toEqual([]);
    const replies = await Promise.all([confirm(both), confirm(both)]);
    for (const result of replies) {
      expect(result.statusCode).toBe(200);
      expect(result.json()).toMatchObject({ registration: false, termsAccepted: true, privacyRead: true });
    }
    const original = await evidence();
    expect(original).toEqual([
      { action: "privacy_read", version: expected.privacyVersion, recorded_at: expect.any(Date) },
      { action: "terms_accepted", version: expected.termsVersion, recorded_at: expect.any(Date) }
    ]);
    await confirm(both);
    expect(await evidence()).toEqual(original);
    // Stand in for a previous deployment, without changing today's server versions.
    await pool.query("UPDATE customer_document_evidence SET version='previous' WHERE user_id=$1 AND action='terms_accepted'", [actor.id]);
    expect((await session()).documents).toMatchObject({ registration: false, termsAccepted: false, privacyRead: true });
    expect((await confirm({ ...expected, termsAccepted: true })).statusCode).toBe(200);
    expect(await evidence()).toHaveLength(3);
    expect((await evidence())[0]).toEqual(original[0]);
  });

  it("does not turn an expired verification link into an authenticated session", async () => {
    const link = await magicLink(`expired-${randomUUID()}@example.it`);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 366 * 24 * 60 * 60 * 1000);
    const callback = await app.inject({ method: "GET", url: callbackPath(link), headers: trusted });
    const cookies = new CookieJar(); cookies.absorb(callback.headers["set-cookie"]);
    const session = await app.inject({ method: "GET", url: "/v1/pilot/session", headers: { ...trusted, cookie: cookies.header } });
    expect(session.json()).toMatchObject({ actor: null });
  });

  it("rejects forged session cookies and identity headers", async () => {
    const session = await app.inject({ method: "GET", url: "/v1/pilot/session", headers: { ...trusted, cookie: "authjs.session-token=forged; __Secure-authjs.session-token=forged", "x-user-id": "owner", "x-superadmin": "true" } });
    expect(session.statusCode).toBe(200);
    expect(session.json()).toMatchObject({ actor: null, superadmin: false });
  });
});
