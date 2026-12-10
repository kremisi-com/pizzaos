// @vitest-environment node
import { Pool } from "pg";
import Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { createDeliveryService } from "../delivery/delivery-service";
import { configureSandboxOrders } from "./sandbox-runtime";
import { fixture, memoryRepository, root } from "../promotions/promotions.test-fixture";

const env = { PIZZAOS_MCP_TEST_CUSTOMER_EMAIL: "cliente@example.test", PIZZAOS_MCP_TEST_CUSTOMER_PHONE: "+393331234567" };
const config = { environment: "test", stripeSecretKey: "sk_test_fixture" } as const;

async function setup() {
  const { submit } = await fixture();
  const order = { ...(await submit(undefined, "card")).order, providerIntentId: "acct_fixture:pi_fixture" };
  let intent = { id: "pi_fixture", livemode: false, metadata: { individualOrderId: order.id }, amount: order.quote.totalCents,
    currency: "eur", status: "requires_payment_method" };
  const requests: Request[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    requests.push(request);
    if (request.method === "POST") intent = { ...intent, status: "succeeded" };
    return Response.json(intent);
  };
  const stripe = new Stripe(config.stripeSecretKey, { httpClient: Stripe.createFetchHttpClient(fetcher), maxNetworkRetries: 0 });
  const pool = new Pool();
  const delivery = createDeliveryService({
    repository: memoryRepository(), superadminEmails: [root.email], async progress() { throw new Error("Rider non usato in questa prova."); }
  });
  return { order, requests, stripe, pool, delivery, getIntent: () => intent,
    setIntent: (next: typeof intent) => { intent = next; } };
}

describe("Confine Stripe del collaudo MCP", () => {
  it("abilita il provider soltanto con configurazione test e identità dedicata", async () => {
    const { pool, stripe, delivery, requests } = await setup();
    try {
      expect(configureSandboxOrders({ ...config, environment: "production" }, env, pool, stripe, delivery)).toBeUndefined();
      expect(configureSandboxOrders({ ...config, stripeSecretKey: "sk_live_fixture" }, env, pool, stripe, delivery)).toBeUndefined();
      expect(configureSandboxOrders(config, {}, pool, stripe, delivery)).toBeUndefined();
      expect(requests).toEqual([]);
    } finally { await pool.end(); }
  });

  it("rilegge prima della conferma e conserva account, intento e chiave Stripe", async () => {
    const { order, pool, stripe, delivery, requests } = await setup();
    try {
      const sandbox = configureSandboxOrders(config, env, pool, stripe, delivery)!;
      await sandbox.confirmPayment(order);
      await sandbox.confirmPayment(order);
      expect(requests.map(request => request.method)).toEqual(["GET", "POST", "GET"]);
      expect(requests.every(request => request.headers.get("stripe-account") === "acct_fixture")).toBe(true);
      const confirmation = requests[1];
      expect(new URL(confirmation.url).pathname).toBe("/v1/payment_intents/pi_fixture/confirm");
      expect(confirmation.headers.get("idempotency-key")).toBe("pizzaos-mcp-sandbox:pi_fixture");
      expect(new URLSearchParams(await confirmation.text()).get("payment_method")).toBe("pm_card_visa");
    } finally { await pool.end(); }
  });

  it("non conferma un intento live o associato a un altro checkout", async () => {
    const f = await setup();
    try {
      const sandbox = configureSandboxOrders(config, env, f.pool, f.stripe, f.delivery)!;
      f.setIntent({ ...f.getIntent(), livemode: true });
      await expect(sandbox.confirmPayment(f.order)).rejects.toMatchObject({ code: "forbidden" });
      f.setIntent({ ...f.getIntent(), livemode: false, metadata: { individualOrderId: "altro-ordine" } });
      await expect(sandbox.confirmPayment(f.order)).rejects.toMatchObject({ code: "forbidden" });
      expect(f.requests.map(request => request.method)).toEqual(["GET", "GET"]);
    } finally { await f.pool.end(); }
  });
});
