// @vitest-environment node
import { createHash } from "node:crypto";
import rateLimit from "@fastify/rate-limit";
import Fastify from "fastify";
import { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createOrderingAuth } from "./auth-runtime";

const stub = vi.hoisted(() => ({ query: vi.fn(), response: undefined as Response | undefined }));
vi.mock("pg", () => ({ Pool: class { query = stub.query; } }));
vi.mock("@auth/core", () => ({ Auth: async () => stub.response ?? Response.json(null) }));
const secure = "https://client.pizzaos.test";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
function fixture(onSessionEnded = vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined)) {
  return { onSessionEnded, auth: createOrderingAuth({ pool: new Pool(), secret: "auth-secret-for-tests-at-least-32-chars", proxySecret: "proxy-test",
    origins: [secure, "http://localhost:3000"], googleClientId: "test-id", googleClientSecret: "test-secret", smtpUrl: "smtp://localhost", emailFrom: "test@pizzaos.test", onSessionEnded }) };
}
afterEach(() => { stub.response = undefined; stub.query.mockReset(); });
describe("push Auth.js session binding", () => {
  it("hashes only the correct HttpOnly cookie and reconstructs ordered chunks", () => {
    const { auth } = fixture();
    expect(auth.sessionId({ headers: { "x-pizzaos-origin": secure, cookie: "__Secure-authjs.session-token=secret-session" } })).toBe(hash("secret-session"));
    expect(auth.sessionId({ headers: { "x-pizzaos-origin": secure, cookie: "__Secure-authjs.session-token.1=session; __Secure-authjs.session-token.0=secret-" } })).toBe(hash("secret-session"));
    expect(auth.sessionId({ headers: { "x-pizzaos-origin": secure, cookie: "authjs.session-token=wrong-insecure" } })).toBe("");
    expect(auth.sessionId({ headers: { "x-pizzaos-origin": "http://localhost:3000", cookie: "authjs.session-token=local-session" } })).toBe(hash("local-session"));
    expect(auth.sessionId({ headers: { "x-pizzaos-origin": secure } })).toBe("");
  });
  it("checks live database sessions for the exact account without persisting their tokens", async () => {
    const { auth } = fixture();
    stub.query.mockResolvedValue({ rows: [{ sessionToken: "secret-session" }] });
    expect(await auth.isSessionActive(hash("secret-session"), "42")).toBe(true);
    expect(stub.query).toHaveBeenCalledWith('SELECT "sessionToken" FROM sessions WHERE "userId"=$1 AND expires > now()', ["42"]);
    expect(await auth.isSessionActive(hash("other-session"), "42")).toBe(false);
    stub.query.mockResolvedValue({ rows: [] });
    expect(await auth.isSessionActive(hash("secret-session"), "42")).toBe(false);
    expect(await auth.isSessionActive("", "42")).toBe(false);
    expect(await auth.isSessionActive(hash("secret-session"), "42; DROP TABLE sessions")).toBe(false);
  });
  it.each(["__Secure-authjs.session-token=; Path=/; Max-Age=0; Secure; HttpOnly", "__Secure-authjs.session-token.0=; Path=/; Max-Age=0; Secure; HttpOnly"])("invalidates push session when Auth.js clears its cookie: %s", async clearCookie => {
    const { auth, onSessionEnded } = fixture();
    stub.response = new Response(null, { status: 302, headers: { location: secure, "set-cookie": clearCookie } });
    const app = Fastify();
    await app.register(rateLimit, { max: 1 });
    app.post("/api/pilot/auth/signout", async request => { await auth.authHandler(request); return { ok: true }; });
    try {
      const result = await app.inject({ method: "POST", url: "/api/pilot/auth/signout", headers: { "x-pizzaos-origin": secure, origin: secure, cookie: "__Secure-authjs.session-token=secret-session" }, payload: { csrfToken: "csrf-test" } });
      expect((await app.inject({ method: "POST", url: "/api/pilot/auth/signout" })).statusCode).toBe(429);
      expect(result.statusCode).toBe(200); expect(onSessionEnded).toHaveBeenCalledTimes(1); expect(onSessionEnded).toHaveBeenCalledWith(hash("secret-session"));
    } finally { await app.close(); }
  });
  it("does not invalidate push binding for rejected signout or an unrelated authentication response", async () => {
    const { auth, onSessionEnded } = fixture();
    const app = Fastify();
    await app.register(rateLimit, { max: 2 });
    app.post("/api/pilot/auth/*", async request => { await auth.authHandler(request); return { ok: true }; });
    try {
      stub.response = new Response(null, { status: 403 });
      const headers = { "x-pizzaos-origin": secure, origin: secure, cookie: "__Secure-authjs.session-token=secret-session" };
      expect((await app.inject({ method: "POST", url: "/api/pilot/auth/signout", headers, payload: {} })).statusCode).toBe(200);
      stub.response = new Response(null, { status: 200, headers: { "set-cookie": "__Secure-authjs.session-token=; Path=/; Max-Age=0" } });
      expect((await app.inject({ method: "POST", url: "/api/pilot/auth/callback/google", headers, payload: {} })).statusCode).toBe(200);
      expect((await app.inject({ method: "POST", url: "/api/pilot/auth/signout", headers, payload: {} })).statusCode).toBe(429);
      expect(onSessionEnded).not.toHaveBeenCalled();
    } finally { await app.close(); }
  });
});
