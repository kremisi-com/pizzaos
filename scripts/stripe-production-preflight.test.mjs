import assert from "node:assert/strict";
import test from "node:test";
import { stripeProductionPreflight } from "./stripe-production-preflight.mjs";

const env = {
  PIZZAOS_RELEASE_TARGET: "production", PIZZAOS_ENVIRONMENT: "production", PIZZAOS_PRODUCTION_MODE: "public",
  PIZZAOS_EXPECTED_STRIPE_ACCOUNT_ID: "acct_Expected",
  STRIPE_SECRET_KEY: "sk_live_" + "a".repeat(20),
  PIZZAOS_STRIPE_PUBLISHABLE_KEY: "pk_live_" + "b".repeat(20),
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_live_" + "b".repeat(20),
  STRIPE_WEBHOOK_SECRET: "whsec_" + "c".repeat(20),
  PIZZAOS_STRIPE_CONNECT_WEBHOOK_SECRET: "whsec_" + "d".repeat(20),
  PIZZAOS_GROW_STRIPE_PRICE_ID: "price_Grow", PIZZAOS_STRIPE_CONNECT_CLIENT_ID: "ca_Pizza"
};
const live = ["--verify-live"];

function fixture() {
  const account = { object: "account", id: "acct_Expected", charges_enabled: true, payouts_enabled: true };
  const price = { object: "price", id: "price_Grow", active: true, livemode: true, type: "recurring",
    billing_scheme: "per_unit", transform_quantity: null, currency: "eur", unit_amount: 9900, recurring: { interval: "month", interval_count: 1, usage_type: "licensed" } };
  const common = [
    "charge.refunded", "charge.refund.updated", "refund.created", "refund.updated", "refund.failed",
    "payment_intent.canceled", "payment_intent.processing", "payment_intent.requires_action",
    "payment_intent.succeeded", "payment_intent.payment_failed",
    "customer.subscription.created", "customer.subscription.deleted", "customer.subscription.updated",
    "invoice.updated", "invoice.payment_failed", "invoice.paid", "invoice.finalized", "invoice.marked_uncollectible", "invoice.voided"
  ];
  const platform = { object: "webhook_endpoint", url: "https://api.pizzaos.app/v1/stripe/webhook",
    status: "enabled", livemode: true, api_version: "2025-02-24.acacia", application: null,
    enabled_events: [...common, "checkout.session.completed"] };
  const connect = { ...platform, url: "https://api.pizzaos.app/v1/stripe/connect-webhook", application: "ca_Pizza",
    enabled_events: [...common, "account.application.deauthorized", "account.updated", "capability.updated",
      "charge.dispute.created", "charge.dispute.closed", "charge.dispute.updated", "charge.dispute.funds_withdrawn",
      "charge.dispute.funds_reinstated"] };
  const hooks = { object: "list", data: [connect, platform], has_more: false };
  const requests = [];
  const request = async (url, init) => {
    requests.push({ url, init });
    return Response.json([account, price, hooks][requests.length - 1]);
  };
  return { account, price, platform, connect, hooks, request, requests };
}

test("no request by default, on unknown arguments or when production inputs disagree", async () => {
  const { request, requests } = fixture();
  assert.deepEqual(await stripeProductionPreflight(env, [], request), []);
  for (const args of [["--unknown"], [...live, env.STRIPE_SECRET_KEY]]) {
    const issues = await stripeProductionPreflight(env, args, request);
    assert.ok(issues.length && !issues.join("").includes(env.STRIPE_SECRET_KEY));
  }
  for (const change of [
    ...Object.keys(env).map(key => ({ [key]: undefined })),
    { PIZZAOS_RELEASE_TARGET: "pilot" }, { PIZZAOS_ENVIRONMENT: "test" }, { PIZZAOS_PAYMENTS_DISABLED: "true" },
    { PIZZAOS_MCP_ENABLED: "true" }, { PIZZAOS_COMMERCIAL_DEMO_STORE_IDS: "roma" }, { PIZZAOS_DEMO_LANDING_ORIGIN: "demo" },
    { SANDBOX_URL: "" }, { ANALYTICS_WAREHOUSE_URL: "" }, { PIZZAOS_RIDER_ORIGIN: "https://rider.pilot.pizzaos.app" },
    { PIZZAOS_SITE_MEDIA_ORIGIN: "https://api.pilot.pizzaos.app" },
    { PIZZAOS_COPY_RECEIVER: "" }, { PIZZAOS_PILOT_ALIASES: "dedicated" }, { PIZZAOS_SANDBOX_MODE: "operational" },
    { STRIPE_SECRET_KEY: "sk_test_" + "f".repeat(32) }, { PIZZAOS_STRIPE_CONNECT_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET },
    { PIZZAOS_GROW_STRIPE_PRICE_ID: "price_../../charges" }, { PIZZAOS_ONBOARDING_ORIGIN: "https://admin.pilot.pizzaos.app" },
    { NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_live_" + "z".repeat(20) }
  ]) {
    assert.ok((await stripeProductionPreflight({ ...env, ...change }, live, request)).length);
  }
  assert.equal(requests.length, 0);
});

test("only fixed HTTPS GETs with the platform key, pinned API version and no redirects", async () => {
  const { requests, request } = fixture();
  assert.deepEqual(await stripeProductionPreflight(env, live, request), []);
  assert.deepEqual(requests.map(r => r.url), [
    "https://api.stripe.com/v1/account", "https://api.stripe.com/v1/prices/price_Grow",
    "https://api.stripe.com/v1/webhook_endpoints?limit=100"
  ]);
  for (const { init } of requests) {
    assert.equal(init.redirect, "error");
    assert.equal(init.method, "GET");
    assert.equal(init.body, undefined);
    assert.deepEqual(init.headers, { Authorization: "Bearer " + env.STRIPE_SECRET_KEY, "Stripe-Version": "2025-02-24.acacia" });
  }
});

test("account, activation and live Grow plan are checked before reading webhook metadata", async () => {
  for (const [field, changes, count] of [
    ["account", [{ id: "acct_Other" }, { charges_enabled: false }, { payouts_enabled: false }], 1],
    ["price", [{ id: "price_Other" }, { active: false }, { livemode: false }, { currency: "usd" },
      { billing_scheme: "tiered" }, { transform_quantity: { divide_by: 2, round: "down" } }, { type: "one_time" }, { unit_amount: 9800 }, { recurring: null }], 2],
    ["recurring", [{ interval: "year" }, { interval_count: 2 }, { usage_type: "metered" }], 2]
  ]) {
    for (const change of changes) {
      const f = fixture();
      Object.assign(field === "recurring" ? f.price.recurring : f[field], change);
      assert.ok((await stripeProductionPreflight(env, live, f.request)).length);
      assert.equal(f.requests.length, count);
    }
  }
});

test("separate, active, unambiguous endpoints with explicit events on both webhook paths", async () => {
  for (const update of [
    f => { f.platform.url = f.connect.url; }, f => { f.connect.application = null; },
    f => { f.connect.application = "ca_Different"; }, f => { f.platform.application = "ca_Pizza"; },
    f => { f.platform.livemode = false; }, f => { f.connect.api_version = null; },
    f => { f.connect.status = "disabled"; }, f => { f.hooks.has_more = true; },
    f => { f.hooks.data.push(f.platform); }, f => { f.hooks.data.pop(); }, f => { f.connect.enabled_events = ["*"]; }
  ]) {
    const f = fixture();
    update(f);
    assert.ok((await stripeProductionPreflight(env, live, f.request)).length);
  }
  for (const key of ["platform", "connect"]) {
    for (const event of fixture()[key].enabled_events) {
      const f = fixture();
      f[key].enabled_events = f[key].enabled_events.filter(e => e !== event);
      const issues = await stripeProductionPreflight(env, live, f.request);
      assert.ok(issues.join("").includes(event));
    }
  }
});

test("network, provider and JSON errors never expose payloads or credentials", async () => {
  for (const request of [
    async () => { throw new Error(env.STRIPE_SECRET_KEY); },
    async () => new Response(env.STRIPE_WEBHOOK_SECRET, { status: 401 }),
    async () => new Response(env.STRIPE_SECRET_KEY)
  ]) {
    assert.deepEqual(await stripeProductionPreflight(env, live, request), ["Lettura Stripe non riuscita — conto"]);
  }
});
