// @vitest-environment node
import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createCustomerDocuments } from "./customer-documents";
import { databaseSchemaSql } from "./database-schema/schema";
import { createSandboxAuth, createSandboxBootstrapInvite } from "./sandbox-invites";

const connectionString = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const target = new URL(connectionString);
if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") throw Error("Solo locale");
const schema = "invites_" + randomUUID().replaceAll("-", "");
const pool = new Pool({ connectionString, options: "-c search_path=" + schema });
const admin = "https://admin.sandbox.pizzaos.app";
const client = "https://client.sandbox.pizzaos.app";
const rider = "https://rider.sandbox.pizzaos.app";
const root = { email: "root@example.test", name: "Root" };
const config = { authSecret: randomUUID(), proxySecret: randomUUID(), superadminEmails: [root.email] };
const auth = createSandboxAuth(pool, config);
const app = Fastify();
app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_request, body, done) => done(null, body));
app.route({ method: ["GET", "POST"], url: "/api/pilot/auth/*", async handler(request, reply) {
  const response = await auth.authHandler(request);
  response.headers.forEach((value, key) => reply.header(key, value));
  return reply.code(response.status).send(await response.text());
} });
function call(origin: string, action: string, cookie = "", payload?: object | string, headers = {}) {
  return app.inject({ method: payload ? "POST" : "GET", url: "/api/pilot/auth/" + action, payload,
    headers: { origin, "x-pizzaos-origin": origin, "x-pizzaos-proxy-secret": config.proxySecret, cookie,
      ...(typeof payload === "string" ? { "content-type": "application/x-www-form-urlencoded" } : {}), ...headers } });
}
function token(url: string) { return new URLSearchParams(new URL(url).hash.slice(1)).get("token"); }
const invite = (surface = "admin") => ({ name: "Tester", email: randomUUID() + "@example.test", surface, requestId: randomUUID() });
let adminCookie: string;
beforeAll(async () => {
  await pool.query("CREATE SCHEMA " + schema);
  await pool.query(await databaseSchemaSql());
  const initial = await createSandboxBootstrapInvite(pool, config, root, randomUUID());
  const response = await call(admin, "sandbox-redeem", "", { token: token(initial.url) });
  expect(response.statusCode).toBe(200);
  expect(response.headers["set-cookie"]).toContain("Secure; HttpOnly; SameSite=Lax");
  adminCookie = String(response.headers["set-cookie"]).split(";")[0];
});
afterAll(async () => {
  await app.close();
  try { await pool.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE"); }
  finally { await pool.end(); }
});

it("reserves issuance to authenticated admins and keeps privileged accounts out of ordinary grants", async () => {
  await expect(createSandboxBootstrapInvite(pool, config, invite(), randomUUID())).rejects.toMatchObject({ statusCode: 403 });
  expect((await call(admin, "sandbox-invite", "", invite())).statusCode).toBe(403);
  expect((await call(admin, "sandbox-invite", adminCookie, { ...invite(), email: " ROOT@example.test " })).statusCode).toBe(403);
  expect((await call(admin, "sandbox-invite", adminCookie, invite(), { origin: client })).statusCode).toBe(403);
  expect((await call(admin, "session", adminCookie, undefined, { "x-pizzaos-proxy-secret": "wrong" })).statusCode).toBe(403);
  expect((await call(client, "session", adminCookie)).json()).toBeNull();
  expect((await call(admin, "signin/google", adminCookie, {})).statusCode).toBe(403);
  const grant = (await call(admin, "sandbox-invite", adminCookie, invite())).json();
  const response = await call(admin, "sandbox-redeem", "", { token: token(grant.url) });
  const staff = String(response.headers["set-cookie"]).split(";")[0];
  expect((await call(admin, "session", staff)).json().user.name).toBe("Tester");
  expect((await call(admin, "sandbox-invite", staff, invite())).statusCode).toBe(403);
});

it("serializes retries and redemption, binds the surface and revokes just the signed-out session", async () => {
  const data = invite("rider");
  const [a, b] = await Promise.all([1, 2].map(() => call(admin, "sandbox-invite", adminCookie, data)));
  expect(a.json()).toEqual(b.json());
  expect(a.json().url).toMatch(/^https:\/\/rider\.sandbox\.pizzaos\.app\/invito#token=/);
  expect((await call(admin, "sandbox-invite", adminCookie, { ...data, name: "Cambio" })).statusCode).toBe(409);
  const value = token(a.json().url)!;
  const changed = (value.startsWith("A") ? "B" : "A") + value.slice(1);
  expect((await call(rider, "sandbox-redeem", "", { token: changed })).statusCode).toBe(403);
  const forged = value.slice(0, 44) + (value[44] === "A" ? "B" : "A") + value.slice(45);
  expect((await call(rider, "sandbox-redeem", "", { token: forged })).statusCode).toBe(403);
  expect((await call(client, "sandbox-redeem", "", { token: value, adult: true })).statusCode).toBe(403);
  const results = await Promise.all([1, 2].map(() => call(rider, "sandbox-redeem", "", { token: value })));
  expect(results.map(r => r.statusCode).sort()).toEqual([200, 403]);
  expect((await call(admin, "sandbox-invite", adminCookie, data)).statusCode).toBe(409);
  const session = String(results.find(r => r.statusCode === 200)!.headers["set-cookie"]).split(";")[0];
  expect((await call(rider, "session", session)).json().user.email).toBe(data.email);
  expect((await call(rider, "signout", session, "csrfToken=falso")).statusCode).toBe(403);
  const { csrfToken } = (await call(rider, "csrf", session)).json();
  expect((await call(rider, "signout", session, "csrfToken=" + csrfToken)).statusCode).toBe(303);
  expect((await call(rider, "session", session)).json()).toBeNull();
  expect((await call(admin, "session", adminCookie)).json().user.email).toBe(root.email);
});

it("preserves the invite after a session write failure and requires actual customer declarations", async () => {
  const data = invite("client");
  const grant = (await call(admin, "sandbox-invite", adminCookie, data)).json();
  const value = token(grant.url);
  expect((await call(client, "sandbox-redeem", "", { token: value })).statusCode).toBe(403);
  await pool.query("ALTER TABLE sessions ADD CONSTRAINT force_failure CHECK(false) NOT VALID");
  try { expect((await call(client, "sandbox-redeem", "", { token: value, adult: true })).statusCode).toBe(500); }
  finally { await pool.query("ALTER TABLE sessions DROP CONSTRAINT force_failure"); }
  expect((await pool.query("SELECT FROM users WHERE email=$1", [data.email])).rowCount).toBe(0);
  const result = await call(client, "sandbox-redeem", "", { token: value, adult: true });
  const session = String(result.headers["set-cookie"]).split(";")[0];
  const { user } = (await call(client, "session", session)).json();
  expect(await createCustomerDocuments(pool).read(user.id)).toMatchObject({ registration: true, termsAccepted: false, privacyRead: false });
  expect((await pool.query("SELECT verification_status FROM customer_ordering_contacts WHERE customer_id=$1", [user.id])).rows)
    .toEqual([{ verification_status: "verified" }]);
});

it("rejects expired links and rechecks privilege changes before redemption", async () => {
  const data = invite();
  const grant = (await call(admin, "sandbox-invite", adminCookie, data)).json();
  config.superadminEmails.push(data.email);
  try { expect((await call(admin, "sandbox-redeem", "", { token: token(grant.url) })).statusCode).toBe(403); }
  finally { config.superadminEmails.pop(); }
  await pool.query("UPDATE verification_token SET expires=now()-interval '1 second'");
  await pool.query("INSERT INTO verification_token VALUES ('outside@example.test',now()-interval '1 second','unrelated')");
  const key = "sandbox:" + token(grant.url)!.split(".")[0];
  expect((await pool.query("SELECT token FROM verification_token WHERE identifier=$1", [key])).rows[0].token).toContain(data.email);
  expect((await call(admin, "sandbox-redeem", "", { token: token(grant.url) })).statusCode).toBe(403);
  expect((await pool.query("SELECT token FROM verification_token WHERE identifier=$1", [key])).rows).toEqual([{ token: "" }]);
  expect((await pool.query("SELECT FROM verification_token WHERE token='unrelated'")).rowCount).toBe(1);
  expect((await call(admin, "sandbox-redeem", "", { token: token(grant.url) })).statusCode).toBe(403);
  expect((await call(admin, "sandbox-invite", adminCookie, data)).statusCode).toBe(409);
});
