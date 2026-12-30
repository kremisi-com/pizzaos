import type { IncomingMessage, ServerResponse } from "node:http";
import Fastify, { type FastifyInstance } from "fastify";
import { Pool } from "pg";
import { configureEnvironmentCopy } from "./restaurant-onboarding/copy-network";
import { sandboxStripeConfig } from "./sandbox-stripe-config";
import { validateDatabaseTarget } from "./database-schema";

const bindings = {
  sandbox: { host: "ep-delicate-hill-bge3gait.c-9.eu-central-1.aws.neon.tech", project: "prj_eErlRhbnbvgJb0ruR9gQa2piJ9dU" },
  production: { host: "ep-holy-field-bglagp2r.c-9.eu-central-1.aws.neon.tech", project: "prj_arSVtSd0DzQqywG2WrVyjMYAl6bW" }
};
function invalid(): never { throw new Error("Ambiente di copia non verificato."); }

export function copyRuntimeConfiguration(env: NodeJS.ProcessEnv) {
  const target = env.PIZZAOS_RELEASE_TARGET;
  if (target !== "sandbox" && target !== "production") invalid();
  const binding = bindings[target];
  const mode = target === "sandbox" ? "test" : "production";
  if (env.VERCEL_PROJECT_ID !== binding.project || env.VERCEL_ENV !== "production"
    || env.PIZZAOS_ENVIRONMENT !== mode || env.PIZZAOS_EXPECTED_ENVIRONMENT !== mode
    || env.PIZZAOS_EXPECTED_DATABASE_HOST !== binding.host || env.PIZZAOS_EXPECTED_DATABASE_NAME !== "pizzaos_" + target
    || env.PIZZAOS_DATABASE_APPLICATION_ROLE !== "pizzaos_" + target + "_app"
    || !/^[a-f0-9]{40}$/.test(env.PIZZAOS_RELEASE_SHA ?? "")
    || (target === "sandbox" ? env.PIZZAOS_SANDBOX_MODE !== "operational" || env.PIZZAOS_COPY_RECEIVER !== undefined
      : env.PIZZAOS_COPY_RECEIVER !== "private" || env.PIZZAOS_SANDBOX_MODE !== undefined)) invalid();
  const database = env.DATABASE_URL ?? "";
  validateDatabaseTarget(database, { hostname: binding.host, database: "pizzaos_" + target });
  const url = new URL(database);
  if (!url.password || url.username !== env.PIZZAOS_DATABASE_APPLICATION_ROLE || url.hash
    || (url.port && url.port !== "5432") || !["require", "verify-full"].includes(url.searchParams.get("sslmode") ?? "")
    || [...url.searchParams.keys()].some(k => !["sslmode", "channel_binding"].includes(k) || url.searchParams.getAll(k).length !== 1)) invalid();
  const superadminEmails = (env.PIZZAOS_SUPERADMIN_EMAILS ?? "").split(",").map(value => value.trim().toLowerCase());
  if (superadminEmails.some(value => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) || value === "poc@pizzaos.app")) invalid();
  const authSecret = env.AUTH_SECRET ?? "";
  const proxySecret = env.PIZZAOS_PROXY_SECRET ?? "";
  if (authSecret.length < 32 || proxySecret.length < 32 || proxySecret === authSecret
    || !env.PIZZAOS_COPY_PRIVATE_KEY || !env.PIZZAOS_COPY_PILOT_PUBLIC_KEY
    || env.STRIPE_SECRET_KEY || env.SMTP_URL || env.OPERATIONAL_SMTP_URL || env.AUTH_GOOGLE_SECRET
    || env.PIZZAOS_MCP_ENABLED === "true" || env.ORDER_PUSH_ENABLED === "true") invalid();
  sandboxStripeConfig(env);
  return { target, database, authSecret, proxySecret, superadminEmails } as const;
}

export function buildPrivateReceiver(copies: NonNullable<ReturnType<typeof configureEnvironmentCopy>>) {
  const app = Fastify({ logger: false, bodyLimit: 65536 });
  app.setErrorHandler((_error, _request, reply) => reply.code(403).send({ code: "forbidden" }));
  app.post<{ Params: { from: string } }>("/v1/internal/store-copy/:from", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const { from } = request.params;
    if (from !== "pilot" && from !== "sandbox") invalid();
    return copies.receive(from, request.body);
  });
  return app;
}

async function start() {
  const config = copyRuntimeConfiguration(process.env);
  const pool = new Pool({ connectionString: config.database, max: 8, connectionTimeoutMillis: 5000 });
  pool.on("error", () => { /* discard idle connections without logging secrets */ });
  try {
    const ready = await pool.query("SELECT 1 FROM ordering_storage_control WHERE id=1 AND mode='entities' " +
      "AND NOT writes_paused AND current_user=$1 AND current_database()=$2",
    [process.env.PIZZAOS_DATABASE_APPLICATION_ROLE, process.env.PIZZAOS_EXPECTED_DATABASE_NAME]);
    if (ready.rowCount !== 1) invalid();
    let app: FastifyInstance;
    if (config.target === "sandbox") {
      const { buildOperationalSandbox } = await import("./sandbox-operational");
      app = await buildOperationalSandbox(pool, config, process.env);
    } else {
      const copies = configureEnvironmentCopy(pool, { releaseTarget: "production", superadminEmails: config.superadminEmails }, process.env);
      if (!copies) invalid();
      app = buildPrivateReceiver(copies);
    }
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
