import { Pool } from "pg";
import Stripe from "stripe";
import { createPostgresOrderingRepository } from "./postgres-repository";
import { createOrderingService } from "./ordering-service";
import { createStripeOrderingPayments } from "./stripe-payments";
import { createGroupOrderingService } from "./group/group-service";
import type { OrderingPayments } from "./ordering-contract";

/** Explicit development maintenance; never erase the canonical economic ledger. */
async function main(): Promise<void> {
  const flags = process.argv.slice(2);
  if (flags.some(flag => flag !== "--apply")) throw new Error("Usa soltanto --apply; senza flag viene eseguita un’anteprima.");
  const environment = process.env.PIZZAOS_ENVIRONMENT;
  if (environment !== "test") throw new Error("La bonifica è consentita soltanto con PIZZAOS_ENVIRONMENT=test.");
  const databaseUrl = process.env.DATABASE_URL;
  const stripeKey = process.env.STRIPE_SECRET_KEY;
  if (!databaseUrl) throw new Error("DATABASE_URL obbligatoria.");
  if (new URL(databaseUrl).pathname !== "/pizzaos_test") throw new Error("La bonifica richiede il database pizzaos_test.");
  if (stripeKey && !stripeKey.startsWith("sk_test_")) throw new Error("La bonifica richiede una chiave Stripe test.");
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    const repository = createPostgresOrderingRepository(pool);
    const unavailable = async (): Promise<never> => { throw new Error("Configura Stripe test prima di elaborare pagamenti o rimborsi."); };
    const payments: OrderingPayments = stripeKey ? createStripeOrderingPayments(new Stripe(stripeKey))
      : { create: unavailable, read: unavailable, cancel: unavailable, refund: unavailable, readRefund: unavailable };
    const ordering = createOrderingService({ repository, payments, superadminEmails: [] });
    const groups = createGroupOrderingService({ repository, payments, ordering });
    const report = await groups.cleanupDevelopment({ environment, apply: flags.includes("--apply"), unpaidOnly: !stripeKey });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (report.applied && report.groups.some(group => group.outcome === "blocked" || group.refunds.pending > 0 || group.refunds.failed > 0)) process.exitCode = 2;
  } finally { await pool.end(); }
}

main().catch(() => {
  process.stderr.write("Bonifica non completata. Verifica configurazione test, connessione e tentativi pendenti.\n");
  process.exitCode = 1;
});
