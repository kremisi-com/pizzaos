import type { Pool } from "pg";
import type Stripe from "stripe";
import { OrderingError } from "../ordering-error";
import type { DeliveryService } from "../delivery/delivery-service";
import type { RuntimeConfiguration } from "../runtime-config";
import { splitStripeReference } from "../stripe-account-reference";
import type { SandboxOrderOptions } from "./sandbox-orders";

export function configureSandboxOrders(
  config: Pick<RuntimeConfiguration, "environment" | "stripeSecretKey">,
  env: Record<string, string | undefined>, pool: Pool, stripe: Stripe, delivery: DeliveryService
): SandboxOrderOptions | undefined {
  if (config.environment !== "test" || !config.stripeSecretKey?.startsWith("sk_test_")) return undefined;
  const customerEmail = env.PIZZAOS_MCP_TEST_CUSTOMER_EMAIL?.trim().toLowerCase();
  const riderEmail = env.PIZZAOS_MCP_TEST_RIDER_EMAIL?.trim().toLowerCase();
  const phone = env.PIZZAOS_MCP_TEST_CUSTOMER_PHONE?.trim();
  if (!customerEmail || !phone || customerEmail === riderEmail) return undefined;

  async function identity(email: string | undefined) {
    if (!email) return null;
    const { rows } = await pool.query<{ id: string; email: string; name: string | null }>(
      'SELECT id::text, email, name FROM users WHERE lower(email)=$1 LIMIT 2', [email]);
    const user = rows.length === 1 ? rows[0] : undefined;
    return user ? { id: user.id, email: user.email, name: user.name?.trim() || user.email } : null;
  }

  return {
    customer: () => identity(customerEmail), ...(riderEmail ? { rider: () => identity(riderEmail) } : {}), phone, delivery,
    async confirmPayment(order) {
      if (!order.providerIntentId || order.method !== "card") throw new OrderingError("payment_unresolved", "Il pagamento di prova non è disponibile.");
      const { id, account } = splitStripeReference(order.providerIntentId);
      const current = account ? await stripe.paymentIntents.retrieve(id, { stripeAccount: account }) : await stripe.paymentIntents.retrieve(id);
      if (current.livemode || current.metadata.individualOrderId !== order.id || current.amount !== order.quote.totalCents
        || current.currency !== "eur") throw new OrderingError("forbidden", "Il pagamento non corrisponde al checkout Stripe di prova.");
      if (current.status === "succeeded" || current.status === "processing") return;
      if (current.status !== "requires_payment_method" && current.status !== "requires_confirmation") {
        throw new OrderingError("payment_unresolved", "Stripe non può confermare questo pagamento di prova.");
      }
      const confirmed = await stripe.paymentIntents.confirm(id, { payment_method: "pm_card_visa", use_stripe_sdk: false }, {
        ...(account ? { stripeAccount: account } : {}), idempotencyKey: "pizzaos-mcp-sandbox:" + id
      });
      if (confirmed.livemode || confirmed.metadata.individualOrderId !== order.id) {
        throw new OrderingError("payment_unresolved", "Stripe non ha restituito una conferma sandbox verificabile.");
      }
    }
  };
}
