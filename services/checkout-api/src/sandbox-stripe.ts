import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import Stripe from "stripe";
import type { OrderingPayments } from "./ordering-contract";
import { OrderingError } from "./ordering-error";
import { sandboxStripeConfig } from "./sandbox-stripe-config";
import { sandboxAccountParams } from "./sandbox-stripe-fixture";
import { splitStripeReference } from "./stripe-account-reference";
import { createStripeOrderingPayments } from "./stripe-payments";

const namespace = "sandbox-stripe-direct";
type Binding = { id: string; version: string; document: {
  platform: string; account?: string; started: number; status: "pending" | "ready";
} };

function invalid(): never {
  throw new OrderingError("invalid_input", "Conto o evento Stripe di prova non valido.");
}

function scope(platform: string, storeId: string) {
  return createHash("sha256").update(JSON.stringify([namespace, platform, storeId])).digest("hex");
}

export function createSandboxStripe(pool: Pool, env: Record<string, string | undefined>) {
  const config = sandboxStripeConfig(env);
  if (!config) return;
  const { platform, secret, webhook } = config;
  const stripe = new Stripe(secret, { httpClient: Stripe.createFetchHttpClient(), timeout: 3500, maxNetworkRetries: 0 });
  const provider = createStripeOrderingPayments(stripe);
  let verified = false;
  let verification: Promise<void> | undefined;
  function verifyPlatform() {
    verification ??= stripe.accounts.retrieve().then(account => {
      if (account.id !== platform) invalid();
      verified = true;
    }).catch(error => { verification = undefined; throw error; });
    return verification;
  }

  async function byAccount(account?: string): Promise<Binding> {
    if (!account || !/^acct_[a-zA-Z0-9]+$/.test(account) || account === platform) invalid();
    const result = await pool.query<Binding>(`SELECT id,version,document FROM ordering_entity_records
      WHERE namespace=$1 AND document->>'platform'=$2 AND document->>'account'=$3 LIMIT 2`,
    [namespace, platform, account]);
    if (result.rowCount !== 1) invalid();
    await verifyPlatform();
    return result.rows[0]!;
  }

  const payments: OrderingPayments = {
    async create(input) {
      if (input.wallet) invalid();
      const binding = await byAccount(input.stripeAccount);
      const order = await pool.query(`SELECT 1 FROM ordering_entity_records
        WHERE namespace='ordering-orders' AND id=$1 AND store_id=$2`, [input.orderId, binding.id]);
      if (order.rowCount !== 1) invalid();
      return provider.create(input);
    },
    async read(id) { await byAccount(splitStripeReference(id).account); return provider.read(id); },
    async cancel(id) { await byAccount(splitStripeReference(id).account); return provider.cancel(id); },
    async refund(input) { await byAccount(splitStripeReference(input.intentId).account); return provider.refund(input); },
    async readRefund(id) { await byAccount(splitStripeReference(id).account); return provider.readRefund(id); },
  };

  async function refresh(row: Binding, account: Stripe.Account) {
    if (account.id === platform || !/^acct_[a-zA-Z0-9]+$/.test(account.id)
      || account.metadata?.pizzaosSandbox !== scope(platform, row.id)
      || account.type !== "none" || !account.controller?.is_controller
      || account.controller.type !== "application" || account.controller.fees?.payer !== "account"
      || account.controller.losses?.payments !== "stripe" || account.controller.requirement_collection !== "stripe"
      || account.controller.stripe_dashboard?.type !== "none" || account.country !== "IT"
      || row.document.account && row.document.account !== account.id) invalid();
    const ready = account.charges_enabled && account.capabilities?.card_payments === "active";
    const document = { ...row.document, account: account.id, status: ready ? "ready" : "pending" };
    // A delayed provider response cannot replace a newer observation.
    const result = await pool.query(`UPDATE ordering_entity_records SET version=version+1, document=$4
      WHERE namespace=$1 AND id=$2 AND version=$3 AND document->>'platform'=$5`,
    [namespace, row.id, row.version, document, platform]);
    if (result.rowCount !== 1) throw new OrderingError("service_unavailable", "Aggiornamento del conto in corso.");
  }

  async function provision(storeId: string) {
    await verifyPlatform();
    await pool.query(`INSERT INTO ordering_entity_records(namespace,id,store_id,version,document)
      SELECT $1,id,id,1,$3 FROM ordering_entity_records WHERE namespace='ordering-stores' AND id=$2
      ON CONFLICT DO NOTHING`, [namespace, storeId, { platform, started: Math.floor(Date.now() / 1000), status: "pending" }]);
    const row = (await pool.query<Binding>(`SELECT id,version,document FROM ordering_entity_records
      WHERE namespace=$1 AND id=$2 AND document->>'platform'=$3`, [namespace, storeId, platform])).rows[0];
    if (!row) invalid();
    if (row.document.account) return refresh(row, await stripe.accounts.retrieve(row.document.account));
    const key = scope(platform, storeId);
    // A test account can predate the receipt, or creation may have lost its response.
    let match: Stripe.Account | undefined;
    for await (const candidate of stripe.accounts.list({ limit: 100 })) {
      if (candidate.metadata?.pizzaosSandbox !== key) continue;
      if (match) invalid();
      match = candidate;
    }
    if (match) return refresh(row, match);
    const age = Date.now() / 1000 - row.document.started;
    if (!Number.isFinite(age) || age < -60 || age >= 23 * 3600) invalid();
    const account = await stripe.accounts.create(sandboxAccountParams(key),
      { idempotencyKey: "sandbox-direct-v2-" + key });
    await refresh(row, account);
  }

  // A committed copy and a private invite stay usable for cash on provider failure.
  // Leave the pending receipt for recovery by store status or the next bootstrap.
  async function ensure(storeId?: string) {
    try {
      if (storeId) return await provision(storeId);
      const pending = await pool.query<{ id: string }>(`SELECT s.id FROM ordering_entity_records s
        LEFT JOIN ordering_entity_records b ON b.namespace=$1 AND b.id=s.id
        WHERE s.namespace='ordering-stores' AND (b.id IS NULL OR b.document->>'status'='pending')
        ORDER BY b.version NULLS FIRST, s.id LIMIT 3`, [namespace]);
      await Promise.allSettled(pending.rows.map(({ id }) => provision(id)));
    } catch { /* The payment path fails closed until an association is confirmed. */ }
  }

  return {
    payments, ensure,
    async available() { try { await verifyPlatform(); return true; } catch { return false; } },
    async accounts(sql: PoolClient | Pool, ids: string[], write: boolean) {
      if (!verified) return new Map<string, string>();
      const result = await sql.query<Binding>(`SELECT id,version,document FROM ordering_entity_records
        WHERE namespace=$1 AND id=ANY($2::text[]) AND document->>'platform'=$3
        AND document->>'status'='ready' ORDER BY id ${write ? "FOR SHARE" : ""}`, [namespace, ids, platform]);
      return new Map(result.rows.map(row => [row.id, row.document.account]));
    },
    async receive(body: Buffer, signature: string) {
      let event: Stripe.Event;
      try { event = stripe.webhooks.constructEvent(body, signature, webhook); } catch { invalid(); }
      if (event.livemode !== false || !event.account) invalid();
      const row = await byAccount(event.account);
      if (event.type === "account.updated") {
        await refresh(row, await stripe.accounts.retrieve(event.account));
      }
      return event;
    },
  };
}
