import { marketingNoticeVersion } from "@pizzaos/domain";
import { isDeepStrictEqual } from "node:util";
import type { PoolClient } from "pg";
import { readOrdering } from "../ordering-read";
import type { OrderingRepository } from "../ordering-contract";
import type { OrderingRepositoryHooks } from "../postgres-repository";
import { orderingSelectionError } from "../ordering-selection";
import { OrderingError } from "../ordering-error";
import { grantMonthlyStoreOffer } from "../store-promotions";
import { automaticCouponIn } from "./customer-coupons";
import { automaticCouponMessage } from "./automatic-coupon-message";
import {
  monthlyAwardId, monthlyAwardKind, monthlyConfigurationKind,
  type CustomerOfMonthGateway, type MonthlyAwardDocument, type MonthlyCandidate, type MonthlyConfigurationDocument, type MonthlyPeriod
} from "./customer-of-month-model";

type Connection = Pick<PoolClient, "query">;

async function rank(connection: Connection, storeId: string, period: MonthlyPeriod): Promise<MonthlyCandidate[]> {
  const { rows } = await connection.query<{
    customer_id: string; points: string; orders: string; reached_at: string; email: boolean; push: boolean;
  }>(`
    WITH points AS (
      SELECT movement.customer_id,
        SUM((movement.document->'value'->>'points')::numeric) AS points,
        MAX((movement.document->'value'->>'createdAt') COLLATE "C") AS reached_at
      FROM ordering_entity_records movement
      JOIN customer_engagement_documents consent ON consent.kind='preferences'
        AND consent.document->>'storeId'=$1 AND consent.document->>'customerId'=movement.customer_id
        AND consent.document->'version'=to_jsonb($4::integer)
        AND consent.document#>'{preferences,profiling}'='true'::jsonb
      WHERE movement.namespace='ordering-promotions-movements' AND movement.store_id=$1
        AND movement.document->'value'->>'kind'='earn' AND movement.document->'value'->>'status'='posted'
        AND (movement.document->'value'->>'points')::numeric > 0
        AND (movement.document->'value'->>'createdAt') COLLATE "C" >= $2
        AND (movement.document->'value'->>'createdAt') COLLATE "C" < $3
      GROUP BY movement.customer_id
    ), orders AS (
      SELECT target.customer_id, COUNT(*) AS count
      FROM ordering_entity_records entry
      JOIN ordering_entity_order_index target ON target.id=entry.order_id AND target.store_id=$1
      JOIN points ON points.customer_id=target.customer_id
      WHERE entry.namespace='ordering-analytics-entries' AND entry.store_id=$1 AND target.status='completed'
        AND entry.document->'value'->>'status'='completed'
        AND (entry.document->'value'->>'occurredAt') COLLATE "C" >= $2
        AND (entry.document->'value'->>'occurredAt') COLLATE "C" < $3
      GROUP BY target.customer_id
    )
    SELECT points.customer_id, points.points, COALESCE(orders.count,0) AS orders, points.reached_at,
      (preferences.document#>>'{preferences,email}'='true') IS TRUE AS email,
      (preferences.document#>>'{preferences,push}'='true') IS TRUE AS push
    FROM points
    JOIN users ON users.id::text=points.customer_id
    JOIN customer_engagement_documents preferences ON preferences.kind='preferences'
      AND preferences.document->>'storeId'=$1 AND preferences.document->>'customerId'=points.customer_id
    LEFT JOIN orders ON orders.customer_id=points.customer_id
    WHERE preferences.document#>>'{preferences,email}'='true' OR preferences.document#>>'{preferences,push}'='true'
    ORDER BY points.points DESC, COALESCE(orders.count,0) DESC, points.reached_at ASC, points.customer_id COLLATE "C" ASC
  `, [storeId, period.from, period.until, marketingNoticeVersion]);
  return rows.map(row => ({ customerId: row.customer_id, points: Number(row.points), orders: Number(row.orders),
    reachedAt: row.reached_at, email: row.email, push: row.push }));
}

export function createCustomerOfMonthOrderingHooks(): Required<Pick<OrderingRepositoryHooks, "enrichContext" | "beforeCommit">> {
  return {
    async enrichContext(connection, state, context) {
      const { selection } = context;
      if (selection.kind !== "customer-of-month") return;
      if (!state.stores[selection.storeId]) throw new OrderingError("not_found", "Sede non trovata.");
      const { storeId } = selection;
      if (selection.operation === "award") {
        const { period } = selection;
        const id = monthlyAwardId(storeId, period.month);
        await connection.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`customer-engagement:${monthlyAwardKind}:${id}`]);
        const receipt = await connection.query("SELECT 1 FROM customer_engagement_documents WHERE kind=$1 AND id=$2", [monthlyAwardKind, id]);
        if (receipt.rows.length) { context.monthlyAward = { complete: true, candidates: [] }; return; }
        await connection.query("SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))", [`customer-engagement:${monthlyConfigurationKind}:${storeId}`]);
        const { rows: [current] } = await connection.query<{ document: MonthlyConfigurationDocument }>(
          "SELECT document FROM customer_engagement_documents WHERE kind=$1 AND id=$2", [monthlyConfigurationKind, storeId]);
        if (!current?.document.configuration.enabled || current.document.generation !== period.generation
          || !isDeepStrictEqual(current.document.configuration, period.configuration)) {
          throw new OrderingError("revision_conflict", "La configurazione del Cliente del mese è cambiata.");
        }
        if (selection.customerId) {
          const preferenceId = JSON.stringify([storeId, selection.customerId]);
          await connection.query("SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))", [`customer-engagement:preferences:${preferenceId}`]);
        }
      }
      context.monthlyAward = { complete: false, candidates: await rank(connection, storeId, selection.period) };
    },
    async beforeCommit(connection, { after }) {
      const result = after.__context?.monthlyAward?.result;
      if (!result) return;
      await connection.query("INSERT INTO customer_engagement_documents(kind,id,document) VALUES($1,$2,$3::jsonb)",
        [monthlyAwardKind, result.id, JSON.stringify(result)]);
      await connection.query(`INSERT INTO realtime_revisions(scope_kind,scope_id,topic,value_hash)
        VALUES('store',$1,'promotions','customer-of-month')
        ON CONFLICT(scope_kind,scope_id,topic) DO UPDATE SET revision=realtime_revisions.revision+1,value_hash=EXCLUDED.value_hash`, [result.storeId]);
      if (result.customerId) await connection.query(`INSERT INTO realtime_revisions(scope_kind,scope_id,topic,value_hash)
        VALUES('customer',$1,'wallet','customer-of-month')
        ON CONFLICT(scope_kind,scope_id,topic) DO UPDATE SET revision=realtime_revisions.revision+1,value_hash=EXCLUDED.value_hash`, [result.customerId]);
    }
  };
}

export function createCustomerOfMonthGateway(repository: OrderingRepository): CustomerOfMonthGateway {
  return {
    async candidates(storeId, period) {
      return readOrdering(repository, state => {
        const monthly = state.__context?.monthlyAward;
        if (!monthly) throw orderingSelectionError();
        return monthly.candidates;
      }, { kind: "customer-of-month", operation: "rank", storeId, period });
    },
    async award({ storeId, period, candidates, winner, at, timeZone }) {
      const { month, configuration } = period;
      const id = monthlyAwardId(storeId, month);
      const startsAt = at.toISOString();
      await repository.transact((state, context) => {
        const monthly = context?.monthlyAward;
        if (!monthly) throw orderingSelectionError();
        if (monthly.complete) return;
        if ((state.stores[storeId]?.timeZone ?? "Europe/Rome") !== timeZone
          || !isDeepStrictEqual(monthly.candidates, candidates) || winner && !winner.candidate[winner.channel]) {
          throw new OrderingError("revision_conflict", "La classifica o i consensi sono cambiati.");
        }
        const result: MonthlyAwardDocument = {
          id, storeId, month, status: "no_eligible_customer", customerId: null, points: null, notification: null, delivery: null
        };
        monthly.result = result;
        if (!winner) return;
        const reward = configuration.reward;
        if (!reward) throw orderingSelectionError();
        const { customerId, points } = winner.candidate;
        const expiration = new Date(at.getTime() + configuration.validityDays * 86400000);
        if (!Number.isFinite(expiration.getTime())) { result.status = "invalid_reward"; return; }
        const endsAt = expiration.toISOString();
        let body: string;
        if (reward.kind === "coupon") {
          const coupon = automaticCouponIn(state, { storeId, couponId: reward.templateId, customerId, requestId: id, startsAt, endsAt });
          if (!coupon) { result.status = "invalid_reward"; return; }
          body = automaticCouponMessage(coupon, timeZone);
        } else {
          const offer = grantMonthlyStoreOffer(state, { storeId, templateId: reward.templateId, customerId, awardId: id, startsAt, endsAt });
          if (!offer) { result.status = "invalid_reward"; return; }
          body = `${offer.title}. Apri Fedeltà e vantaggi nel tuo profilo per usare il premio.`;
        }
        Object.assign(result, { status: "awarded", customerId, points, notification: "pending",
          delivery: { title: configuration.title, body: `${configuration.body}\n\n${body}`, expiresAt: endsAt, attempted: [], key: null, claimUntil: null } });
      }, { kind: "customer-of-month", operation: "award", storeId, period, at: startsAt, customerId: winner?.candidate.customerId });
    }
  };
}
