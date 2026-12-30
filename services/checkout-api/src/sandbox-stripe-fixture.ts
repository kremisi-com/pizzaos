import type Stripe from "stripe";

// Test-only fixtures from docs.stripe.com/connect/testing?accounts-namespace=v1.
// No profile, acceptance record or bank details from a user are forwarded.
export function sandboxAccountParams(key: string): Stripe.AccountCreateParams {
  return {
    controller: {
      fees: { payer: "account" }, losses: { payments: "stripe" },
      requirement_collection: "stripe", stripe_dashboard: { type: "none" },
    },
    country: "IT", business_type: "individual",
    capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
    metadata: { pizzaosSandbox: key },
    business_profile: { support_phone: "+12025550123", mcc: "5812", product_description: "PizzaOS Sandbox", url: "https://sandbox.pizzaos.app" },
    individual: {
      first_name: "Test", last_name: "Sandbox", dob: { year: 1901, month: 1, day: 1 },
      email: "sandbox-" + key.slice(0, 20) + "@example.test",
      address: { line1: "address_full_match", city: "Milano", postal_code: "20121", state: "MI", country: "IT" },
      phone: "+12025550123",
    },
    external_account: { object: "bank_account", country: "IT", currency: "eur", account_number: "IT40S0542811101000000123456" },
  };
}
