import type { PoolClient } from "pg";
import { deriveRealtimeProjection, stable } from "./projection";
import { projectEntityRealtimeChanges } from "./entity-repository";
import type { OrderingState } from "../ordering-contract";
export { entityRealtimeSchemaSql, seedEntityRealtimeState, reconcileEntityRealtimeState, isEntityRealtimeStateInitialized } from "./entity-repository";

/** Applied before COMMIT after every domain decorator has finished. No publish-after-commit gap. */
export async function projectRealtimeChanges(connection: PoolClient, state: { before: object; after: object }): Promise<void> {
  if ("__context" in state.after) {
    await projectEntityRealtimeChanges(connection, state as { before: OrderingState; after: OrderingState });
    return;
  }
  const before = deriveRealtimeProjection({ ...state.before });
  const after = deriveRealtimeProjection({ ...state.after });
  const key = (row: { scopeKind: string; scopeId: string; topic: string }) => stable([row.scopeKind, row.scopeId, row.topic]);
  const old = new Map(before.revisions.map(row => [key(row), row.value]));
  const next = new Set(after.revisions.map(key));
  const changed = after.revisions.filter(row => old.get(key(row)) !== row.value);
  if (changed.length) {
    await connection.query(`INSERT INTO realtime_revisions(scope_kind,scope_id,topic,value_hash)
      SELECT "scopeKind","scopeId",topic,value FROM jsonb_to_recordset($1::jsonb)
        AS value("scopeKind" text,"scopeId" text,topic text,value text)
      ON CONFLICT(scope_kind,scope_id,topic) DO UPDATE SET revision=realtime_revisions.revision+1,value_hash=EXCLUDED.value_hash
      WHERE realtime_revisions.value_hash IS DISTINCT FROM EXCLUDED.value_hash`, [JSON.stringify(changed)]);
  }
  const removed = before.revisions.filter(row => !next.has(key(row)));
  if (removed.length) await connection.query(`DELETE FROM realtime_revisions r USING jsonb_to_recordset($1::jsonb)
    AS removed("scopeKind" text,"scopeId" text,topic text)
    WHERE r.scope_kind=removed."scopeKind" AND r.scope_id=removed."scopeId" AND r.topic=removed.topic`, [JSON.stringify(removed)]);
  const oldGrants = new Set(before.grants.map(stable));
  const newGrants = new Set(after.grants.map(stable));
  const addedGrants = after.grants.filter(row => !oldGrants.has(stable(row)));
  if (addedGrants.length) await connection.query(`INSERT INTO realtime_grants(subject_kind,subject_id,scope_kind,scope_id,topic)
    SELECT "subjectKind","subjectId","scopeKind","scopeId",topic FROM jsonb_to_recordset($1::jsonb)
      AS value("subjectKind" text,"subjectId" text,"scopeKind" text,"scopeId" text,topic text) ON CONFLICT DO NOTHING`, [JSON.stringify(addedGrants)]);
  const removedGrants = before.grants.filter(row => !newGrants.has(stable(row)));
  if (removedGrants.length) await connection.query(`DELETE FROM realtime_grants g USING jsonb_to_recordset($1::jsonb)
    AS removed("subjectKind" text,"subjectId" text,"scopeKind" text,"scopeId" text,topic text)
    WHERE g.subject_kind=removed."subjectKind" AND g.subject_id=removed."subjectId"
      AND g.scope_kind=removed."scopeKind" AND g.scope_id=removed."scopeId" AND g.topic=removed.topic`, [JSON.stringify(removedGrants)]);
}
