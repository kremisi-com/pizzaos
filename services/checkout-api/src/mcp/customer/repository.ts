import { randomUUID } from "node:crypto";
import type { AssistedCartPreview } from "@pizzaos/domain";
import type { Pool } from "pg";
import { OrderingError } from "../../ordering-error";
import type { PrepareAssistedCart } from "./contract";

type Summary = Omit<AssistedCartPreview, "id" | "expiresAt">;

export const assistedCartSchemaSql = `
CREATE TABLE IF NOT EXISTS pizzaos_assisted_carts (
  id uuid PRIMARY KEY,
  customer_id text NOT NULL,
  store_id text NOT NULL,
  request_id uuid NOT NULL,
  input jsonb NOT NULL,
  summary jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  UNIQUE (customer_id, request_id)
);
CREATE INDEX IF NOT EXISTS pizzaos_assisted_carts_expiry ON pizzaos_assisted_carts(expires_at);
`;

interface StoredCart {
  id: string;
  summary: Summary;
  expires_at: Date;
}

function preview(row: StoredCart): AssistedCartPreview {
  return { ...row.summary, id: row.id, expiresAt: row.expires_at.toISOString() };
}

export function createAssistedCartRepository(pool: Pick<Pool, "query">) {
  async function find(customerId: string, input: PrepareAssistedCart): Promise<AssistedCartPreview | null> {
    const { requestId, ...intent } = input;
    const { rows: [row] } = await pool.query<StoredCart & { matches: boolean }>(
      `SELECT id, summary, expires_at, input=$3::jsonb AS matches FROM pizzaos_assisted_carts
       WHERE customer_id=$1 AND request_id=$2 AND expires_at>clock_timestamp()`,
      [customerId, requestId, intent]);
    if (!row) return null;
    if (!row.matches) throw new OrderingError("idempotency_conflict", "Questa richiesta è già associata a un altro carrello.");
    return preview(row);
  }

  return {
    find,
    async save(customerId: string, input: PrepareAssistedCart, summary: Summary): Promise<AssistedCartPreview> {
      const { requestId, ...intent } = input;
      await pool.query(`DELETE FROM pizzaos_assisted_carts WHERE id IN (
        SELECT id FROM pizzaos_assisted_carts WHERE expires_at<=clock_timestamp()
        ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED)`);
      const { rows: [row] } = await pool.query<StoredCart>(
        `INSERT INTO pizzaos_assisted_carts(id, customer_id, store_id, request_id, input, summary, expires_at)
         VALUES($1,$2,$3,$4,$5,$6,clock_timestamp()+interval '24 hours')
         ON CONFLICT(customer_id,request_id) DO UPDATE SET id=EXCLUDED.id, store_id=EXCLUDED.store_id,
           input=EXCLUDED.input, summary=EXCLUDED.summary, expires_at=EXCLUDED.expires_at
         WHERE pizzaos_assisted_carts.expires_at<=clock_timestamp()
         RETURNING id, summary, expires_at`,
        [randomUUID(), customerId, input.storeId, requestId, intent, summary]);
      const saved = row ? preview(row) : await find(customerId, input);
      if (!saved) throw new OrderingError("service_unavailable", "Impossibile recuperare il carrello. Riprova con la stessa richiesta.");
      return saved;
    },
    async read(customerId: string, storeId: string, id: string): Promise<AssistedCartPreview | null> {
      const { rows: [row] } = await pool.query<StoredCart>(
        `SELECT id, summary, expires_at FROM pizzaos_assisted_carts
         WHERE id=$1 AND customer_id=$2 AND store_id=$3 AND expires_at>clock_timestamp()`, [id, customerId, storeId]);
      return row ? preview(row) : null;
    },
  };
}
