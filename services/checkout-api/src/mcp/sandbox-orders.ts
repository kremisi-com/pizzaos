import type { IndividualActor, IndividualOrder, IndividualQuote } from "@pizzaos/domain";
import { z } from "zod";
import type { DeliveryService } from "../delivery/delivery-service";
import { id, revision, storeInput } from "./schema";

/** Runtime-owned identities and provider. Tool arguments cannot select these credentials. */
export interface SandboxOrderOptions {
  customer(): Promise<IndividualActor | null>;
  rider?(): Promise<IndividualActor | null>;
  phone: string;
  delivery: DeliveryService;
  confirmPayment(order: IndividualOrder): Promise<void>;
}

const quantity = z.int().min(1).max(100);
const notes = z.string().max(2000);
const address = z.strictObject({
  text: z.string().min(1).max(500), latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180)
});
const cart = z.strictObject({
  mode: z.enum(["pickup", "delivery"]), slotId: id.nullable(), notes, address: address.optional(),
  lines: z.array(z.strictObject({
    productId: id, quantity, optionIds: z.array(id).max(50), notes,
    kind: z.enum(["product", "pizza_taste", "pizza_formula"]).optional(),
    selections: z.array(z.strictObject({ optionId: id, quantity })).max(50).optional(),
    mealSelections: z.array(z.strictObject({
      stepId: id, productId: id, removedIngredientIds: z.array(id).max(100), notes: z.string().max(1000),
      quantity: quantity.optional(), doughOptionId: id.optional()
    })).max(100).optional()
  })).min(1).max(100)
});
const scenario = storeInput.extend({ requestId: z.uuid() });
const confirm = z.literal(true);
const quote = z.strictObject({
  fingerprint: z.string(), subtotalCents: z.int(), deliveryCents: z.int(), totalCents: z.int(), slotId: id, slotStartsAt: z.string()
});
const order = z.strictObject({
  id, storeId: id, revision,
  status: z.enum(["pending_payment", "awaiting_acceptance", "awaiting_customer", "accepted", "preparing", "ready", "out_for_delivery", "completed", "cancelled"]),
  payment: z.enum(["requires_action", "processing", "failed", "paid", "cash_due", "cash_paid", "refund_pending", "refunded", "refund_failed"]),
  method: z.enum(["cash", "card"]), mode: z.enum(["pickup", "delivery"]), totalCents: z.int(),
  customerEvidence: z.literal("canonical_test_identity"),
  stripeEvidence: z.enum(["not_applicable", "pending", "test_payment_reconciled"]),
  customerStatus: z.string().optional(),
  assignment: z.strictObject({ riderId: id, assignedAt: z.string() }).nullable().optional()
});

export const sandboxSchema = {
  quote: { input: storeInput.extend({ cart }), output: quote },
  checkout: {
    input: scenario.extend({ cart, method: z.enum(["cash", "card"]), fingerprint: z.string().min(1).max(200), confirm }),
    output: z.strictObject({ order })
  },
  read: { input: scenario, output: z.strictObject({ order: order.nullable() }) },
  pay: { input: scenario.extend({ confirm }), output: z.strictObject({ order }) },
  advance: {
    input: scenario.extend({
      revision, action: z.enum(["accept", "prepare", "ready", "dispatch", "complete"]),
      riderId: id.optional(),
      expectedAssignment: z.strictObject({ riderId: id, assignedAt: z.iso.datetime({ offset: true }) }).nullable().optional()
    }),
    output: z.strictObject({ order })
  },
  rider: {
    input: storeInput.extend({ email: z.email().max(254), name: z.string().min(1).max(120), confirm }),
    output: z.strictObject({ riderId: id, active: z.literal(true) })
  }
};

export function sandboxQuote(value: IndividualQuote) {
  const { fingerprint, subtotalCents, deliveryCents, totalCents, slotId, slotStartsAt } = value;
  return { fingerprint, subtotalCents, deliveryCents, totalCents, slotId, slotStartsAt };
}

export function sandboxOrderSummary(value: IndividualOrder, customerStatus?: IndividualOrder["status"]): z.output<typeof order> {
  const { id, storeId, revision, status, payment, method } = value;
  if (method === "external" || value.operator) throw new Error("Ordine non disponibile nella sandbox.");
  const stripeEvidence = method === "cash" || value.quote.totalCents === 0 ? "not_applicable"
    : payment === "paid" && value.providerIntentId ? "test_payment_reconciled" : "pending";
  return {
    id, storeId, revision, status, payment, method, mode: value.cart.mode, totalCents: value.quote.totalCents,
    customerEvidence: "canonical_test_identity", stripeEvidence, ...(customerStatus ? { customerStatus } : {})
  };
}
