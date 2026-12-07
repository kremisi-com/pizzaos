import type { Pool, PoolClient } from "pg";
import type { CustomerDeliveryTracking, DeliveryVehicle, IndividualActor, RiderPositionSample, RiderTrackingState, SelectDeliveryTracking } from "@pizzaos/domain";
import { mapRef } from "../entity-ordering-storage/records";
import { acquireOrderingResources } from "../entity-ordering-storage/resources";
import type { OrderingTransactionContext } from "../postgres-repository";
import { DeliveryError, type DeliveryOrderingState } from "./delivery-service";

const positionLifetimeMs = 45_000;

interface TrackingRow {
  order_id: string | null;
  customer_id: string | null;
  rider_id: string | null;
  session_id: number | null;
  vehicle: DeliveryVehicle | null;
  version: string;
  sequence: number;
}

interface EligibleOrder { customer_id: string; rider_id: string }

const eligibleOrder = `SELECT o.customer_id, r.id AS rider_id
  FROM ordering_entity_order_index o
  JOIN ordering_entity_records canonical ON canonical.namespace='ordering-orders' AND canonical.id=o.id
  JOIN ordering_entity_records a ON a.namespace='ordering-delivery-assignments' AND a.id=o.id
  JOIN ordering_entity_records r ON r.namespace='ordering-delivery-riders' AND r.id=a.document->'value'->>'riderId'
  WHERE o.id=$1 AND o.status='out_for_delivery' AND canonical.document->'value'->'cart'->>'mode'='delivery'
    AND r.store_id=o.store_id AND r.document->'value'->'active'='true'::jsonb
    AND lower(r.document->'value'->>'email')=lower($2)
    AND NOT EXISTS (SELECT 1 FROM ordering_entity_records i WHERE i.namespace='ordering-delivery-issues' AND i.id=o.id)`;

const state = (row: TrackingRow | undefined): RiderTrackingState => ({
  version: row?.version ?? null,
  active: row?.order_id && row.vehicle ? { orderId: row.order_id, vehicle: row.vehicle, sequence: row.sequence } : null,
});
const conflict = () => new DeliveryError("revision_conflict", "La condivisione della posizione è cambiata. Verifica la tappa attiva.");
const notAssigned = () => new DeliveryError("forbidden", "La consegna non è più disponibile per la condivisione.");

async function transaction<T>(pool: Pool, work: (connection: PoolClient) => Promise<T>): Promise<T> {
  const connection = await pool.connect();
  try {
    await connection.query("BEGIN");
    await connection.query("SET LOCAL transaction_timeout='10s'");
    const active = await connection.query("SELECT 1 FROM ordering_storage_control WHERE id=1 AND mode='entities' AND NOT writes_paused FOR SHARE");
    if (!active.rowCount) throw new DeliveryError("service_unavailable", "Condivisione della posizione temporaneamente indisponibile.");
    const result = await work(connection);
    await connection.query("COMMIT");
    return result;
  } catch (error) {
    await connection.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { connection.release(); }
}

async function current(connection: Pick<Pool, "query">, actorId: string, lock = false): Promise<TrackingRow | undefined> {
  return (await connection.query<TrackingRow>(`SELECT order_id,customer_id,rider_id,session_id,vehicle,version,sequence
    FROM delivery_tracking WHERE actor_id=$1${lock ? " FOR UPDATE" : ""}`, [actorId])).rows[0];
}

async function authorizeRider(connection: Pick<Pool, "query">, actor: IndividualActor, token: string, write = false): Promise<number> {
  const session = (await connection.query<{ id: number }>(`SELECT id FROM sessions WHERE "userId"::text=$1 AND "sessionToken"=$2 AND expires>clock_timestamp()${write ? " FOR SHARE" : ""}`, [actor.id, token])).rows[0];
  if (!session) throw new DeliveryError("unauthorized", "Accedi per continuare.");
  const rider = await connection.query(`SELECT 1 FROM ordering_entity_records
    WHERE namespace='ordering-delivery-riders' AND lower(document->'value'->>'email')=lower($1)
      AND document->'value'->'active'='true'::jsonb LIMIT 1`, [actor.email]);
  if (!rider.rowCount) throw notAssigned();
  return session.id;
}

async function lockTracking(connection: PoolClient, actor: IndividualActor, orderId: string | null) {
  const candidate = orderId ? (await connection.query<EligibleOrder>(eligibleOrder, [orderId, actor.email])).rows[0] : undefined;
  if (orderId && !candidate) throw notAssigned();
  await acquireOrderingResources(connection, [
    ...(orderId && candidate ? [
      { ref: mapRef("orders", orderId), mode: "shared" as const },
      { ref: { namespace: "ordering-rider", id: candidate.rider_id }, mode: "shared" as const },
    ] : []),
    { ref: { namespace: "ordering-tracking", id: actor.id }, mode: "exclusive" },
  ]);
  if (!orderId) return undefined;
  const assigned = (await connection.query<EligibleOrder>(eligibleOrder, [orderId, actor.email])).rows[0];
  if (!assigned || assigned.rider_id !== candidate?.rider_id) throw notAssigned();
  return assigned;
}

async function publishRevision(connection: PoolClient, customers: (string | null | undefined)[]): Promise<void> {
  const targets = [...new Set(customers.filter((customer): customer is string => !!customer))];
  if (!targets.length) return;
  await connection.query(`INSERT INTO realtime_revisions(scope_kind, scope_id, topic, value_hash)
    SELECT 'customer', id, 'delivery-tracking', 'delivery-tracking-v1' FROM unnest($1::text[]) AS ids(id)
    ORDER BY id COLLATE "C"
    ON CONFLICT (scope_kind, scope_id, topic) DO UPDATE SET revision=realtime_revisions.revision+1`, [targets]);
}

const releaseFields = `session_id=NULL, order_id=NULL, customer_id=NULL, rider_id=NULL, vehicle=NULL,
  sequence=0, latitude=NULL, longitude=NULL, received_at=NULL`;

/** Called under the canonical order or rider lock, in the same commit as the change. */
export async function revokeDeliveryTracking(connection: PoolClient, context: OrderingTransactionContext): Promise<void> {
  const before = context.before as DeliveryOrderingState;
  const after = context.after as DeliveryOrderingState;
  const orders = new Set(Object.values(after.orders).filter(order => before.orders[order.id]?.status === "out_for_delivery"
    && order.status !== "out_for_delivery").map(order => order.id));
  for (const [orderId, previous] of Object.entries(before.delivery?.assignments ?? {})) {
    const assignment = after.delivery?.assignments?.[orderId];
    if (!assignment || previous.riderId !== assignment.riderId || previous.assignedAt !== assignment.assignedAt) orders.add(orderId);
  }
  for (const orderId of Object.keys(after.delivery?.issues ?? {})) if (!before.delivery?.issues?.[orderId]) orders.add(orderId);
  const riders = Object.values(after.delivery?.riders ?? {}).filter(rider => !rider.active
    && before.delivery?.riders?.[rider.id]?.active).map(rider => rider.id);
  if (!orders.size && !riders.length) return;
  const targets = await connection.query<{ actor_id: string; customer_id: string }>(`SELECT actor_id, customer_id FROM delivery_tracking
    WHERE order_id=ANY($1::text[]) OR rider_id=ANY($2::text[]) ORDER BY actor_id COLLATE "C" FOR UPDATE`, [[...orders], riders]);
  if (!targets.rowCount) return;
  await connection.query(`UPDATE delivery_tracking SET version=gen_random_uuid(), ${releaseFields} WHERE actor_id=ANY($1::text[])`,
    [targets.rows.map(row => row.actor_id)]);
  await publishRevision(connection, targets.rows.map(row => row.customer_id));
}

export function createDeliveryTrackingRepository(pool: Pool, now = () => new Date()) {
  return {
    async rider(actor: IndividualActor, token: string): Promise<RiderTrackingState> {
      await authorizeRider(pool, actor, token);
      return state(await current(pool, actor.id));
    },
    select(actor: IndividualActor, token: string, input: SelectDeliveryTracking): Promise<RiderTrackingState> {
      return transaction(pool, async connection => {
        const session = await authorizeRider(connection, actor, token, true);
        const assigned = await lockTracking(connection, actor, input.orderId);
        const previous = await current(connection, actor.id, true);
        if ((previous?.version ?? null) !== input.expectedVersion || previous?.version === input.version) throw conflict();
        const next = await connection.query<TrackingRow>(`INSERT INTO delivery_tracking(actor_id, version, session_id, order_id, customer_id, rider_id, vehicle)
          VALUES ($1,$2,$3,$4,$5,$6,$7)
          ON CONFLICT (actor_id) DO UPDATE SET version=EXCLUDED.version, session_id=EXCLUDED.session_id, order_id=EXCLUDED.order_id,
            customer_id=EXCLUDED.customer_id, rider_id=EXCLUDED.rider_id, vehicle=EXCLUDED.vehicle,
            sequence=0, latitude=NULL, longitude=NULL, received_at=NULL
          RETURNING order_id,customer_id,rider_id,session_id,vehicle,version,sequence`,
        [actor.id, input.version, assigned ? session : null, input.orderId, assigned?.customer_id ?? null,
          assigned?.rider_id ?? null, "vehicle" in input ? input.vehicle : null]);
        await publishRevision(connection, [previous?.customer_id, assigned?.customer_id]);
        return state(next.rows[0]);
      });
    },
    publish(actor: IndividualActor, token: string, sample: RiderPositionSample): Promise<void> {
      return transaction(pool, async connection => {
        const session = await authorizeRider(connection, actor, token, true);
        const previous = await current(connection, actor.id);
        if (!previous?.order_id || previous.version !== sample.version || previous.session_id !== session) throw conflict();
        const assigned = await lockTracking(connection, actor, previous.order_id);
        const updated = await connection.query(`UPDATE delivery_tracking SET sequence=$1, latitude=$2, longitude=$3, received_at=$4
          WHERE actor_id=$5 AND version=$6 AND session_id=$7 AND rider_id=$8 AND sequence<$1`,
        [sample.sequence, sample.latitude, sample.longitude, now(), actor.id, sample.version, session, assigned?.rider_id]);
        if (!updated.rowCount) throw conflict();
        await publishRevision(connection, [assigned?.customer_id]);
      });
    },
    async customer(actor: IndividualActor, orderId: string): Promise<CustomerDeliveryTracking> {
      const readAt = now().getTime();
      const found = (await pool.query<{ latitude: number; longitude: number; vehicle: DeliveryVehicle; received_at: Date | null }>(`
        SELECT t.latitude,t.longitude,t.vehicle,t.received_at
        FROM ordering_entity_order_index o LEFT JOIN delivery_tracking t ON t.order_id=o.id
          AND t.customer_id=o.customer_id AND o.status='out_for_delivery'
          AND EXISTS (SELECT 1 FROM sessions s WHERE s.id=t.session_id AND s.expires>clock_timestamp())
        WHERE o.id=$1 AND o.customer_id=$2`, [orderId, actor.id])).rows[0];
      if (!found) throw new DeliveryError("not_found", "Ordine non trovato.");
      const remainingMs = found.received_at ? Math.min(positionLifetimeMs, found.received_at.getTime() + positionLifetimeMs - readAt) : 0;
      if (!found.received_at || remainingMs <= 0) return { position: null };
      return { position: { latitude: found.latitude, longitude: found.longitude,
        vehicle: found.vehicle, receivedAt: found.received_at.toISOString(), remainingMs } };
    },
  };
}
