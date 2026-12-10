import { randomUUID } from "node:crypto";
import { TIP_RECIPIENTS, tipAllocation, type DeliveryTip, type IndividualActor, type TipLedgerFilters, type TipPayment,
  type TipRecipient, type TipSelection, type TipView } from "@pizzaos/domain";
import type { Pool, PoolClient } from "pg";
import { admitRuntimeJobBatch } from "../jobs/admission";
import type { DurableAdmission, JobOutcome } from "../jobs/contract";
import { OrderingError } from "../ordering-service";
import { acquireOrderingResources } from "../entity-ordering-storage/resources";
import { authorizeTipLedger, currentTip, ledgerTip, lockTipOrder, publicTip, tipConflict, tipLedger, tipMissing,
  tipOrder, tipUnavailable, writeTip, type TipOrder, type TipRow } from "./repository";

export interface TipIntent {
  id: string;
  tipId: string;
  amountCents: number;
  currency: string;
  status: "action" | "processing" | "paid" | "cancelled";
  adjustment: DeliveryTip["adjustment"];
  clientSecret?: string;
  authenticationRequired?: boolean;
}

export interface TipProvider {
  ready(account: string): Promise<boolean>;
  create(input: { account: string; tipId: string; amountCents: number }): Promise<TipIntent>;
  read(account: string, id: string): Promise<TipIntent>;
  cancel(account: string, id: string): Promise<TipIntent>;
}
export type DeliveryTipService = ReturnType<typeof createDeliveryTipService>;
const createWindowMs = 23 * 60 * 60 * 1000;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isTipId = (value: unknown): value is string => typeof value === "string" && uuidPattern.test(value);

function recipients(order: TipOrder, enabled: boolean): TipRecipient[] {
  return !enabled || !order.delivered ? [] : order.rider_id && order.rider_name ? [...TIP_RECIPIENTS] : ["store"];
}

type Reconciled = { row: TipRow; clientSecret?: string; authenticationRequired?: boolean };

export function createDeliveryTipService({ pool, provider, accounts, admission, superadminEmails, now = () => new Date() }: {
  pool: Pool; provider: TipProvider;
  accounts: ReadonlyMap<string, string> | ((storeId: string, connection?: PoolClient, reserve?: boolean) => Promise<string | null>);
  admission: DurableAdmission; superadminEmails: string[]; now?: () => Date;
}) {
  const superadmins = new Set(superadminEmails.map(email => email.trim().toLowerCase()));
  const superadmin = (actor: IndividualActor) => superadmins.has(actor.email.trim().toLowerCase());

  const accountFor = (storeId: string, connection?: PoolClient) => typeof accounts === "function"
    ? accounts(storeId, connection, Boolean(connection)) : accounts.get(storeId);

  async function readyFor(order: TipOrder): Promise<string | null> {
    if (!order.delivered) return null;
    const account = await accountFor(order.store_id);
    return account && await provider.ready(account) ? account : null;
  }

  async function locate(actor: IndividualActor, orderId: string) {
    const order = await tipOrder(pool, actor, orderId);
    return { order, row: await currentTip(pool, orderId) };
  }

  const byId = async (id: string) => (await pool.query<TipRow>("SELECT * FROM delivery_tips WHERE id=$1", [id])).rows[0];

  async function result(order: TipOrder, reconciliation?: Reconciled): Promise<TipPayment> {
    const row = reconciliation?.row;
    const active = row && row.phase !== "cancelled" ? row : undefined;
    const enabled = active ? await accountFor(order.store_id) === active.stripe_account : Boolean(await readyFor(order));
    return {
      view: { recipients: recipients(order, enabled), tip: active ? publicTip(active) : null },
      ...(active?.phase === "action" && reconciliation?.clientSecret && enabled
        ? { payment: { stripeAccount: active.stripe_account, clientSecret: reconciliation.clientSecret,
          ...(reconciliation.authenticationRequired ? { authenticationRequired: true } : {}) } } : {})
    };
  }

  /** Read the provider again after a competing write. A previous read cannot overwrite its result. */
  async function reconcile(row: TipRow, cancel = false): Promise<Reconciled> {
    for (let attempt = 0; attempt < 4; attempt++) {
      if (row.phase === "cancelled") return { row };
      if (cancel && row.phase === "paid") return { row };

      const id = row.intent_id;
      const expiredUnpublished = !id && now().getTime() - row.created_at.getTime() >= createWindowMs;
      if (!id && expiredUnpublished) {
        const closed = await pool.query<TipRow>(`UPDATE delivery_tips SET phase='cancelled',revision=revision+1,provider_revision=provider_revision+1
          WHERE id=$1 AND provider_revision=$2 AND phase='pending' AND intent_id IS NULL RETURNING *`, [row.id, row.provider_revision]);
        if (closed.rows[0]) return { row: closed.rows[0] };
      } else {
        // Recover an intent created before a lost response before asking Stripe to cancel it.
        if (cancel && !id) {
          row = (await reconcile(row)).row;
          continue;
        }
        const stripe = id ? (cancel ? await provider.cancel(row.stripe_account, id) : await provider.read(row.stripe_account, id))
          : await provider.create({ account: row.stripe_account, tipId: row.id, amountCents: row.amount_cents });
        if (stripe.tipId !== row.id || stripe.currency !== "eur" || stripe.amountCents !== row.amount_cents || (id && stripe.id !== id)) {
          throw tipUnavailable();
        }
        // Once paid, an adjustment is the only financial change a later provider read may apply.
        if (row.phase === "paid" && stripe.status !== "paid") throw tipUnavailable();
        const updated = await pool.query<TipRow>(`UPDATE delivery_tips SET intent_id=$3,phase=$4,adjustment=$5,
          paid_at=CASE WHEN $4='paid' THEN COALESCE(paid_at,$6) ELSE NULL END,
          provider_revision=provider_revision+1,
          revision=revision+CASE WHEN (intent_id,phase,adjustment) IS DISTINCT FROM ($3,$4,$5) THEN 1 ELSE 0 END
          WHERE id=$1 AND provider_revision=$2 AND phase<>'cancelled' RETURNING *`,
        [row.id, row.provider_revision, stripe.id, stripe.status, stripe.adjustment, now()]);
        if (updated.rows[0]) return { row: updated.rows[0], clientSecret: stripe.clientSecret, authenticationRequired: stripe.authenticationRequired };
      }
      const current = await byId(row.id);
      if (!current) throw tipMissing();
      row = current;
    }
    throw tipConflict();
  }

  return {
    async read(actor: IndividualActor, orderId: string): Promise<TipView> {
      const { order, row } = await locate(actor, orderId);
      return (await result(order, row ? { row } : undefined)).view;
    },

    async start(actor: IndividualActor, orderId: string, selection: TipSelection): Promise<TipPayment> {
      const allocation = tipAllocation(selection.amountCents, selection.recipient);
      if (!allocation) throw new OrderingError("invalid_input", "Scegli un importo e un destinatario validi.");
      const initial = await locate(actor, orderId);
      if (initial.row) return result(initial.order, initial.row.phase === "paid" ? { row: initial.row } : await reconcile(initial.row));
      const account = await readyFor(initial.order);
      if (!account || !recipients(initial.order, true).includes(selection.recipient)) {
        throw new OrderingError("invalid_transition", "Destinatario della mancia non disponibile.");
      }
      const reserved = await writeTip(pool, async connection => {
        await lockTipOrder(connection, orderId);
        const order = await tipOrder(connection, actor, orderId);
        const existing = await currentTip(connection, orderId);
        if (existing) return { order, row: existing };
        if (order.store_id !== initial.order.store_id || !recipients(order, true).includes(selection.recipient)
          || await accountFor(order.store_id, connection) !== account) throw tipConflict();
        const id = randomUUID();
        const { rows } = await connection.query<TipRow>(`INSERT INTO delivery_tips
          (id,order_id,store_id,stripe_account,recipient,amount_cents,rider_cents,store_cents,rider_id,rider_name,phase,created_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending',$11) RETURNING *`,
        [id, orderId, order.store_id, account, selection.recipient, selection.amountCents, allocation.riderCents,
          allocation.storeCents, allocation.riderCents > 0 ? order.rider_id : null, allocation.riderCents > 0 ? order.rider_name : null, now()]);
        await admitRuntimeJobBatch(connection, [{ kind: "delivery-tip", key: `delivery-tip:${id}`, entityId: id,
          dueAt: new Date(now().getTime() + 60_000).toISOString(), fingerprint: id }], { admission, now });
        return { order, row: rows[0] };
      });
      return result(reserved.order, reserved.row.phase === "paid" ? { row: reserved.row } : await reconcile(reserved.row));
    },

    async reconcile(actor: IndividualActor, orderId: string): Promise<TipPayment> {
      const { order, row } = await locate(actor, orderId);
      return result(order, row ? await reconcile(row) : undefined);
    },

    async cancel(actor: IndividualActor, orderId: string, tipId: string): Promise<TipPayment> {
      const order = await tipOrder(pool, actor, orderId);
      const row = await byId(tipId);
      if (!row || row.order_id !== orderId) throw tipMissing();
      if (row.phase === "cancelled") {
        const current = await currentTip(pool, orderId);
        return result(order, current ? { row: current } : undefined);
      }
      return result(order, await reconcile(row, true));
    },

    async providerEvent(account: string, intentId: string, referencedTipId?: string): Promise<void> {
      // Merchant-managed metadata is not proof of which intent PizzaOS created.
      const row = (await pool.query<TipRow>("SELECT * FROM delivery_tips WHERE stripe_account=$1 AND intent_id=$2", [account, intentId])).rows[0];
      if (row && (!referencedTipId || row.id === referencedTipId)) await reconcile(row);
    },

    async reconcileJob(id: string, attempts: number): Promise<JobOutcome> {
      const row = await byId(id);
      if (!row || row.phase === "cancelled" || row.phase === "paid") return { status: "done" };
      const { row: current } = await reconcile(row);
      if (current.phase === "paid" || current.phase === "cancelled"
        || (current.phase === "action" && now().getTime() - current.created_at.getTime() >= 24 * 60 * 60_000)) return { status: "done" };
      const delay = Math.min(6 * 60 * 60_000, 60_000 * (2 ** Math.min(attempts, 9)));
      return { status: "wait", nextAttemptAt: new Date(now().getTime() + delay).toISOString() };
    },

    async list(actor: IndividualActor, storeId: string, filters: TipLedgerFilters) {
      await authorizeTipLedger(pool, actor, storeId, superadmin(actor));
      return { enabled: Boolean(await accountFor(storeId)), ...await tipLedger(pool, storeId, filters) };
    },

    async ledgerEntry(actor: IndividualActor, storeId: string, tipId: string) {
      await authorizeTipLedger(pool, actor, storeId, superadmin(actor));
      const row = await byId(tipId);
      if (!row || row.store_id !== storeId || row.phase !== "paid") throw tipMissing();
      return ledgerTip(row);
    },

    async settle(actor: IndividualActor, storeId: string, tipId: string, revision: number) {
      return writeTip(pool, async connection => {
        await acquireOrderingResources(connection, [{ ref: { namespace: "ordering-access", id: storeId }, mode: "shared" }]);
        await authorizeTipLedger(connection, actor, storeId, superadmin(actor));
        const { rows } = await connection.query<TipRow>("SELECT * FROM delivery_tips WHERE id=$1 AND store_id=$2 FOR UPDATE", [tipId, storeId]);
        const row = rows[0];
        if (!row || row.phase !== "paid") throw tipMissing();
        if (row.settled_at) return ledgerTip(row);
        if (row.revision !== revision) throw tipConflict();
        if (row.adjustment || !row.rider_cents) throw new OrderingError("invalid_transition", "Questa mancia non è liquidabile.");
        const updated = await connection.query<TipRow>(`UPDATE delivery_tips SET settled_at=$2,settled_by=$3,revision=revision+1
          WHERE id=$1 RETURNING *`, [tipId, now(), actor.id]);
        return ledgerTip(updated.rows[0]);
      });
    }
  };
}
