import type { Pool } from "pg";
import type { EntityChange, EntityDimensions, EntityReader, EntityRecord, EntityRef, EntityRepository, EntityRepositoryOptions, EntityWriter, JsonDocument } from "./contract";
import { canonicalDocument, dimensionColumns, entityError, shape, validateDimensions, validateQuery, validateRef, validateResource } from "./validation";
import type { ProtectedResource } from "./validation";
export type { JsonValue, JsonDocument, EntityRef, EntityResource, EntityDimensions, EntityRecord, EntityQuery, EntityReader, EntityWriter, EntityChange, EntityRepositoryOptions, EntityRepository } from "./contract";
export { entitySchemaSql } from "./schema";
export { canonicalDocument as canonicalEntityDocument } from "./validation";

interface RecordRow {
  namespace: string; id: string; version: string | number;
  document: JsonDocument; store_id: string | null; customer_id: string | null; order_id: string | null; group_id: string | null;
}
const columns = "namespace,id,version,document,store_id,customer_id,order_id,group_id";
const resourceKey = (ref: EntityRef) => JSON.stringify([ref.namespace, ref.id]);
function record(row: RecordRow): EntityRecord {
  const dimensions: EntityDimensions = {};
  for (const [dimension, column] of Object.entries(dimensionColumns)) {
    const value = row[column as keyof typeof row];
    if (typeof value === "string") dimensions[dimension as keyof EntityDimensions] = value;
  }
  return { ref: { namespace: row.namespace, id: row.id }, version: Number(row.version), document: row.document, dimensions };
}
function same(left: EntityRecord | null, right: EntityRecord | null): boolean {
  return left === null || right === null ? left === right : left.version === right.version
    && canonicalDocument(left.document) === canonicalDocument(right.document)
    && canonicalDocument({ ...left.dimensions }) === canonicalDocument({ ...right.dimensions });
}
function validateOptions(options: EntityRepositoryOptions): EntityRepositoryOptions {
  shape(options as unknown, ["timeoutMs", "beforeCommit", "observePhase"]);
  const { timeoutMs = 10000, beforeCommit, observePhase } = options;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 10000
    || beforeCommit !== undefined && typeof beforeCommit !== "function" || observePhase !== undefined && typeof observePhase !== "function") throw entityError("invalid_entity_input");
  return { timeoutMs, beforeCommit, observePhase };
}

/** No schema changes, fallback writer, global business lock, or callback retries. */
export function createEntityRepository(pool: Pool, input: EntityRepositoryOptions = {}): EntityRepository {
  const options = validateOptions(input);
  async function transaction<T, Handle extends EntityReader>(resources: ProtectedResource[] | null, work: (handle: Handle) => T | Promise<T>, handle: (reader: EntityReader, writer: EntityWriter) => Handle): Promise<T> {
    if (typeof work !== "function") throw entityError("invalid_entity_input");
    const started = performance.now();
    let phaseStarted = started;
    function observe(name: Parameters<NonNullable<EntityRepositoryOptions["observePhase"]>>[0], elapsedMs: number) {
      try { options.observePhase?.(name, elapsedMs); }
      catch { /* Diagnostics cannot change the outcome of an authoritative transaction. */ }
    }
    const phase = (name: Parameters<NonNullable<EntityRepositoryOptions["observePhase"]>>[0]) => {
      const current = performance.now(); observe(name, current - phaseStarted); phaseStarted = current;
    };
    const connection = await pool.connect();
    let active = true;
    let discard = false;
    let connectionFailure: Error | undefined;
    const onConnectionError = (error: Error) => { connectionFailure ??= error; discard = true; };
    // pg emits errors while a callback awaits external work, with no pending SQL
    // promise to reject. Preserve that failure for the transaction instead of
    // letting EventEmitter raise an unhandled process exception.
    connection.on("error", onConnectionError);
    let pending = Promise.resolve();
    let outstanding = 0;
    let operationFailure: unknown;
    const changes = new Map<string, EntityChange>();
    const owned = new Set(resources?.filter(resource => resource.mode === "exclusive").map(resource => resourceKey(resource.ref)));
    function assertActive() {
      if (!active) throw entityError("entity_transaction_closed");
      if (connectionFailure) throw connectionFailure;
    }
    function ownedRef(ref: EntityRef): EntityRef {
      const validated = validateRef(ref);
      if (!owned.has(resourceKey(validated))) throw entityError("entity_resource_required");
      return validated;
    }
    function enqueue<R>(operation: () => Promise<R>): Promise<R> {
      try { assertActive(); } catch (error) { return Promise.reject(error); }
      outstanding++;
      const result = pending.then(() => { assertActive(); return operation(); });
      pending = result.then(() => { outstanding--; }, error => { outstanding--; operationFailure ??= error; });
      return result;
    }
    async function get(ref: EntityRef): Promise<EntityRecord | null> {
      const row = (await connection.query<RecordRow>(`SELECT ${columns} FROM ordering_entity_records WHERE namespace=$1 AND id=$2`, [ref.namespace, ref.id])).rows[0];
      return row ? record(row) : null;
    }
    function change(ref: EntityRef, before: EntityRecord | null, after: EntityRecord | null) {
      const key = resourceKey(ref); const initial = changes.get(key);
      const entry = { ref, before: initial ? initial.before : before, after };
      if (same(entry.before, entry.after)) changes.delete(key);
      else changes.set(key, structuredClone(entry));
    }
    const reader: EntityReader = {
      get(ref) { return enqueue(() => get(validateRef(ref))); },
      query(inputQuery) {
        return enqueue(async () => {
          const query = validateQuery(inputQuery);
          const values: (string | number)[] = [query.namespace];
          const predicates = ["namespace=$1"];
          for (const [dimension, column] of Object.entries(dimensionColumns)) {
            const value = query[dimension as keyof EntityDimensions];
            if (value !== undefined) { values.push(value); predicates.push(`${column}=$${values.length}`); }
          }
          if (query.afterId !== undefined) { values.push(query.afterId); predicates.push(`id COLLATE "C">$${values.length}::text COLLATE "C"`); }
          values.push(query.limit ?? 100);
          return (await connection.query<RecordRow>(`SELECT ${columns} FROM ordering_entity_records WHERE ${predicates.join(" AND ")} ORDER BY id COLLATE "C" LIMIT $${values.length}`, values)).rows.map(record);
        });
      }
    };
    const writer: EntityWriter = {
      ...reader,
      put(inputRef, document, inputDimensions = {}) {
        return enqueue(async () => {
          const ref = ownedRef(inputRef); const dimensions = validateDimensions(inputDimensions);
          const json = canonicalDocument(document);
          const values = [ref.namespace, ref.id, json, dimensions.storeId ?? null, dimensions.customerId ?? null, dimensions.orderId ?? null, dimensions.groupId ?? null];
          // All CTEs share the same command snapshot. The explicitly owned
          // resource prevents a concurrent writer between this before image
          // and the update; JSONB comparison supplies structural equality.
          const row = (await connection.query<RecordRow & { before: RecordRow | null; changed: boolean }>(`WITH previous AS MATERIALIZED (
            SELECT ${columns} FROM ordering_entity_records WHERE namespace=$1 AND id=$2
          ), written AS (
            INSERT INTO ordering_entity_records(namespace,id,version,document,store_id,customer_id,order_id,group_id)
              VALUES($1,$2,1,$3::jsonb,$4,$5,$6,$7)
              ON CONFLICT(namespace,id) DO UPDATE SET version=ordering_entity_records.version+1,document=EXCLUDED.document,
                store_id=EXCLUDED.store_id,customer_id=EXCLUDED.customer_id,order_id=EXCLUDED.order_id,group_id=EXCLUDED.group_id
              WHERE (ordering_entity_records.document,ordering_entity_records.store_id,ordering_entity_records.customer_id,ordering_entity_records.order_id,ordering_entity_records.group_id)
                IS DISTINCT FROM (EXCLUDED.document,EXCLUDED.store_id,EXCLUDED.customer_id,EXCLUDED.order_id,EXCLUDED.group_id)
              RETURNING ${columns}
          ) SELECT ${columns},(SELECT to_jsonb(previous) FROM previous) AS before,true AS changed FROM written
            UNION ALL SELECT ${columns},to_jsonb(previous) AS before,false AS changed FROM previous
              WHERE NOT EXISTS (SELECT 1 FROM written)`, values)).rows[0];
          const after = record(row);
          if (row.changed) change(ref, row.before ? record(row.before) : null, after);
          return structuredClone(after);
        });
      },
      remove(inputRef) {
        return enqueue(async () => {
          const ref = ownedRef(inputRef); const before = await get(ref);
          if (!before) return;
          await connection.query("DELETE FROM ordering_entity_records WHERE namespace=$1 AND id=$2", [ref.namespace, ref.id]);
          change(ref, before, null);
        });
      }
    };
    try {
      phase("poolAcquire");
      await connection.query(resources === null ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN ISOLATION LEVEL READ COMMITTED");
      await connection.query("SELECT set_config('transaction_timeout',$1,true)", [`${options.timeoutMs}ms`]);
      phase("begin");
      if (resources !== null && resources.length > 0) {
        // INSERT also arbitrates absent resources; ordered acquisition avoids inversions.
        const refs = [resources.map(resource => resource.ref.namespace), resources.map(resource => resource.ref.id)];
        await connection.query(`INSERT INTO ordering_entity_resources(namespace,id)
          SELECT namespace,id FROM unnest($1::text[],$2::text[]) AS refs(namespace,id)
          ORDER BY namespace COLLATE "C",id COLLATE "C" ON CONFLICT DO NOTHING`, refs);
        // Keep the global resource order across lock modes. Acquiring every
        // exclusive lock before every shared lock could invert overlapping sets.
        for (let start = 0; start < resources.length;) {
          const mode = resources[start].mode;
          let end = start + 1;
          while (end < resources.length && resources[end].mode === mode) end++;
          const batch = resources.slice(start, end);
          const batchRefs = [batch.map(resource => resource.ref.namespace), batch.map(resource => resource.ref.id)];
          const clause = mode === "shared" ? "FOR SHARE" : "FOR UPDATE";
          await connection.query(`SELECT namespace,id FROM ordering_entity_resources
            WHERE (namespace,id) IN (SELECT * FROM unnest($1::text[],$2::text[]))
            ORDER BY namespace COLLATE "C",id COLLATE "C" ${clause}`, batchRefs);
          start = end;
        }
      }
      phase("resources");
      const value = structuredClone(await work(handle(reader, writer)));
      active = false;
      if (outstanding > 0) throw Object.assign(new Error("Attendi tutte le operazioni prima di concludere la transazione."), { code: "entity_transaction_pending" });
      if (operationFailure !== undefined) throw operationFailure;
      phase("callback");
      if (connectionFailure) throw connectionFailure;
      if (changes.size && options.beforeCommit) await options.beforeCommit(connection, structuredClone([...changes.values()]));
      phase("beforeCommit");
      if (connectionFailure) throw connectionFailure;
      await connection.query("COMMIT");
      phase("commit");
      return value;
    } catch (error) {
      active = false;
      // A caller must await its operations. Even on that programming error,
      // never enqueue ROLLBACK/COMMIT ahead of an operation still issuing SQL.
      await pending;
      try { await connection.query("ROLLBACK"); } catch { discard = true; }
      throw error;
    } finally {
      active = false;
      connection.release(discard);
      // Discarded clients may still emit their final socket error. They never
      // return to the pool; healthy clients must not retain transaction listeners.
      if (!discard) connection.removeListener("error", onConnectionError);
      observe("total", performance.now() - started);
    }
  }
  return {
    read: work => transaction(null, work, reader => reader),
    async write(resources, work) {
      if (!Array.isArray(resources)) throw entityError("invalid_entity_input");
      const unique = new Map<string, ProtectedResource>();
      for (let index = 0; index < resources.length; index++) {
        const descriptor = Object.getOwnPropertyDescriptor(resources, String(index));
        if (!descriptor || !("value" in descriptor)) throw entityError("invalid_entity_input");
        const validated = validateResource(descriptor.value);
        const key = resourceKey(validated.ref);
        if (!unique.has(key) || validated.mode === "exclusive") unique.set(key, validated);
      }
      const ordered = [...unique.values()].sort((left, right) => Buffer.compare(Buffer.from(left.ref.namespace), Buffer.from(right.ref.namespace)) || Buffer.compare(Buffer.from(left.ref.id), Buffer.from(right.ref.id)));
      return transaction(ordered, work, (_reader, writer) => writer);
    }
  };
}
