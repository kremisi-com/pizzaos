import type { IncomingMessage, ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import Fastify, { type FastifyRequest } from "fastify";
import { Pool } from "pg";
import { sandboxDemoAuthAllowed, sandboxDemoOrigins } from "@pizzaos/domain";
import { createDemoAccess } from "./demo-access";
import { OrderingError } from "./ordering-error";
import { registerRequestLimits, requestLimits } from "./request-limits";
import { saveSandboxLead } from "./site-cms";

const databaseHost = "ep-delicate-hill-bge3gait.c-9.eu-central-1.aws.neon.tech";
const apiHost = new URL(sandboxDemoOrigins.api).host;
const invalid = () => new Error("Configurazione Sandbox non valida.");

export function sandboxConfiguration(env: NodeJS.ProcessEnv) {
  if (env.PIZZAOS_RELEASE_TARGET !== "sandbox" || env.PIZZAOS_ENVIRONMENT !== "test" ||
      env.PIZZAOS_SANDBOX_MODE !== "demo" || env.PIZZAOS_EXPECTED_ENVIRONMENT !== "test" ||
      env.PIZZAOS_EXPECTED_DATABASE_HOST !== databaseHost || env.PIZZAOS_EXPECTED_DATABASE_NAME !== "pizzaos_sandbox" ||
      env.VERCEL_ENV !== "production" || env.VERCEL_PROJECT_ID && env.VERCEL_PROJECT_ID !== "prj_eErlRhbnbvgJb0ruR9gQa2piJ9dU") throw invalid();
  const database = env.DATABASE_URL;
  if (!database) throw invalid();
  const db = URL.parse(database);
  if (!db || !["postgresql:", "postgres:"].includes(db.protocol) || db.username !== "pizzaos_sandbox_app" ||
      !db.password || db.pathname !== "/pizzaos_sandbox" || db.hostname.replace(/-pooler(?=\.)/, "") !== databaseHost ||
      db.port && db.port !== "5432" || db.hash || !["require","verify-full"].includes(db.searchParams.get("sslmode") ?? "") ||
      [...db.searchParams.keys()].some(k => !["sslmode","channel_binding"].includes(k) || db.searchParams.getAll(k).length !== 1)) throw invalid();
  const secrets = new Set<string>();
  function secret(key: string) {
    const value = env[key];
    if (!value || value.length < 32 || value.trim() !== value || secrets.has(value)) throw invalid();
    secrets.add(value);
    return value;
  }
  return { database, session: secret("AUTH_SECRET"), proxy: secret("PIZZAOS_PROXY_SECRET"),
    site: secret("PIZZAOS_SITE_PROXY_SECRET"), handoff: secret("PIZZAOS_DEMO_HANDOFF_SECRET") };
}

function matches(raw: unknown, key: string) {
  return typeof raw === "string" && Buffer.byteLength(raw) === Buffer.byteLength(key) &&
    timingSafeEqual(Buffer.from(raw), Buffer.from(key));
}

/** Deliberately separate HTTP composition. Never instantiate ordering, OAuth, mail or payment clients. */
export function buildSandbox(config: ReturnType<typeof sandboxConfiguration>, pool: Pool) {
  const app = Fastify({ bodyLimit: 16384, exposeHeadRoutes: false });
  const demo = createDemoAccess({ secret: config.session, handoffOnly: true,
    handoff: { secret: config.handoff, origin: sandboxDemoOrigins.landing } });
  const lead = "/v1/site/leads";
  function authorizeProxy(request: FastifyRequest) {
    const headers = request.headers;
    const origin = headers["x-pizzaos-origin"];
    const credential = headers["x-pizzaos-proxy-secret"];
    if (request.url === lead) return request.method === "POST" && !headers.cookie &&
      origin === sandboxDemoOrigins.admin && matches(credential, config.site);
    return (origin === sandboxDemoOrigins.admin || origin === sandboxDemoOrigins.client) &&
      sandboxDemoAuthAllowed(request.method, request.url, headers.origin ?? null, origin) &&
      matches(credential, config.proxy);
  }
  app.setErrorHandler((error, _request, reply) => {
    const code = error instanceof OrderingError ? error.statusCode :
      error instanceof Error && "statusCode" in error && [400,413,415].includes(Number(error.statusCode)) ? 400 : 503;
    return reply.code(code).send({ ok: false });
  });
  registerRequestLimits(app, { requestLimits: requestLimits({ VERCEL: "1" }), authorizeProxy });
  app.addHook("onRequest", async (req, reply) => {
    reply.header("cache-control", "no-store");
    if (req.headers.host !== apiHost) return reply.code(404).send({ ok: false });
    if (req.method === "GET" && req.url === "/health") return;
    if (!authorizeProxy(req)) return reply.code(403).send({ ok: false });
  });
  app.get("/health", async () => {
    const result = await pool.query("SELECT current_user AS role, current_database() AS db, to_regclass('pizzaos_site_leads') IS NOT NULL AS ready");
    const state = result.rows[0];
    if (!state?.ready || state.role !== "pizzaos_sandbox_app" || state.db !== "pizzaos_sandbox") throw invalid();
    return { status: "ok", target: "sandbox", mode: "demo", release: process.env.PIZZAOS_SANDBOX_RELEASE_ID };
  });
  app.post(lead, async req => {
    await saveSandboxLead(pool, req.body);
    return { ok: true };
  });
  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_request, body, done) => done(null, body));
  app.route({ method: ["GET", "POST"], url: "/api/pilot/auth/*", handler: async (req, reply) => {
    const origin = req.headers["x-pizzaos-origin"];
    if (typeof origin !== "string" || (req.method === "POST" && typeof req.body !== "string")) {
      return reply.code(400).send({ ok: false });
    }
    const headers = new Headers();
    for (const key of ["cookie", "content-type", "origin"]) {
      const value = req.headers[key];
      if (typeof value === "string") headers.set(key, value);
    }
    const response = await demo.handle(new Request(origin + req.url, {
      method: req.method, headers, body: typeof req.body === "string" ? req.body : undefined
    }));
    if (!response) return reply.code(403).send({ ok: false });
    response.headers.forEach((value, key) => { if (key !== "set-cookie") reply.header(key, value); });
    const cookies = response.headers.getSetCookie();
    if (cookies.length) reply.header("set-cookie", cookies);
    return reply.code(response.status).send(await response.text());
  } });
  return app;
}

async function start() {
  const config = sandboxConfiguration(process.env);
  const pool = new Pool({ connectionString: config.database, max: 3, connectionTimeoutMillis: 5000 });
  pool.on("error", () => { /* discard idle connections, never log credentials */ });
  try {
    const app = buildSandbox(config, pool);
    await app.ready();
    return app;
  } catch (error) { await pool.end(); throw error; }
}

let runtime: ReturnType<typeof start> | undefined;
export default async function handler(request: IncomingMessage, response: ServerResponse) {
  try {
    runtime ??= start().catch(error => { runtime = undefined; throw error; });
    const app = await runtime;
    if (response.destroyed || response.writableFinished) return;
    await new Promise<void>(resolve => {
      const done = () => { response.off("finish", done); response.off("close", done); resolve(); };
      response.once("finish", done);
      response.once("close", done);
      app.server.emit("request", request, response);
    });
  } catch {
    if (!response.headersSent) response.writeHead(503, { "cache-control": "no-store" });
    response.end();
  }
}
