// @vitest-environment node
import { createHmac, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { sandboxDemoOrigins as origins } from "@pizzaos/domain";
import { buildSandbox, sandboxConfiguration } from "./sandbox-api";
import { migrateDatabase } from "./database-schema";

const host = "ep-delicate-hill-bge3gait.c-9.eu-central-1.aws.neon.tech";
const env = {
  PIZZAOS_ENVIRONMENT: "test", PIZZAOS_RELEASE_TARGET: "sandbox", VERCEL_ENV: "production",
  PIZZAOS_EXPECTED_DATABASE_HOST: host, PIZZAOS_EXPECTED_DATABASE_NAME: "pizzaos_sandbox",
  PIZZAOS_EXPECTED_ENVIRONMENT: "test", PIZZAOS_SANDBOX_MODE: "demo",
  DATABASE_URL: "postgresql://pizzaos_sandbox_app:test@" + host + "/pizzaos_sandbox?sslmode=require",
  AUTH_SECRET: "a".repeat(45), PIZZAOS_PROXY_SECRET: "p".repeat(45),
  PIZZAOS_DEMO_HANDOFF_SECRET: "h".repeat(45), PIZZAOS_SITE_PROXY_SECRET: "s".repeat(45)
};
const config = sandboxConfiguration(env);
const api = new URL(origins.api).host;
const headers = (origin: string, key = config.proxy) =>
  ({ host: api, "x-pizzaos-origin": origin, "x-pizzaos-proxy-secret": key });
const lead = "/v1/site/leads";
const auth = "/api/pilot/auth/";
const input = { kind: "demo", name: "Test", requestId: randomUUID(), contact: "demo@example.invalid",
  store: "Test", message: "Consenso Privacy Policy e Cookie Policy accettato." };

it("rifiuta profili incompleti, ambigui e database non isolati", () => {
  for (const field of Object.keys(env)) expect(() => sandboxConfiguration({ ...env, [field]: "" })).toThrow();
  for (const patch of [{ PIZZAOS_RELEASE_TARGET: "pilot" }, { PIZZAOS_ENVIRONMENT: "production" },
    { VERCEL_PROJECT_ID: "pilot" }, { AUTH_SECRET: config.handoff }, { PIZZAOS_SITE_PROXY_SECRET: config.proxy },
    ...["&host=other", "&options=host", "&sslmode=disable"].map(extra => ({ DATABASE_URL: env.DATABASE_URL + extra })),
    ...[host, "pizzaos_sandbox_app", "/pizzaos_sandbox?"].map(part => ({ DATABASE_URL: env.DATABASE_URL.replace(part, "wrong") }))]) {
    expect(() => sandboxConfiguration({ ...env, ...patch })).toThrow();
  }
});

describe("superficie HTTP delle sole demo simulate", () => {
  const pool = new Pool({ host: "127.0.0.1", port: 1 });
  const app = buildSandbox(config, pool);
  afterAll(async () => { await app.close(); await pool.end(); });
  it("limita anche i tentativi respinti prima di accedere ai contatti", async () => {
    const attempt = () => app.inject({ method: "POST", url: lead,
      headers: { host: api, "x-vercel-forwarded-for": "192.0.2.1" } });
    for (let i = 0; i < 60; i++) expect((await attempt()).statusCode).toBe(403);
    const denied = await attempt();
    expect(denied.statusCode).toBe(429);
    expect(Number(denied.headers["retry-after"])).toBeGreaterThan(0);
  });
  it("nega invii, dati, CMS, workflow, accessi diretti e scritture senza conferma", async () => {
    for (const url of ["/v1/site", "/v1/site/events", "/v1/pilot/orders", "/v1/stripe/webhook",
      "/internal/restaurant-proposals", "/v1/pilot/restaurant-onboarding", auth + "demo", auth + "signin/google"]) {
      expect((await app.inject({ method: "POST", url, headers: headers(origins.admin) })).statusCode).toBe(403);
    }
    for (const h of [headers(origins.client, config.site), headers(origins.admin),
      { ...headers(origins.admin, config.site), cookie: "session=private" }]) {
      expect((await app.inject({ method: "POST", url: lead, headers: h, payload: input })).statusCode).toBe(403);
    }
    const send = (payload: object) => app.inject({ method: "POST", url: lead, headers: headers(origins.admin, config.site), payload });
    for (const patch of [{ kind: "contact" }, { message: "" }, { store: null }, { attribution: {} }])
      expect((await send({ ...input, ...patch })).statusCode).toBe(400);
    expect((await send(input)).statusCode).toBe(503);
    expect((await app.inject({ url: "/health", headers: { host: "api.pizzaos.app" } })).statusCode).toBe(404);
  });
  it.each([origins.admin, origins.client])("limita pass, sessione e uscita a %s", async origin => {
    const other = origin === origins.admin ? origins.client : origins.admin;
    const claim = Buffer.from(JSON.stringify({ origin, purpose: "landing-demo", expires: Date.now() + 30000 })).toString("base64url");
    const pass = claim + "." + createHmac("sha256", config.handoff).update(claim).digest("base64url");
    const post = (target: string, source: string) => app.inject({ method: "POST", url: auth + "demo/handoff",
      headers: { ...headers(target), origin: source, "content-type": "application/x-www-form-urlencoded" }, payload: "pass=" + pass });
    expect((await post(origin, "https://pilot.pizzaos.app")).statusCode).toBe(403);
    expect((await post(other, origins.landing)).cookies).toHaveLength(0);
    const start = await post(origin, origins.landing);
    expect(start.headers.location).toBe("/poc");
    expect(start.cookies[0]).toMatchObject({ httpOnly: true, secure: true });
    expect(start.cookies[0].domain).toBeUndefined();
    const cookie = start.cookies[0].name + "=" + start.cookies[0].value;
    for (const surface of [origin, other]) {
      const mode = await app.inject({ url: auth + "mode", headers: { ...headers(surface), cookie } });
      expect(mode.json().mode).toBe(surface === origin ? "demo" : "live");
    }
    const csrf = await app.inject({ url: auth + "demo", headers: { ...headers(origin), cookie } });
    const signout = await app.inject({ method: "POST", url: auth + "demo/signout", headers: {
      ...headers(origin), origin, "content-type": "application/x-www-form-urlencoded",
      cookie: cookie + "; " + csrf.cookies[0].name + "=" + csrf.cookies[0].value
    }, payload: "csrfToken=" + csrf.json().csrfToken });
    expect(signout.headers.location).toBe("/");
    expect(signout.cookies[0].value).toBe("");
  });
});

const connectionString = process.env.PIZZAOS_TEST_DATABASE_URL;
describe.skipIf(!connectionString)("acquisizione isolata su PostgreSQL", () => {
  const schema = "demo_" + randomUUID().replaceAll("-", "");
  const owner = new Pool({ connectionString });
  const db = new Pool({ connectionString, options: "-c search_path=" + schema });
  const app = buildSandbox(config, db);
  let created = false;
  beforeAll(async () => {
    const target = new URL(connectionString ?? "");
    if (!["127.0.0.1", "localhost"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") throw Error();
    await owner.query("CREATE SCHEMA " + schema);
    created = true;
    await migrateDatabase(db);
  });
  afterAll(async () => {
    await app.close();
    await db.end();
    if (created) await owner.query("DROP SCHEMA " + schema + " CASCADE");
    await owner.end();
  });
  it("conferma un solo contatto anche con commit incerto, collisioni e richieste parallele", async () => {
    const post = (payload: typeof input) => app.inject({ method: "POST", url: lead, headers: headers(origins.admin, config.site), payload });
    const pair = await Promise.all([post(input), post(input)]);
    expect(pair.map(r => r.statusCode)).toEqual([200,200]);
    await db.query("UPDATE pizzaos_site_leads SET notes='conserva'");
    expect((await post({ ...input })).json()).toEqual({ ok: true });
    expect((await post({ ...input, name: "diverso" })).statusCode).toBe(409);
    expect((await db.query("SELECT payload,notes FROM pizzaos_site_leads")).rows).toEqual([{ payload: input, notes: "conserva" }]);
    expect((await db.query("SELECT * FROM pizzaos_site_events")).rowCount).toBe(0);
  });
});
