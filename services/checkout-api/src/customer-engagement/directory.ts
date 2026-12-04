import type { IndividualActor } from "@pizzaos/domain";
import type { Pool } from "pg";
import type { OrderingService } from "../ordering-contract";
import { OrderingError } from "../ordering-service";
import type { CustomerDirectory } from "./contract";

/** Queries only account IDs linked to the requested store; no global identity listing. */
export function createCustomerDirectory(pool: Pool, service: OrderingService): CustomerDirectory {
  const person = (row: { id: string; name: string | null; email: string }): IndividualActor => ({ id: row.id, name: row.name?.trim() || row.email.split("@")[0], email: row.email });
  return {
    async authorize(actor, storeId) {
      if (!service.menu) throw new OrderingError("service_unavailable", "Gestione clienti non disponibile.");
      await service.menu.imageAccess(actor, storeId);
    },
    async customer(id) { const result = await pool.query<{ id: string; name: string | null; email: string }>("SELECT id::text,name,email FROM users WHERE id::text=$1", [id]); return result.rows[0] ? person(result.rows[0]) : null; },
    async customers(storeId) {
      const result = await pool.query<{ id: string; name: string | null; email: string }>(`SELECT u.id::text,u.name,u.email FROM users u WHERE u.id::text IN (
        SELECT customer_id FROM ordering_entity_order_index WHERE store_id=$1
        UNION SELECT customer_id FROM ordering_entity_records WHERE namespace='ordering-customerMemberships' AND store_id=$1
        UNION SELECT document->>'customerId' FROM customer_engagement_documents WHERE kind='preferences' AND document->>'storeId'=$1 AND (document#>>'{preferences,email}'='true' OR document#>>'{preferences,push}'='true')
      ) ORDER BY lower(u.email),u.id`, [storeId]);
      return result.rows.map(person);
    },
    async store(storeId) { const store = await service.catalog(storeId); return { timeZone: store.timeZone ?? "Europe/Rome" }; }
  };
}
