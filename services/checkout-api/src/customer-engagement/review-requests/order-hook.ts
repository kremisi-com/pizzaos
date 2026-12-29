import { marketingNoticeVersion } from "@pizzaos/domain";
import type { PoolClient } from "pg";
import type { OrderingState } from "../../ordering-contract";
import { RuntimeJobAdmissionError } from "../../jobs/admission";
import { EngagementConsentChangedError, type EngagementRepository } from "../repository";
import { createReviewRequestService, type ReviewRequestOptions } from "./service";

/** A repository bound to the authoritative order transaction; never opens another connection. */
function transactionRepository(connection: Pick<PoolClient, "query">): EngagementRepository {
  return {
    async read(kind, id, initial) {
      const result = await connection.query<{ document: typeof initial }>("SELECT document FROM customer_engagement_documents WHERE kind=$1 AND id=$2", [kind, id]);
      return result.rows[0]?.document ?? structuredClone(initial);
    },
    async list<T extends object>(kind: string) {
      const result = await connection.query<{ document: T }>("SELECT document FROM customer_engagement_documents WHERE kind=$1 ORDER BY id", [kind]);
      return result.rows.map(row => row.document);
    },
    async find<T extends object>(kind: string, filter: Record<string, string>) {
      const result = await connection.query<{ document: T }>("SELECT document FROM customer_engagement_documents WHERE kind=$1 AND document @> $2::jsonb ORDER BY id", [kind, JSON.stringify(filter)]);
      return result.rows.map(row => row.document);
    },
    async transact(kind, id, initial, work, guard) {
      if (guard?.customerId && guard.channel) {
        const preferenceId = JSON.stringify([guard.storeId, guard.customerId]);
        await connection.query("SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))", [`customer-engagement:preferences:${preferenceId}`]);
        const result = await connection.query<{ allowed: boolean }>("SELECT document->'version'=to_jsonb($2::integer) AND document#>'{preferences,email}'='true'::jsonb AS allowed FROM customer_engagement_documents WHERE kind='preferences' AND id=$1", [preferenceId, marketingNoticeVersion]);
        if (!result.rows[0]?.allowed) throw new EngagementConsentChangedError();
      }
      await connection.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`customer-engagement:${kind}:${id}`]);
      const result = await connection.query<{ document: typeof initial }>("SELECT document FROM customer_engagement_documents WHERE kind=$1 AND id=$2 FOR UPDATE", [kind, id]);
      const document = result.rows[0]?.document ?? structuredClone(initial);
      const output = await work(document);
      await connection.query("INSERT INTO customer_engagement_documents(kind,id,document) VALUES($1,$2,$3::jsonb) ON CONFLICT(kind,id) DO UPDATE SET document=EXCLUDED.document,updated_at=now()", [kind, id, JSON.stringify(document)]);
      return output;
    }
  };
}

/** Records only a first real completion, in the same commit as the canonical order. */
export function createReviewRequestOrderHook(options: { admit: ReviewRequestOptions["admit"]; admissionTimeoutMs?: number }) {
  return async (connection: Pick<PoolClient, "query">, context: { before: OrderingState; after: OrderingState; now: Date }): Promise<void> => {
    const selection = context.after.__context?.selection;
    if (selection?.kind === "promotions" && selection.operation === "save-coupon" && selection.birthday) {
      const preferenceId = JSON.stringify([selection.storeId, selection.customerId]);
      await connection.query("SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))", [`customer-engagement:preferences:${preferenceId}`]);
      const allowed = await connection.query(`SELECT 1 FROM customer_engagement_documents d
        WHERE d.kind='preferences' AND d.id=$1 AND d.document->'version'=to_jsonb($2::integer)
          AND d.document#>'{preferences,birthday}'=$3::jsonb
          AND (d.document#>>'{preferences,email}'='true' OR d.document#>>'{preferences,push}'='true')`,
        [preferenceId, marketingNoticeVersion, JSON.stringify({ consent: true, dayMonth: selection.birthday })]);
      if (!allowed.rowCount) throw new EngagementConsentChangedError();
    }
    if (selection?.kind === "promotions" && selection.operation === "automatic-coupon" && selection.customerId && selection.marketingChannel) {
      const preferenceId = JSON.stringify([selection.storeId, selection.customerId]);
      await connection.query("SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))", [`customer-engagement:preferences:${preferenceId}`]);
      const row = (await connection.query<{ document: { version: number; preferences?: { email?: boolean; push?: boolean; profiling?: boolean } } }>("SELECT document FROM customer_engagement_documents WHERE kind='preferences' AND id=$1", [preferenceId])).rows[0];
      if (row?.document.version !== marketingNoticeVersion || !row.document.preferences?.[selection.marketingChannel] || selection.profiling && !row.document.preferences.profiling) throw new EngagementConsentChangedError();
    }
    const orders = Object.values(context.after.orders).filter(order => !order.operator && !order.simulatedCard && order.status === "completed" && context.before.orders[order.id] && context.before.orders[order.id].status !== "completed")
      .sort((a, b) => JSON.stringify([a.storeId, a.customerId]).localeCompare(JSON.stringify([b.storeId, b.customerId])));
    if (!orders.length) return;
    // Same lock namespace used by configuration writes; disabling races are ordered at commit.
    for (const storeId of [...new Set(orders.map(order => order.storeId))].sort()) {
      await connection.query("SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))", [`customer-engagement:review-config:${storeId}`]);
      await connection.query("SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))", [`customer-engagement:automation-config:${storeId}`]);
    }
    const repository = transactionRepository(connection);
    const service = createReviewRequestService({ repository,
      directory: {
        async authorize() { throw new Error("Il hook non espone configurazioni amministrative."); },
        async customers() { return []; }, async customer() { return null; }, async store() { return { timeZone: "Europe/Rome" }; }
      },
      sender: { async available() { return false; }, async send() { return "rejected"; }, async reconcile() { return "uncertain"; } },
      now: () => context.now,
      async admit(storeId, requestId, at) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([options.admit(storeId, requestId, at), new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => reject(new RuntimeJobAdmissionError()), options.admissionTimeoutMs ?? 3000);
          })]);
        } catch { throw new RuntimeJobAdmissionError(); }
        finally { if (timer) clearTimeout(timer); }
      }
    });
    for (const order of orders) {
      const store = context.after.stores[order.storeId];
      if (!store) throw new Error("Sede autorevole assente durante il completamento.");
      const identity = await connection.query<{ name: string | null }>("SELECT name FROM users WHERE id::text=$1", [order.customerId]);
      if (!identity.rows.length) continue;
      const created = await service.completed({ orderId: order.id, storeId: order.storeId, customerId: order.customerId,
        customerName: identity.rows[0].name?.trim() ?? "", storeName: store.name,
        timeZone: store.timeZone ?? "Europe/Rome", completedAt: context.now.toISOString() });
      if (created) await connection.query("INSERT INTO realtime_revisions(scope_kind,scope_id,topic,value_hash) VALUES('store',$1,'promotions','customer-marketing') ON CONFLICT(scope_kind,scope_id,topic) DO UPDATE SET revision=realtime_revisions.revision+1,value_hash='customer-marketing'", [order.storeId]);
    }
  };
}
