import type { IntegrationSettings } from "@pizzaos/domain";
import type { RuntimeConfiguration } from "../runtime-config";
import type { PlatformIntegrationDefinition } from "./index";
import { readPhoneVerificationConfiguration, readMetaVerificationConfiguration } from "../phone-verification";

/** Never fall back to production credentials when a sandbox secret is missing. */
export function sandboxPhoneEnvironment(env: Record<string, string | undefined>) {
  const sandbox = Object.fromEntries(Object.entries(env).filter(([key]) => key.startsWith("SANDBOX_"))
    .map(([key, value]) => [key.slice("SANDBOX_".length), value]));
  for (const key of ["TWILIO_VERIFY_SERVICE_SID", "TWILIO_AUTH_TOKEN", "META_WHATSAPP_PHONE_NUMBER_ID",
    "META_WHATSAPP_ACCESS_TOKEN", "PHONE_VERIFICATION_OTP_SECRET"]) {
    if (sandbox[key]?.trim() === env[key]?.trim()) delete sandbox[key];
  }
  return sandbox;
}

/** Readiness means configured, not remotely tested. Never return credential values. */
export function runtimeIntegrationDefinitions(env: Record<string, string | undefined>, runtime: Pick<RuntimeConfiguration, "environment" | "paymentsDisabled">): PlatformIntegrationDefinition[] {
  const sandbox = sandboxPhoneEnvironment(env);
  const active = runtime.environment === "test" ? "testing" : "live";
  const defaults = (mode: IntegrationSettings["mode"], recipients = ""): IntegrationSettings => ({
    mode, testRecipients: recipients.split(",").map(item => item.trim().toLowerCase()).filter(Boolean),
    monthlyBudgetCents: 0, messageCostCents: 0, maxDailyAttempts: 0
  });
  const missing = (names: string[]) => names.filter(name => !env[name]?.trim());
  const stripeRequirements = missing(["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"]);
  if (runtime.paymentsDisabled) stripeRequirements.push("PIZZAOS_PAYMENTS_DISABLED");
  const publishable = env.PIZZAOS_STRIPE_PUBLISHABLE_KEY?.trim() || env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim();
  if (publishable && !publishable.startsWith(runtime.environment === "test" ? "pk_test_" : "pk_live_")) stripeRequirements.push("PIZZAOS_STRIPE_PUBLISHABLE_KEY");
  if (runtime.environment === "production" && !publishable) stripeRequirements.push("PIZZAOS_STRIPE_PUBLISHABLE_KEY");
  if (runtime.environment === "production") stripeRequirements.push(...missing(["PIZZAOS_GROW_STRIPE_PRICE_ID", "PIZZAOS_STRIPE_CONNECT_CLIENT_ID", "PIZZAOS_STRIPE_CONNECT_WEBHOOK_SECRET"]));
  const operationalMissing: string[] = [];
  if (!(env.OPERATIONAL_SMTP_URL || env.SMTP_URL)?.trim()) operationalMissing.push("OPERATIONAL_SMTP_URL");
  if (!(env.OPERATIONAL_EMAIL_FROM || env.AUTH_EMAIL_FROM)?.trim()) operationalMissing.push("OPERATIONAL_EMAIL_FROM");
  return [
    { id: "meta_whatsapp", label: "Meta WhatsApp", requirements: readMetaVerificationConfiguration(env).requirements, sandboxRequirements: readMetaVerificationConfiguration(sandbox).requirements.map(key => "SANDBOX_" + key), defaults: defaults("disabled") },
    { id: "twilio_sms", label: "Twilio SMS", requirements: readPhoneVerificationConfiguration(env).requirements, sandboxRequirements: readPhoneVerificationConfiguration(sandbox).requirements.map(key => "SANDBOX_" + key), defaults: defaults("disabled") },
    { id: "stripe", label: "Stripe", requirements: stripeRequirements, defaults: defaults(runtime.paymentsDisabled ? "disabled" : active) },
    { id: "operational_email", label: "Email operative", requirements: operationalMissing,
      defaults: defaults(runtime.environment === "production" && env.OPERATIONAL_EMAIL_MODE !== "live" ? "disabled" : active, env.OPERATIONAL_EMAIL_TEST_RECIPIENTS) },
    { id: "marketing_email", label: "Email marketing", requirements: missing(["MARKETING_SMTP_URL", "MARKETING_EMAIL_FROM"]),
      defaults: defaults(runtime.environment === "production" && env.MARKETING_EMAIL_MODE !== "live" ? "disabled" : active, env.MARKETING_TEST_RECIPIENTS) }
  ];
}
