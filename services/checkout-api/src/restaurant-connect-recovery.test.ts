// @vitest-environment node
import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { Pool } from "pg";
import Stripe from "stripe";
import { expect, it } from "vitest";
import { databaseSchemaSql } from "./database-schema/schema";
import { createRestaurantConnect } from "./restaurant-onboarding/connect";

const database = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const target = new URL(database);
if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") {
  throw new Error("Test consentiti solo sul database locale pizzaos_individual_test.");
}

it("riconcilia la richiesta Acacia prima di cambiare chiave e conserva la scelta dopo una risposta persa", async () => {
  const schema = "connect_" + randomUUID().replaceAll("-", "");
  const admin = new Pool({ connectionString: database });
  const pool = new Pool({ connectionString: database, options: `-c search_path=${schema}` });
  const fake = Fastify();
  const actor = { id: "owner", email: "owner@example.test", name: "Titolare" };
  const key = "pizzaos-connect-account:reg";
  const attempts: [string, boolean][] = [];
  const account = { id: "acct_original", object: "account", details_submitted: false };
  const shortMessage = "Accounts do not currently support `card_payments` without `transfers`.";
  const workbenchMessage = "Accounts do not currently support `card_payments` without `transfers`. Please visit https://stripe.com/docs/connect/account-capabilities#card-payments for more details.";
  let original = "unknown";
  let corrected = "lost";
  let committedKey: string | undefined;
  let satispayRequests = 0;
  fake.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_request, value, done) => done(null, new URLSearchParams(String(value))));
  fake.post("/v1/accounts", async (request, reply) => {
    const form = new URLSearchParams(String(request.body));
    const current = form.get("capabilities[transfers][requested]") === "true";
    const id = String(request.headers["idempotency-key"]);
    attempts.push([id, current]);
    expect(form.get("metadata[pizzaosRegistration]")).toBe("reg");
    expect(form.get("capabilities[card_payments][requested]")).toBe("true");
    if (id === key && current || id !== key && corrected === "conflict") {
      return reply.status(400).send({ error: { type: "idempotency_error", message: "Parameters changed" } });
    }
    if (id !== key && corrected === "lost") {
      committedKey = id;
      reply.hijack();
      reply.raw.destroy();
      return;
    }
    if (id === key && original === "timeout") {
      reply.hijack();
      reply.raw.destroy();
      return;
    }
    if (id === key && ["rejected", "short", "unconfirmed", "other", "wrongType"].includes(original)) {
      if (original !== "unconfirmed") reply.header("Idempotent-Replayed", "true");
      const message = original === "short" ? shortMessage : original === "other" ? workbenchMessage + " Other validation" : workbenchMessage;
      return reply.status(400).send({ error: {
        type: original === "wrongType" ? "idempotency_error" : "invalid_request_error", message
      } });
    }
    if (id === key && original === "success" || id === committedKey && corrected === "success") return account;
    return reply.status(500).send({ error: { type: "api_error", message: "Unknown" } });
  });
  fake.post("/v1/accounts/acct_original/capabilities/satispay_payments", async () => { satispayRequests++; return {}; });
  fake.post("/v1/account_links", async () => ({ url: "https://connect.stripe.com/setup/test" }));
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await pool.query(await databaseSchemaSql());
    await pool.query(`INSERT INTO pizzaos_restaurant_onboarding
      (id,store_id,owner_id,owner_email,details,provisioned,oauth_state,oauth_expires_at)
      VALUES('reg','store',$1,$2,$3,true,'create:fixture',now()+interval '22 hours')`,
    [actor.id, actor.email, { restaurantName: "Pizzeria" }]);
    const base = new URL(await fake.listen({ host: "127.0.0.1", port: 0 }));
    const stripe = new Stripe("sk_test_fixture", { host: base.hostname, port: Number(base.port), protocol: "http", maxNetworkRetries: 0 });
    const connect = (environment: "production" | "test" = "test", mode: "new" | "existing" = "new", user = actor) => createRestaurantConnect(pool, stripe, {
      environment, adminOrigin: "https://admin.example.test", connectClientId: "ca_fixture",
      connectWebhookSecret: "whsec_fixture", priceId: "price_fixture"
    }).connect(user, "store", mode);
    await expect(connect("production")).rejects.toThrow("Parameters changed");
    expect(attempts.splice(0)).toEqual([[key, true]]);
    for (original of ["unknown", "other", "timeout", "unconfirmed", "wrongType"]) {
      await expect(connect()).rejects.toThrow("Parameters changed");
      expect(attempts.splice(0, 2)).toEqual([[key, true], [key, false]]);
      // The SDK may retry a socket reset even with maxNetworkRetries set to zero.
      for (const retry of attempts.splice(0)) expect(retry).toEqual([key, false]);
    }
    original = "rejected";
    const expiry = async () => (await pool.query("SELECT oauth_expires_at::text AS expiry FROM pizzaos_restaurant_onboarding")).rows[0].expiry;
    const before = await expiry();
    await expect(connect()).rejects.toBeInstanceOf(Stripe.errors.StripeConnectionError);
    expect(await expiry()).toEqual(before);
    await expect(connect("production")).rejects.toThrow("Collegamento Stripe non disponibile");
    await expect(connect("test", "existing")).rejects.toThrow("Collegamento Stripe non disponibile");
    await expect(connect("test", "new", { ...actor, id: "other" })).rejects.toThrow("Solo il titolare");
    expect(committedKey).toBeDefined();
    const next = attempts[2][0];
    expect(next).toBe(committedKey);
    expect(next).not.toBe(key);
    expect(attempts.splice(0, 3)).toEqual([[key, true], [key, false], [next, true]]);
    for (const retry of attempts.splice(0)) expect(retry).toEqual([next, true]);
    corrected = "conflict";
    await expect(connect()).rejects.toThrow("Parameters changed");
    expect(attempts.splice(0)).toEqual([[next, true]]);
    corrected = "success";
    await expect(connect()).resolves.toEqual({ url: "https://connect.stripe.com/setup/test" });
    expect(attempts.splice(0)).toEqual([[next, true]]);
    expect(satispayRequests).toBe(1);
    await pool.query(`UPDATE pizzaos_restaurant_onboarding SET connect_account_id=NULL,
      oauth_state='create:fixture',oauth_expires_at=now()-interval '1 second' WHERE id='reg'`);
    await expect(connect()).rejects.toThrow("Collegamento Stripe non disponibile");
    expect(attempts).toEqual([]);
    // Independent historical success: the original response is itself the account.
    await pool.query(`UPDATE pizzaos_restaurant_onboarding SET connect_account_id=NULL,
      oauth_state='create:fixture',oauth_expires_at=now()+interval '22 hours' WHERE id='reg'`);
    original = "success";
    await expect(connect()).resolves.toEqual({ url: "https://connect.stripe.com/setup/test" });
    expect(attempts.splice(0)).toEqual([[key, true], [key, false]]);
    expect((await pool.query("SELECT connect_account_id FROM pizzaos_restaurant_onboarding")).rows[0].connect_account_id).toBe(account.id);
    // A fresh reservation and two concurrent clicks must create only once.
    await pool.query("UPDATE pizzaos_restaurant_onboarding SET connect_account_id=NULL WHERE id='reg'");
    original = "short";
    const results = await Promise.allSettled([connect(), connect()]);
    expect(results.some(result => result.status === "fulfilled")).toBe(true);
    expect(attempts).toEqual([[key, true], [key, false], [next, true]]);
  } finally {
    await fake.close();
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin.end();
  }
}, 30000);
