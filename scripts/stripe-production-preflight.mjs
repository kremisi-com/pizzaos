import { pathToFileURL } from "node:url";

const version = "2025-02-24.acacia";
const shared = [
  "payment_intent.succeeded", "payment_intent.processing", "payment_intent.requires_action",
  "payment_intent.payment_failed", "payment_intent.canceled",
  "refund.created", "refund.updated", "refund.failed", "charge.refunded", "charge.refund.updated",
  "invoice.finalized", "invoice.paid", "invoice.payment_failed", "invoice.updated",
  "invoice.voided", "invoice.marked_uncollectible",
  "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"
];
const endpoints = [
  { path: "webhook", events: [...shared, "checkout.session.completed"] },
  { path: "connect-webhook", events: [...shared, "account.updated", "account.application.deauthorized",
    "capability.updated", "charge.dispute.created", "charge.dispute.updated", "charge.dispute.closed",
    "charge.dispute.funds_reinstated", "charge.dispute.funds_withdrawn"] }
];

function configurationIssues(env) {
  const format = {
    PIZZAOS_RELEASE_TARGET: /^production$/,
    PIZZAOS_ENVIRONMENT: /^production$/,
    PIZZAOS_PRODUCTION_MODE: /^public$/,
    PIZZAOS_EXPECTED_STRIPE_ACCOUNT_ID: /^acct_[a-zA-Z0-9]+$/,
    STRIPE_SECRET_KEY: /^sk_live_[a-zA-Z0-9]{16,}$/,
    PIZZAOS_STRIPE_PUBLISHABLE_KEY: /^pk_live_[a-zA-Z0-9]{16,}$/,
    STRIPE_WEBHOOK_SECRET: /^whsec_[a-zA-Z0-9]{16,}$/,
    PIZZAOS_STRIPE_CONNECT_WEBHOOK_SECRET: /^whsec_[a-zA-Z0-9]{16,}$/,
    PIZZAOS_GROW_STRIPE_PRICE_ID: /^price_[a-zA-Z0-9]+$/,
    PIZZAOS_STRIPE_CONNECT_CLIENT_ID: /^ca_[a-zA-Z0-9]+$/
  };
  const invalid = Object.keys(format).filter(key => !format[key].test(env[key] ?? ""));
  if (!env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY !== env.PIZZAOS_STRIPE_PUBLISHABLE_KEY) {
    invalid.push("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY");
  }
  if (env.STRIPE_WEBHOOK_SECRET && env.STRIPE_WEBHOOK_SECRET === env.PIZZAOS_STRIPE_CONNECT_WEBHOOK_SECRET) {
    invalid.push("segreti webhook identici");
  }
  if (env.PIZZAOS_ONBOARDING_ORIGIN !== undefined && env.PIZZAOS_ONBOARDING_ORIGIN !== "https://admin.pizzaos.app") {
    invalid.push("PIZZAOS_ONBOARDING_ORIGIN");
  }
  if (env.PIZZAOS_PAYMENTS_DISABLED !== undefined || env.PIZZAOS_COPY_RECEIVER !== undefined ||
      env.PIZZAOS_PILOT_ALIASES !== undefined || env.PIZZAOS_MCP_ENABLED === "true" ||
      env.PIZZAOS_SITE_MEDIA_ORIGIN !== undefined && env.PIZZAOS_SITE_MEDIA_ORIGIN !== "https://api.pizzaos.app" ||
      env.PIZZAOS_RIDER_ORIGIN !== undefined && env.PIZZAOS_RIDER_ORIGIN !== "https://rider.pizzaos.app" ||
      Object.keys(env).some(key => env[key] !== undefined && /^(PIZZAOS_(SANDBOX_|DEMO_|COMMERCIAL_DEMO_)|SANDBOX_|ANALYTICS_WAREHOUSE_)/.test(key))) {
    invalid.push("profilo incompatibile con Stripe live");
  }
  return invalid;
}

function webhookIssues(list, clientId) {
  if (list?.object !== "list" || list.has_more !== false || !Array.isArray(list.data)) return ["Elenco webhook incompleto."];
  return endpoints.flatMap(({ path, events }) => {
    const url = "https://api.pizzaos.app/v1/stripe/" + path;
    const matches = list.data.filter(item => item?.url === url && item.status === "enabled");
    const hook = matches[0];
    const application = path === "connect-webhook" ? clientId : null;
    if (matches.length !== 1 || hook.object !== "webhook_endpoint" || hook.livemode !== true ||
        hook.api_version !== version || hook.application !== application || !Array.isArray(hook.enabled_events)) {
      return ["Controlla destinazione, versione e origine degli eventi per " + url];
    }
    const missing = events.filter(event => !hook.enabled_events.includes(event));
    return missing.length ? ["Eventi mancanti per " + url + " — " + missing.join(", ")] : [];
  });
}

// Never forward a Stripe payload, a request header or an underlying error to the console.
export async function stripeProductionPreflight(env, args, request = fetch) {
  if (args.length > 1 || (args.length === 1 && args[0] !== "--verify-live")) {
    return ["Sono ammessi solo il controllo locale senza argomenti o --verify-live."];
  }
  const invalid = configurationIssues(env);
  if (invalid.length) return ["Configurazione mancante o incoerente — " + invalid.join(", ")];
  if (!args.length) return [];

  async function get(path) {
    const response = await request("https://api.stripe.com/v1/" + path, {
      method: "GET", redirect: "error", signal: AbortSignal.timeout(10000),
      headers: { Authorization: "Bearer " + env.STRIPE_SECRET_KEY, "Stripe-Version": version }
    });
    if (response.status !== 200) throw new Error();
    return response.json();
  }

  let step = "conto";
  try {
    const account = await get("account");
    if (account?.object !== "account" || account.id !== env.PIZZAOS_EXPECTED_STRIPE_ACCOUNT_ID) {
      return ["Il conto Stripe della chiave non corrisponde alla piattaforma attesa."];
    }
    if (account.charges_enabled !== true || account.payouts_enabled !== true) {
      return ["Incassi o versamenti della piattaforma non abilitati."];
    }
    step = "prezzo";
    const price = await get("prices/" + env.PIZZAOS_GROW_STRIPE_PRICE_ID);
    if (price?.object !== "price" || price.id !== env.PIZZAOS_GROW_STRIPE_PRICE_ID || price.livemode !== true ||
        price.active !== true || price.billing_scheme !== "per_unit" || price.transform_quantity !== null ||
        price.currency !== "eur" || price.unit_amount !== 9900 || price.type !== "recurring" ||
        price.recurring?.interval !== "month" || price.recurring.interval_count !== 1 || price.recurring.usage_type !== "licensed") {
      return ["Prezzo Stripe live non coerente con il canone Grow."];
    }
    step = "webhook";
    return webhookIssues(await get("webhook_endpoints?limit=100"), env.PIZZAOS_STRIPE_CONNECT_CLIENT_ID);
  } catch {
    return ["Lettura Stripe non riuscita — " + step];
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const issues = await stripeProductionPreflight(process.env, args);
  if (issues.length) {
    for (const issue of issues) console.error(issue);
    process.exitCode = 1;
  } else {
    console.log(args.length
      ? "Conto, prezzo e configurazione dei webhook verificati. Firme, OAuth e incassi restano da collaudare."
      : "Formato locale verificato. Nessuna richiesta a Stripe.");
  }
}
