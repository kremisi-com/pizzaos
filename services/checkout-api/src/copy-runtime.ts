import { createServerlessHandler } from "./serverless-handler";
import Fastify, { type FastifyInstance } from "fastify";
import { Pool } from "pg";
import { configureEnvironmentCopy } from "./restaurant-onboarding/copy-network";
import { sandboxStripeConfig } from "./sandbox-stripe-config";
import { assertCommercialStorage, commercialDatabase } from "./commercial-binding";

function invalid(): never { throw new Error("Ambiente di copia non verificato."); }

export function copyRuntimeConfiguration(env: NodeJS.ProcessEnv) {
  const target = env.PIZZAOS_RELEASE_TARGET;
  if (target !== "sandbox" && target !== "production") invalid();
  if (env.PIZZAOS_PAYMENTS_DISABLED !== undefined || env.PIZZAOS_PRODUCTION_MODE !== undefined
    || (target === "sandbox" ? env.PIZZAOS_SANDBOX_MODE !== "operational" || env.PIZZAOS_COPY_RECEIVER !== undefined
      : env.PIZZAOS_COPY_RECEIVER !== "private" || env.PIZZAOS_SANDBOX_MODE !== undefined)) invalid();
  const database = commercialDatabase(env, target);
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
    await assertCommercialStorage(pool, process.env);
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

export default createServerlessHandler(start);
