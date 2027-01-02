import { generateKeyPairSync } from "node:crypto";
import { Pool } from "pg";
import { configureEnvironmentCopy } from "./restaurant-onboarding/copy-network";
import { expect, it } from "vitest";
import { copyRuntimeConfiguration } from "./copy-runtime";

for (const target of ["sandbox", "production"] as const) {
  const sandbox = target === "sandbox";
  const host = (sandbox ? "ep-delicate-hill-bge3gait" : "ep-holy-field-bglagp2r") + ".c-9.eu-central-1.aws.neon.tech";
  const name = "pizzaos_" + target;
  const role = name + "_app";
  const mode = sandbox ? "test" : "production";
  const makeKey = () => generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" }
  });
  const env = {
    VERCEL_PROJECT_ID: sandbox ? "prj_eErlRhbnbvgJb0ruR9gQa2piJ9dU" : "prj_arSVtSd0DzQqywG2WrVyjMYAl6bW",
    VERCEL_ENV: "production", PIZZAOS_RELEASE_SHA: "a".repeat(40), PIZZAOS_RELEASE_TARGET: target,
    PIZZAOS_EXPECTED_DATABASE_HOST: host, PIZZAOS_EXPECTED_DATABASE_NAME: name, PIZZAOS_DATABASE_APPLICATION_ROLE: role,
    PIZZAOS_EXPECTED_ENVIRONMENT: mode, PIZZAOS_ENVIRONMENT: mode,
    DATABASE_URL: "postgres://" + role + ":test@" + host + "/" + name + "?sslmode=require",
    PIZZAOS_SUPERADMIN_EMAILS: "admin@example.test", AUTH_SECRET: "a".repeat(40), PIZZAOS_PROXY_SECRET: "b".repeat(40),
    PIZZAOS_COPY_PRIVATE_KEY: makeKey().privateKey, PIZZAOS_COPY_PILOT_PUBLIC_KEY: makeKey().publicKey,
    PIZZAOS_COPY_PILOT_PRIVATE_ORIGIN: "https://api.pilot.pizzaos.app",
    PIZZAOS_COPY_SANDBOX_PUBLIC_KEY: makeKey().publicKey,
    PIZZAOS_COPY_SANDBOX_PRIVATE_ORIGIN: "https://api.sandbox.pizzaos.app",
    PIZZAOS_COPY_PRODUCTION_PUBLIC_KEY: makeKey().publicKey,
    PIZZAOS_COPY_PRODUCTION_PRIVATE_ORIGIN: "https://pizzaos-production-api.vercel.app",
    PIZZAOS_COPY_PRODUCTION_AUTOMATION: "test",
    ...(sandbox ? { PIZZAOS_SANDBOX_MODE: "operational" } : { PIZZAOS_COPY_RECEIVER: "private" })
  };
  it(target + " requires distinct keys and both known peers", async () => {
    const pool = new Pool();
    try {
      const network = (values: NodeJS.ProcessEnv) => configureEnvironmentCopy(pool, { releaseTarget: target, superadminEmails: [] }, values);
      expect(network(env)?.destinations).toEqual(sandbox ? ["production"] : []);
      expect(() => network({ ...env, VERCEL_GIT_COMMIT_SHA: "b".repeat(40) })).toThrow();
      expect(() => network({ ...env, PIZZAOS_COPY_PILOT_PRIVATE_ORIGIN: "" })).toThrow();
      expect(() => network({ ...env, PIZZAOS_COPY_PILOT_PRIVATE_ORIGIN: "https://other.example.test" })).toThrow();
      expect(() => network({ ...env, PIZZAOS_COPY_PILOT_PUBLIC_KEY: sandbox
        ? env.PIZZAOS_COPY_PRODUCTION_PUBLIC_KEY : env.PIZZAOS_COPY_SANDBOX_PUBLIC_KEY })).toThrow();
    } finally { await pool.end(); }
  });
  it(target + " admits only complete, dedicated Stripe test configuration in operational Sandbox", () => {
    const keys = { PIZZAOS_SANDBOX_RECONCILE_AUTH: "r".repeat(32), PIZZAOS_SANDBOX_STRIPE_ACCOUNT_ID: "acct_Example",
      PIZZAOS_SANDBOX_STRIPE_SECRET_KEY: "sk_test_" + "a".repeat(32),
      PIZZAOS_SANDBOX_STRIPE_WEBHOOK_SECRET: "whsec_" + "b".repeat(32) };
    const load = (change: object) => () => copyRuntimeConfiguration({ ...env, ...keys, ...change });
    if (sandbox) expect(load({})).not.toThrow();
    else expect(load({})).toThrow();
    for (const change of [{ PIZZAOS_SANDBOX_STRIPE_SECRET_KEY: "sk_live_" + "a".repeat(32) },
      { PIZZAOS_SANDBOX_STRIPE_SECRET_KEY: undefined }, { PIZZAOS_SANDBOX_STRIPE_ACCOUNT_ID: undefined },
      { PIZZAOS_SANDBOX_RECONCILE_AUTH: undefined }, { PIZZAOS_SANDBOX_RECONCILE_AUTH: env.AUTH_SECRET },
      { PIZZAOS_SANDBOX_STRIPE_WEBHOOK_SECRET: undefined }, { STRIPE_SECRET_KEY: "other" },
      { PIZZAOS_STRIPE_CONNECT_WEBHOOK_SECRET: "other" }]) expect(load(change)).toThrow();
  });
  it(target + " binds isolated runtime to its own project, role, database and profile", () => {
    expect(copyRuntimeConfiguration(env).target).toBe(target);
    for (const change of [
      { PIZZAOS_PAYMENTS_DISABLED: "true" }, { PIZZAOS_PRODUCTION_MODE: "public" }, { VERCEL_PROJECT_ID: "pilot" }, { VERCEL_ENV: "preview" }, { PIZZAOS_RELEASE_SHA: "" },
      { PIZZAOS_SANDBOX_MODE: "demo" }, { PIZZAOS_SUPERADMIN_EMAILS: "" }, { STRIPE_SECRET_KEY: "test" },
      { DATABASE_URL: env.DATABASE_URL.replace(role, "owner") }, { DATABASE_URL: env.DATABASE_URL + "&host=other" },
      { DATABASE_URL: env.DATABASE_URL.replace(host, "localhost") }, { PIZZAOS_DATABASE_APPLICATION_ROLE: "other" },
      { PIZZAOS_EXPECTED_DATABASE_NAME: "pizzaos_test" }, { SMTP_URL: "test" }, { PIZZAOS_MCP_ENABLED: "true" }
    ]) expect(() => copyRuntimeConfiguration({ ...env, ...change })).toThrow();
  });
}
