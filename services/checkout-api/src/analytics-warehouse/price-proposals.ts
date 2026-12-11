import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { DraftPilotAnalyticsPriceProposal, IndividualActor, MenuDraft, PilotAnalyticsOverview, PilotAnalyticsPriceProposal } from "@pizzaos/domain";
import type { Pool, PoolClient } from "pg";
import { PilotAnalyticsError } from "../analytics/error";
import type { OrderingService } from "../ordering-contract";
import { OrderingError } from "../ordering-error";
import type { OrderingSelection } from "../ordering-selection";

interface ProposalRow {
  id: string; store_id: string; product_id: string; product_name: string; menu_id: string; path: string[];
  expected_cents: number; proposed_cents: number; reason: string; status: PilotAnalyticsPriceProposal["status"]; expires_at: Date;
}
interface PriceConfirmation { id: string; storeId: string; actorId: string }
const confirmation = new AsyncLocalStorage<PriceConfirmation>();
const freshnessMs = 15 * 60_000;
const reviewWindowMs = 30 * 60_000;

function publicProposal(row: ProposalRow): PilotAnalyticsPriceProposal {
  return { id: row.id, productId: row.product_id, productName: row.product_name, currentPriceCents: row.expected_cents,
    proposedPriceCents: row.proposed_cents, reason: row.reason, status: row.status };
}
function itemPrice(menu: MenuDraft, productId: string) {
  const sources = [
    { items: menu.pizzaCatalog?.tastes, path: ["pizzaCatalog", "tastes"] },
    { items: menu.pizzaCatalog?.formulas, path: ["pizzaCatalog", "formulas"] },
    { items: menu.products, path: ["products"] }
  ];
  for (const { items, path } of sources) {
    const item = items?.find(candidate => candidate.id === productId);
    if (item) return { item, path: [...path, item.id, "priceCents"] };
  }
}

function stale(): never {
  throw new PilotAnalyticsError("service_unavailable", "Aggiorna i dati prima di confermare la proposta.");
}
function conflict(): never {
  throw new PilotAnalyticsError("revision_conflict", "La proposta non è più applicabile. Rileggi il listino.");
}

/** Runs only under the trusted adapter context, after the canonical menu validation. */
export async function recordAnalyticsPriceConfirmation(connection: PoolClient, selection?: OrderingSelection): Promise<void> {
  const intent = confirmation.getStore();
  if (!intent || selection?.kind !== "store" || selection.operation !== "update-published"
    || selection.storeId !== intent.storeId || selection.actorId !== intent.actorId) return;
  const result = await connection.query(`
    UPDATE analytics_price_proposals SET status='applied',resolved_at=clock_timestamp(),resolved_by=$3
    WHERE id=$1 AND store_id=$2 AND status='pending' AND expires_at > clock_timestamp()
      AND source_epoch=(SELECT epoch FROM warehouse_source_state WHERE id=1)`,
  [intent.id, intent.storeId, intent.actorId]);
  if (result.rowCount !== 1) conflict();
}

export function createPriceProposalService(pool: Pool, menu: OrderingService["menu"],
  authorize: (actor: IndividualActor | null, storeId: string) => Promise<unknown>, now: () => Date) {
  const get = async (storeId: string, id: string) =>
    (await pool.query<ProposalRow>("SELECT * FROM analytics_price_proposals WHERE store_id=$1 AND id=$2 AND source_epoch=(SELECT epoch FROM warehouse_source_state WHERE id=1)", [storeId, id])).rows[0];
  return {
    async list(storeId: string) {
      const result = await pool.query<ProposalRow>(`SELECT * FROM analytics_price_proposals
        WHERE store_id=$1 AND source_epoch=(SELECT epoch FROM warehouse_source_state WHERE id=1) AND created_at >= $2::timestamptz - interval '7 days'
        ORDER BY created_at DESC,id LIMIT 30`, [storeId, now()]);
      return result.rows.map(row => publicProposal(row.status === "pending" && row.expires_at <= now()
        ? { ...row, status: "conflict" } : row));
    },
    async draft(actor: IndividualActor | null, storeId: string, input: DraftPilotAnalyticsPriceProposal, evidence: PilotAnalyticsOverview, epoch: string) {
      await authorize(actor, storeId);
      if (!actor || !menu?.updatePublished) stale();
      if (!input.productId || input.productId.length > 200 || !Number.isInteger(input.proposedPriceCents)
        || input.proposedPriceCents < 1 || input.proposedPriceCents > 2_147_483_647) {
        throw new PilotAnalyticsError("invalid_input", "Controlla prodotto e prezzo proposto.");
      }
      const updatedAt = evidence.updatedAt;
      if (evidence.status !== "current" || !updatedAt || now().getTime() - Date.parse(updatedAt) > freshnessMs) stale();
      const observed = evidence.products.find(product => product.productId === input.productId && product.storeId === storeId);
      if (!observed?.quantity) throw new PilotAnalyticsError("invalid_input", "Servono vendite osservate per preparare questo scenario.");
      const { published } = await menu.workspace(actor, storeId);
      const source = itemPrice(published, input.productId);
      if (!source?.item.available || source.item.priceCents === input.proposedPriceCents) {
        throw new PilotAnalyticsError("invalid_input", "Seleziona un prodotto disponibile e un prezzo diverso da quello attuale.");
      }
      const start = evidence.coverageFrom && evidence.coverageFrom > evidence.fromDate ? evidence.coverageFrom : evidence.fromDate;
      const reason = `${observed.quantity} unità acquistate dal ${start} al ${evidence.throughDate}. Lo scenario confronta i prezzi a parità di quantità venduta.`;
      const instant = now();
      const scope = [storeId, published.id, input.productId, source.item.priceCents, input.proposedPriceCents];
      const connection = await pool.connect();
      try {
        await connection.query("BEGIN");
        await connection.query(`UPDATE analytics_price_proposals SET status='conflict',resolved_at=$6
          WHERE store_id=$1 AND menu_id=$2 AND product_id=$3 AND expected_cents=$4 AND proposed_cents=$5
            AND status='pending' AND expires_at <= $6 AND source_epoch=$7::uuid`, [...scope, instant, epoch]);
        const saved = await connection.query<ProposalRow>(`INSERT INTO analytics_price_proposals
          (id,store_id,menu_id,product_id,expected_cents,proposed_cents,actor_id,product_name,path,reason,source_observed_at,created_at,expires_at,source_epoch,status)
          SELECT $6,$1,$2,$3,$4,$5,$7,$8,$9,$10,$11,$12,$13,epoch,'pending' FROM warehouse_source_state WHERE id=1 AND epoch=$14::uuid
          ON CONFLICT (store_id,source_epoch,menu_id,product_id,expected_cents,proposed_cents) WHERE status='pending'
          DO UPDATE SET id=analytics_price_proposals.id RETURNING *`,
        [...scope, randomUUID(), actor.id, source.item.name, source.path, reason, updatedAt, instant, new Date(instant.getTime() + reviewWindowMs), epoch]);
        if (!saved.rows[0]) conflict();
        await connection.query("COMMIT");
        return publicProposal(saved.rows[0]);
      } catch (error) {
        await connection.query("ROLLBACK");
        throw error;
      } finally { connection.release(); }
    },
    async confirm(actor: IndividualActor | null, storeId: string, id: string, verifyFreshness: () => Promise<boolean>) {
      await authorize(actor, storeId);
      if (!actor || !menu?.updatePublished) stale();
      const proposal = await get(storeId, id);
      if (!proposal) throw new PilotAnalyticsError("not_found", "Proposta non trovata.");
      if (proposal.status === "applied") return;
      if (proposal.status === "conflict" || proposal.expires_at <= now()) conflict();
      if (!await verifyFreshness()) stale();
      try {
        const mutate = menu.updatePublished.bind(menu);
        await confirmation.run({ id, storeId, actorId: actor.id }, () => mutate(actor, storeId, {
          menuId: proposal.menu_id,
          changes: [{ path: proposal.path, expected: proposal.expected_cents, value: proposal.proposed_cents }]
        }));
      } catch (error) {
        if ((await get(storeId, id))?.status === "applied") return;
        if ((error instanceof OrderingError && ["revision_conflict", "invalid_input", "not_found"].includes(error.code))
          || (error instanceof PilotAnalyticsError && error.code === "revision_conflict")) {
          await pool.query(`UPDATE analytics_price_proposals SET status='conflict',resolved_at=clock_timestamp(),resolved_by=$3
            WHERE store_id=$1 AND id=$2 AND status='pending'`, [storeId, id, actor.id]);
          if ((await get(storeId, id))?.status === "applied") return;
        }
        throw error;
      }
    }
  };
}
