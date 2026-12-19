import type { PoolClient } from "pg";
import type { JsonValue } from "../persistence";
import { hash } from "../group-fingerprint";
import { object, save, invalidate, type RecordRow } from "./records";

// The daily sweep starts one day early. Missing acquisition dates never get a new lifetime.
function redact(value: JsonValue, cutoff: number, now: number): boolean {
  if (Array.isArray(value)) {
    let changed = false;
    for (const element of value) changed = redact(element, cutoff, now) || changed;
    return changed;
  }
  if (!value || typeof value !== "object") return false;
  const frozen = object(value.frozen);
  const digest = frozen.input && !frozen.inputDigest ? hash(frozen.input) : undefined;
  const address = object(value.address);
  let changed = false;
  if (("latitude" in address || "longitude" in address) &&
      (typeof address.coordinatesAt !== "number" || address.coordinatesAt <= cutoff || address.coordinatesAt > now)) {
    delete address.latitude;
    delete address.longitude;
    delete address.coordinatesAt;
    changed = true;
  }
  for (const child of Object.values(value)) changed = redact(child, cutoff, now) || changed;
  if (changed && digest) frozen.inputDigest = digest;
  return changed;
}

/** Caller holds the canonical writer lock. No change to a pending handoff or a delivery in progress. */
export async function expireCoordinates(db: PoolClient, apply: boolean) {
  const result = await db.query<RecordRow & { store_id: string | null; group_id: string | null; clock: Date }>(`
    SELECT r.namespace,r.id,r.document,r.customer_id,r.store_id,r.group_id,now() AS clock
    FROM ordering_entity_records r
    LEFT JOIN ordering_entity_group_index g ON g.id=r.group_id
    LEFT JOIN ordering_entity_order_index o ON o.id=coalesce(r.order_id,g.order_id)
    WHERE r.namespace NOT IN ('ordering-stores','ordering-access')
      AND (jsonb_path_exists(r.document, '$.value.**.address.latitude')
        OR jsonb_path_exists(r.document, '$.value.**.address.longitude'))
      AND (coalesce(r.order_id,g.order_id) IS NULL OR o.status IN ('completed','cancelled'))
      AND NOT EXISTS (SELECT FROM ordering_entity_order_index active
        WHERE active.group_id=r.group_id AND active.status NOT IN ('completed','cancelled'))
      AND NOT EXISTS (SELECT FROM delivery_tracking t WHERE t.order_id=o.id AND o.status NOT IN ('completed','cancelled'))`);
  let coordinates = 0;
  for (const row of result.rows) {
    const now = row.clock.getTime();
    if (!redact(row.document.value, now - 13 * 86400000, now)) continue;
    coordinates++;
    if (!apply) continue;
    await save(db, row);
    if (row.customer_id) await invalidate(db, "customer", row.customer_id);
    if (row.group_id) await invalidate(db, "group", row.group_id);
    if (row.store_id) await invalidate(db, "store", row.store_id);
  }
  return coordinates;
}
