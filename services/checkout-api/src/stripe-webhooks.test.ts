// @vitest-environment node
import Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { createStripeWebhookHandlers } from "./stripe-webhooks";

const stripe = new Stripe("sk_test_local");
const secret = "whsec_local_platform";
const connectSecret = "whsec_local_connected_account";

function signed(account: boolean, signingSecret: string, livemode = false): [Buffer, string] {
  const payload = JSON.stringify({
    id: "evt_test", object: "event", type: "payment_intent.succeeded", livemode,
    ...(account ? { account: "acct_test" } : {}), data: { object: { id: "pi_test" } }
  });
  return [Buffer.from(payload), stripe.webhooks.generateTestHeaderString({ payload, secret: signingSecret })];
}

function setup(enableConnect = true, failMembership = false) {
  const effects: string[] = [];
  const handlers = createStripeWebhookHandlers({
    stripe, secret, live: false,
    onboarding: {
      async billingWebhook() { effects.push("billing"); },
      async connectWebhook() { effects.push("connect"); }
    },
    async membershipEvent() {
      effects.push("membership");
      if (failMembership) throw new Error("retry");
    },
    async orderEvent() { effects.push("orders"); },
    connect: enableConnect ? {
      secret: connectSecret,
      async tipEvent() { effects.push("tips"); }
    } : undefined,
  });
  return { ...handlers, effects };
}

describe("instradamento degli eventi Stripe", () => {
  it("verifica firma, ambiente e conto prima di qualunque effetto", async () => {
    const { webhook, connectWebhook, effects } = setup();
    if (!connectWebhook) throw new Error("Connect non inizializzato");
    for (const [handle, args] of [
      [webhook, signed(false, connectSecret)],
      [webhook, signed(true, secret)],
      [webhook, signed(false, secret, true)],
      [connectWebhook, signed(true, secret)],
      [connectWebhook, signed(false, connectSecret)],
      [connectWebhook, signed(true, connectSecret, true)]
    ] as const) {
      await expect(handle(...args)).rejects.toMatchObject({ code: "invalid_input", statusCode: 400 });
    }
    expect(effects).toEqual([]);
  });

  it("mantiene distinti gli ingressi e la sequenza di riconciliazione", async () => {
    const { webhook, connectWebhook, effects } = setup();
    await webhook(...signed(false, secret));
    expect(effects).toEqual(["billing", "membership", "orders"]);
    await connectWebhook?.(...signed(true, connectSecret));
    expect(effects.slice(3)).toEqual(["connect", "membership", "tips", "orders"]);
    expect(setup(false).connectWebhook).toBeUndefined();
  });

  it("propaga il guasto prima di riconciliare gli ordini", async () => {
    const { connectWebhook, effects } = setup(true, true);
    await expect(connectWebhook?.(...signed(true, connectSecret))).rejects.toThrow("retry");
    expect(effects).toEqual(["connect", "membership"]);
  });
});
