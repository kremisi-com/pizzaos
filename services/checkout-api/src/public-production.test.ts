// @vitest-environment node
import { createHmac } from "node:crypto";
import Fastify from "fastify";
import { Pool } from "pg";
import { describe, expect, it } from "vitest";
import { readRuntimeConfiguration } from "./runtime-config";
import { createOrderingAuth } from "./auth-runtime";
import { restaurantStripeConfiguration } from "./restaurant-onboarding/configuration";

const host = "ep-holy-field-bglagp2r.c-9.eu-central-1.aws.neon.tech";
const origins = ["https://client.pizzaos.app", "https://admin.pizzaos.app", "https://rider.pizzaos.app"];
const database = "postgres://pizzaos_production_app:fixture@" + host + "/pizzaos_production?sslmode=require";
const env = {
  PIZZAOS_RELEASE_TARGET: "production", PIZZAOS_ENVIRONMENT: "production", PIZZAOS_PRODUCTION_MODE: "public",
  PIZZAOS_EXPECTED_ENVIRONMENT: "production", VERCEL_ENV: "production", VERCEL_PROJECT_ID: "prj_arSVtSd0DzQqywG2WrVyjMYAl6bW",
  PIZZAOS_EXPECTED_DATABASE_HOST: host, PIZZAOS_EXPECTED_DATABASE_NAME: "pizzaos_production", DATABASE_URL: database,
  PIZZAOS_DATABASE_APPLICATION_ROLE: "pizzaos_production_app", PIZZAOS_RELEASE_SHA: "a".repeat(40),
  PIZZAOS_COPY_PRIVATE_KEY: "fixture", PIZZAOS_COPY_PILOT_PUBLIC_KEY: "fixture-pilot", PIZZAOS_COPY_SANDBOX_PUBLIC_KEY: "fixture-sandbox",
  PIZZAOS_COPY_PILOT_PRIVATE_ORIGIN: "https://api.pilot.pizzaos.app", PIZZAOS_COPY_SANDBOX_PRIVATE_ORIGIN: "https://api.sandbox.pizzaos.app",
  AUTH_SECRET: "a".repeat(40), PIZZAOS_PROXY_SECRET: "b".repeat(40), PIZZAOS_SITE_PROXY_SECRET: "c".repeat(40),
  PIZZAOS_ALLOWED_ORIGINS: origins.join(","), PIZZAOS_ORDERING_DOMAIN: "pizzaos.app", PIZZAOS_ORDERING_AUTH_ORIGIN: origins[0],
  AUTH_GOOGLE_ID: "fixture", AUTH_GOOGLE_SECRET: "fixture", AUTH_EMAIL_FROM: "test@example.org",
  SMTP_URL: "smtp://fixture:fixture@host.invalid:587", PIZZAOS_SUPERADMIN_EMAILS: "owner@example.org",
  STRIPE_SECRET_KEY: "sk_live_fixture", STRIPE_WEBHOOK_SECRET: "whsec_fixture"
};

describe("public production with no enabled restaurants", () => {
  it("binds the deployment before acquiring resources and never enables a demo", () => {
    const config = readRuntimeConfiguration(env);
    expect(config).toMatchObject({ releaseTarget: "production", environment: "production",
      publicReleaseSha: env.PIZZAOS_RELEASE_SHA, origins, siteProxySecret: env.PIZZAOS_SITE_PROXY_SECRET });
    expect(config.demoHandoff).toBeUndefined();
    expect(config.demoPassword).toBeUndefined();
  });

  it("rejects mixed targets, roles, test credentials, demos and cross-environment origins", () => {
    for (const change of [
      { PIZZAOS_COPY_PRIVATE_KEY: undefined }, { PIZZAOS_COPY_PILOT_PUBLIC_KEY: "" }, { PIZZAOS_COPY_SANDBOX_PRIVATE_ORIGIN: "" },
      { PIZZAOS_PRODUCTION_MODE: undefined }, { PIZZAOS_PRODUCTION_MODE: "private" }, { PIZZAOS_COPY_RECEIVER: "private" },
      { PIZZAOS_ENVIRONMENT: "test" }, { PIZZAOS_RELEASE_TARGET: "pilot", PIZZAOS_ENVIRONMENT: "test" },
      { PIZZAOS_RELEASE_TARGET: "sandbox" }, { PIZZAOS_SANDBOX_MODE: "operational" }, { VERCEL_PROJECT_ID: "pilot" },
      { VERCEL_ENV: "preview" }, { PIZZAOS_RELEASE_SHA: "x" }, { PIZZAOS_EXPECTED_DATABASE_NAME: "pizzaos_sandbox" },
      { DATABASE_URL: database.replace(host, "localhost") }, { DATABASE_URL: database.replace("_app", "_owner") },
      { DATABASE_URL: database + "&host=localhost" }, { DATABASE_URL: database.replace("require", "disable") },
      { STRIPE_SECRET_KEY: "sk_test_fixture" }, { STRIPE_WEBHOOK_SECRET: "" }, { PIZZAOS_STRIPE_PUBLISHABLE_KEY: "pk_test_fixture" },
      { PIZZAOS_STRIPE_CONNECT_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET }, { PIZZAOS_SANDBOX_STRIPE_SECRET_KEY: "sk_test_fixture" },
      { AUTH_GOOGLE_SECRET: "" }, { SMTP_URL: "" }, { PIZZAOS_SITE_PROXY_SECRET: env.AUTH_SECRET },
      { PIZZAOS_DEMO_PASSWORD: "fixture" }, { PIZZAOS_DEMO_HANDOFF_SECRET: "fixture" }, { PIZZAOS_MCP_ENABLED: "true" },
      { PIZZAOS_COMMERCIAL_DEMO_STORE_IDS: "store" }, { ANALYTICS_WAREHOUSE_READ_URL: "other" },
      { PIZZAOS_ALLOWED_ORIGINS: origins.slice(1).join(",") }, { PIZZAOS_ALLOWED_ORIGINS: origins.concat(origins[1]).join(",") },
      { PIZZAOS_ORDERING_AUTH_ORIGIN: origins[1] }, { PIZZAOS_ORDERING_DOMAIN: "sandbox.pizzaos.app" },
      { PIZZAOS_SITE_MEDIA_ORIGIN: "" }, { PIZZAOS_SITE_MEDIA_ORIGIN: "https://api.pilot.pizzaos.app" }, { PIZZAOS_PILOT_ALIASES: "enabled" }
    ]) expect(() => readRuntimeConfiguration({ ...env, ...change }), Object.keys(change).join()).toThrow();
  });

  it("keeps the dedicated Pilot independent from the original hosts", () => {
    const dedicated = origins.map(origin => origin.replace(".pizzaos", ".pilot.pizzaos"));
    const pilot = { ...env, VERCEL_PROJECT_ID: "prj_01XINfSPgNT78cwfwq34z62SyDbg", PIZZAOS_PRODUCTION_MODE: undefined,
      DATABASE_URL: "postgres://fixture:fixture@test.invalid/pizzaos_test", PIZZAOS_RELEASE_TARGET: "pilot",
      PIZZAOS_ENVIRONMENT: "test", STRIPE_SECRET_KEY: "sk_test_fixture", PIZZAOS_PILOT_ALIASES: "dedicated",
      PIZZAOS_ORDERING_DOMAIN: "pilot.pizzaos.app", PIZZAOS_ALLOWED_ORIGINS: dedicated.join(","),
      PIZZAOS_ORDERING_AUTH_ORIGIN: dedicated[0] };
    const config = readRuntimeConfiguration(pilot);
    expect(config.origins).toEqual(dedicated);
    expect(restaurantStripeConfiguration(pilot, config).adminOrigin).toBe(dedicated[1]);
    expect(() => readRuntimeConfiguration({ ...pilot, PIZZAOS_ALLOWED_ORIGINS: origins.join(",") })).toThrow();
    expect(() => readRuntimeConfiguration({ ...pilot, PIZZAOS_ONBOARDING_ORIGIN: origins[1] })).toThrow();
  });

  it("limits the independent landing credential to anonymous acquisition on the configured origin", async () => {
    const pool = new Pool();
    const app = Fastify();
    try {
      const config = readRuntimeConfiguration(env);
      const auth = createOrderingAuth({ ...config, secret: config.authSecret, pool });
      app.addHook("onRequest", async (req, reply) => {
        if (!auth.authorizeProxy(req)) return reply.code(403).send();
      });
      app.get("/v1/site", async () => "ok");
      app.get("/v1/pilot/stores", async () => "ok");
      const key = createHmac("sha256", env.PIZZAOS_SITE_PROXY_SECRET).update("pizzaos:site-proxy:v1").digest("hex");
      const headers = { "x-pizzaos-origin": origins[1], "x-pizzaos-proxy-secret": key };
      expect((await app.inject({ url: "/v1/site", headers })).statusCode).toBe(200);
      expect((await app.inject({ url: "/v1/pilot/session" })).statusCode).toBe(403);
      expect((await app.inject({ url: "/v1/site", headers: { ...headers, cookie: "session=fixture" } })).statusCode).toBe(403);
      expect((await app.inject({ url: "/v1/site", headers: { ...headers, "x-pizzaos-origin": origins[0] } })).statusCode).toBe(403);
      expect((await app.inject({ url: "/v1/pilot/stores", headers })).statusCode).toBe(403);
    } finally { await app.close(); await pool.end(); }
  });
});
