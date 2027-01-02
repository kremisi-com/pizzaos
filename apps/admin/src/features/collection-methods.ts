/** The public production build without Stripe accepts only physical cash. */
export function collectionMethods(cashOnly?: true): readonly ("cash" | "external")[] {
  return cashOnly || process.env.NEXT_PUBLIC_PIZZAOS_PRODUCTION === "1" && !process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
    ? ["cash"] : ["cash", "external"];
}
