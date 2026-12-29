import { z } from "zod";
import type { CustomerTransactions } from "./transactions";

const id = z.string().min(1).max(200);
const reference = z.string().min(1).max(8192);
const cart = { storeId: id, cartId: z.uuid().toLowerCase() };
const order = { storeId: id, orderId: id };
const money = z.int().nonnegative();
const method = z.enum(["cash", "card", "satispay", "free"]);
const choice = z.strictObject({ optionId: id, quantity: money, name: z.string().optional() });
const meal = { stepId: id, productId: id, quantity: money.optional(), removedIngredientIds: z.array(id) };
const items = {
  lines: z.array(z.strictObject({ productId: id, name: z.string(), quantity: z.int(), unitCents: money, optionIds: z.array(id),
    selections: z.array(choice).optional(), mealSelections: z.array(z.strictObject({ ...meal, doughOptionId: id.optional() })).optional(),
    choices: z.array(choice).optional(), mealSteps: z.array(z.strictObject({ ...meal, productName: z.string(),
      removedIngredientNames: z.array(z.string()).optional(), choices: z.array(choice) })).optional(),
  })),
  currency: z.string(), subtotalCents: money,
};
const price = { ...items, deliveryCents: money, totalCents: money, discountCents: money };
const slot = { slotStartsAt: z.string(), slotEndsAt: z.string().optional() };
const result = z.strictObject({
  ...order, ...price, ...slot, revision: money, status: z.string(), payment: z.string(), method: z.string(),
  mode: z.string(), policy: z.string(), detailsUrl: z.url(), verificationUrl: z.url().optional(),
  additions: z.array(z.strictObject({ deltaCents: money, applied: z.boolean(), payment: z.string(), requested: z.boolean() })),
});
const approved = { quoteId: reference, confirm: z.literal(true) };
const summary = { ...cart, ...price, expiresAt: z.iso.datetime(), policy: z.string(), seller: z.string() };

function definition<S extends z.ZodObject, O extends z.ZodObject>(input: S, output: O) {
  return { input, output };
}

export const transactions = {
  get_cart: definition(z.strictObject(cart), z.strictObject({ ...cart, ...items, mode: z.string(), slotId: id.nullable(), expiresAt: z.iso.datetime() })),
  search_delivery_addresses: definition(z.strictObject({ storeId: id, query: z.string().trim().min(3).max(200) }),
    z.strictObject({ suggestions: z.array(z.strictObject({ text: z.string(), addressId: reference.optional() })) })),
  quote_order: definition(z.strictObject({ ...cart, slotId: id, addressId: reference.optional(), method: method.optional(),
      benefits: z.strictObject({ couponCodes: z.array(id).max(20), redeemReward: z.boolean() }).optional() }),
    z.strictObject({ ...summary, privacyUrl: z.url(), storePrivacyUrl: z.url().optional(), profileUrl: z.url(), ...slot, slotId: id, address: z.string().optional(), mode: z.string(), methods: z.array(method),
      method: method.optional(), quoteId: reference.optional() })),
  confirm_order: definition(z.strictObject({ ...cart, ...approved, totalCents: money, method }), result),
  get_checkout_status: definition(z.strictObject({ ...cart, orderId: id.optional() }), z.strictObject({ found: z.boolean(), order: result.optional() })),
  list_orders: definition(z.strictObject({ storeId: id, offset: money.default(0) }), z.strictObject({ orders: z.array(result), hasMore: z.boolean() })),
  get_order: definition(z.strictObject(order), result),
  cancel_order: definition(z.strictObject({ ...order, revision: money, confirm: z.literal(true) }), result),
  quote_order_additions: definition(z.strictObject({ ...order, ...cart }), z.strictObject({ ...order, ...summary, deltaCents: money, method: z.string(), quoteId: reference })),
  add_order_items: definition(z.strictObject({ ...order, ...cart, ...approved, deltaCents: money }), result),
} satisfies Record<keyof CustomerTransactions, ReturnType<typeof definition>>;
