import { Pool } from "pg";
import Stripe from "stripe";
import { recoverInvoiceIssueDates } from "./restaurant-onboarding/recover-invoice-issue-dates";

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  const stripeKey = process.env.STRIPE_SECRET_KEY;
  const database = databaseUrl ? new URL(databaseUrl) : undefined;
  if (process.argv.length !== 2 || process.env.PIZZAOS_ENVIRONMENT !== "test" || !stripeKey?.startsWith("sk_test_")
    || !database || !["postgres:", "postgresql:"].includes(database.protocol) || database.pathname !== "/pizzaos_test") {
    throw new Error("Configurazione del recupero non valida.");
  }

  const pool = new Pool({ connectionString: database.toString(), max: 1, connectionTimeoutMillis: 10000, statement_timeout: 10000 });
  try {
    const stripe = new Stripe(stripeKey, { timeout: 10000, maxNetworkRetries: 2 });
    const report = await recoverInvoiceIssueDates(pool, id => stripe.invoices.retrieve(id));
    process.stdout.write(`${JSON.stringify(report)}\n`);
    if (report.failed || report.concurrent) process.exitCode = 2;
  } finally { await pool.end(); }
}

main().catch(() => {
  process.stderr.write("Recupero non completato. Verifica PIZZAOS_ENVIRONMENT=test, il database pizzaos_test e la chiave Stripe test.\n");
  process.exitCode = 1;
});
