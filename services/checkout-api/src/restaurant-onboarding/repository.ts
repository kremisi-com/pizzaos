import type { Pool, PoolClient, QueryResultRow } from "pg";
import type { RestaurantConnectStatus, RestaurantInvoice, RestaurantRegistrationInput } from "@pizzaos/domain";
import type { RestaurantCommercial, RestaurantTrialPlan } from "@pizzaos/domain";
import type { BillingState } from "./billing-state";

export interface CommercialTerms extends RestaurantCommercial {
  prices: Record<RestaurantTrialPlan, number> & {complete?:number};
  privateOffer?: { terms:import("@pizzaos/domain").ProposalTerms; paidMonths:number; owner:string; registration:string };
  startedAt: string;
  initialPlan: RestaurantTrialPlan | "complete";
  awaitingVerification?: boolean;
}

export interface RegistrationRow extends QueryResultRow {
  id: string;
  owner_id: string;
  commercial?: CommercialTerms | null;
  owner_email: string;
  details: RestaurantRegistrationInput;
  store_id: string;
  provisioned: boolean;
  adopting_existing_store: boolean;
  customer_id: string | null;
  checkout_id: string | null;
  subscription_id: string | null;
  subscription_status: string | null;
  renews: boolean | null;
  period_ends_at: Date | null;
  first_failure_at: Date | null;
  billing_allowed_until: Date | null;
  delinquent_invoice_id: string | null;
  paid_initial: boolean;
  connect_account_id: string | null;
  connect_ready: boolean;
  connect_invitation?: { id: string; recipient: string; status: "uncertain" | "sent" | "failed" } | null;
  connect_status: RestaurantConnectStatus;
  oauth_state: string | null;
  oauth_expires_at: Date | null;
  published_at: Date | null;
}

export function billingState(row: RegistrationRow): BillingState {
  return {
    paidInitial: row.paid_initial, subscriptionStatus: row.subscription_status,
    renews: row.renews, periodEndsAt: row.period_ends_at, firstFailureAt: row.first_failure_at
  };
}

export async function inTransaction<T>(pool: Pool, action: (connection: PoolClient) => Promise<T>): Promise<T> {
  const connection = await pool.connect();
  let discard = false;
  const onError = () => { discard = true; };
  connection.on("error", onError);
  try {
    await connection.query("BEGIN");
    await connection.query("SET LOCAL transaction_timeout='20s'");
    const result = await action(connection);
    await connection.query("COMMIT");
    return result;
  } catch (error) {
    try { await connection.query("ROLLBACK"); } catch { discard = true; }
    throw error;
  } finally {
    connection.release(discard);
    if (!discard) connection.removeListener("error", onError);
  }
}

export async function registrationBy(
  connection: Pool | PoolClient,
  field: "id" | "owner_id" | "store_id" | "oauth_state" | "connect_account_id",
  value: string
): Promise<RegistrationRow | undefined> {
  return (await connection.query<RegistrationRow>(
    `SELECT * FROM pizzaos_restaurant_onboarding WHERE ${field}=$1${field === "owner_id" ? " AND commercial IS NULL AND NOT transferred" : ""}${"release" in connection ? " FOR UPDATE" : ""}`, [value]
  )).rows[0];
}

// Both callers hold the registration lock and have just persisted Stripe state.
export async function activateExistingStore(connection: PoolClient, id: string) {
  await connection.query(`UPDATE pizzaos_restaurant_onboarding SET published_at=now()
    WHERE id=$1 AND adopting_existing_store AND provisioned AND published_at IS NULL
      AND paid_initial AND subscription_status='active' AND first_failure_at IS NULL
      AND billing_allowed_until > now() AND connect_ready AND connect_account_id IS NOT NULL`, [id]);
}

export async function listInvoices(connection: Pool, registrationId?: string) {
  type StoredInvoice = Omit<RestaurantInvoice, "issuedAt"> & { issuedAt?: string | null };
  const { rows } = await connection.query<{ registration_id: string; document: StoredInvoice }>(
    `SELECT registration_id,document FROM pizzaos_restaurant_invoices
     WHERE ($1::text IS NULL OR registration_id=$1) ORDER BY document->>'createdAt' DESC,id`, [registrationId ?? null]
  );
  return rows.map(({ registration_id, document }) => ({
    registration_id, document: { ...document, issuedAt: document.issuedAt ?? null }
  }));
}
