import type { Pool } from "pg";
import type Stripe from "stripe";
import { invoiceIssuedAt } from "./invoice-issue-date";

interface LegacyInvoice {
  id: string;
  registration_id: string;
  customer_id: string | null;
  subscription_id: string | null;
}

export async function recoverInvoiceIssueDates(pool: Pool, retrieve: (id: string) => Promise<Stripe.Invoice>) {
  const { rows } = await pool.query<LegacyInvoice>(
    `SELECT invoice.id, invoice.registration_id, registration.customer_id, registration.subscription_id
     FROM pizzaos_restaurant_invoices invoice
     JOIN pizzaos_restaurant_onboarding registration ON registration.id=invoice.registration_id
     WHERE NOT (invoice.document ? 'issuedAt') ORDER BY invoice.id`
  );
  const report = { updated: 0, drafts: 0, concurrent: 0, failed: 0 };
  for (const row of rows) {
    try {
      const invoice = await retrieve(row.id);
      const customer = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
      const subscription = typeof invoice.subscription === "string" ? invoice.subscription : invoice.subscription?.id;
      if (invoice.id !== row.id || invoice.livemode || invoice.currency !== "eur"
        || !row.customer_id || customer !== row.customer_id || !row.subscription_id || subscription !== row.subscription_id
        || invoice.subscription_details?.metadata?.pizzaosRegistration !== row.registration_id) {
        report.failed++;
        continue;
      }

      const issuedAt = invoiceIssuedAt(invoice);
      if (issuedAt === null && invoice.status !== "draft") {
        report.failed++;
        continue;
      }
      const update = await pool.query(
        `UPDATE pizzaos_restaurant_invoices invoice
         SET document=invoice.document || jsonb_build_object('issuedAt', $3::text)
         FROM pizzaos_restaurant_onboarding registration
         WHERE invoice.id=$1 AND invoice.registration_id=$2 AND registration.id=invoice.registration_id
           AND registration.customer_id=$4 AND registration.subscription_id=$5 AND NOT (invoice.document ? 'issuedAt')`,
        [row.id, row.registration_id, issuedAt, row.customer_id, row.subscription_id]
      );
      if (update.rowCount !== 1) report.concurrent++;
      else if (issuedAt === null) report.drafts++;
      else report.updated++;
    } catch {
      report.failed++;
    }
  }
  return report;
}
