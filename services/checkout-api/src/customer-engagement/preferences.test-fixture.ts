import type { Pool } from "pg";
import type { CustomerCommunicationMutation, IndividualActor } from "@pizzaos/domain";
import type { CustomerEngagementService } from "./contract";

export async function choose(service: CustomerEngagementService, actor: IndividualActor, storeId: string, changes: CustomerCommunicationMutation) {
  const { customerId, version, revision } = await service.preferences(actor, storeId);
  return service.savePreferences(actor, storeId, { customerId, storeId, version, revision, ...changes });
}

// Prior completion outside the period under test, without points or analytics movements.
export async function priorCompletion(pool: Pool, customerId: string, storeId: string) {
  const id = "prior-" + customerId;
  await pool.query("INSERT INTO ordering_entity_order_index(id,store_id,customer_id,status,payment) VALUES($1,$2,$3,'completed','cash')", [id, storeId, customerId]);
  await pool.query("INSERT INTO ordering_entity_records(namespace,id,version,document,store_id,customer_id) VALUES('ordering-orders',$1,1,$2,$3,$4)",
    [id, JSON.stringify({ value: { id, storeId, customerId, status: "completed" } }), storeId, customerId]);
}
