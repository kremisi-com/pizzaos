import type { PoolClient } from "pg";
import type { OrderingState } from "../ordering-contract";
import { deriveEntityRealtimeProjection } from "./entity-projection";
import type { EntityRealtimeGrant, EntityRealtimeProjection, EntityRevisionValue } from "./entity-projection";
import { stable } from "./projection";

export const entityRealtimeSchemaSql = `
CREATE TABLE IF NOT EXISTS realtime_entity_state(id integer PRIMARY KEY CHECK(id=1),model_version integer NOT NULL);
CREATE TABLE IF NOT EXISTS realtime_entity_values(
 source_kind text NOT NULL,source_id text NOT NULL,scope_kind text NOT NULL,scope_id text NOT NULL,topic text NOT NULL,value_hash text NOT NULL,
 PRIMARY KEY(source_kind,source_id,scope_kind,scope_id,topic)
);
CREATE TABLE IF NOT EXISTS realtime_entity_grant_sources(
 source_kind text NOT NULL,source_id text NOT NULL,subject_kind text NOT NULL,subject_id text NOT NULL,scope_kind text NOT NULL,scope_id text NOT NULL,topic text NOT NULL,
 PRIMARY KEY(source_kind,source_id,subject_kind,subject_id,scope_kind,scope_id,topic)
);
CREATE INDEX IF NOT EXISTS realtime_entity_grant_key ON realtime_entity_grant_sources(subject_kind,subject_id,scope_kind,scope_id,topic);
`;
const revisionKey = (row: EntityRevisionValue) => stable([row.sourceKind, row.sourceId, row.scopeKind, row.scopeId, row.topic]);
const grantKey = (row: EntityRealtimeGrant) => stable(row);
const scopeKey = (row: Pick<EntityRevisionValue, "scopeKind" | "scopeId" | "topic">) => stable([row.scopeKind, row.scopeId, row.topic]);
const permissionKey = (row: EntityRealtimeGrant) => stable([row.subjectKind, row.subjectId, row.scopeKind, row.scopeId, row.topic]);
const valuesRecordset = `AS v("sourceKind" text,"sourceId" text,"scopeKind" text,"scopeId" text,topic text,value text)`;
const grantsRecordset = `AS g("sourceKind" text,"sourceId" text,"subjectKind" text,"subjectId" text,"scopeKind" text,"scopeId" text,topic text)`;
async function writeSources(connection: PoolClient, values: readonly EntityRevisionValue[], grants: readonly EntityRealtimeGrant[]): Promise<void> {
  if (values.length) await connection.query(`INSERT INTO realtime_entity_values(source_kind,source_id,scope_kind,scope_id,topic,value_hash)
    SELECT "sourceKind","sourceId","scopeKind","scopeId",topic,value FROM jsonb_to_recordset($1::jsonb) ${valuesRecordset}
    ON CONFLICT(source_kind,source_id,scope_kind,scope_id,topic) DO UPDATE SET value_hash=EXCLUDED.value_hash`, [JSON.stringify(values)]);
  if (grants.length) await connection.query(`INSERT INTO realtime_entity_grant_sources(source_kind,source_id,subject_kind,subject_id,scope_kind,scope_id,topic)
    SELECT "sourceKind","sourceId","subjectKind","subjectId","scopeKind","scopeId",topic FROM jsonb_to_recordset($1::jsonb) ${grantsRecordset}
    ON CONFLICT DO NOTHING`, [JSON.stringify(grants)]);
}
async function materializeGrants(connection: PoolClient, changed: readonly EntityRealtimeGrant[]): Promise<void> {
  if (!changed.length) return;
  const keys = [...new Set(changed.map(permissionKey))];
  // Only final publication uses these locks. They never span Workflow admission.
  // Locking the logical key arbitrates an absent grant and competing sources.
  await connection.query(`SELECT pg_advisory_xact_lock(hashtextextended(key,0)) FROM
    (SELECT key FROM unnest($1::text[]) AS key ORDER BY key COLLATE "C") AS ordered`, [keys]);
}
async function updateGrantRows(connection: PoolClient, changed: readonly EntityRealtimeGrant[]): Promise<void> {
  if (!changed.length) return;
  // The key may be justified by thousands of historical sources. Joining an
  // undeduplicated key batch against all sources would multiply those rows.
  const batch = JSON.stringify([...new Map(changed.map(row => [permissionKey(row), row])).values()]);
  await connection.query(`INSERT INTO realtime_grants(subject_kind,subject_id,scope_kind,scope_id,topic)
    SELECT DISTINCT s.subject_kind,s.subject_id,s.scope_kind,s.scope_id,s.topic FROM realtime_entity_grant_sources s
    JOIN jsonb_to_recordset($1::jsonb) ${grantsRecordset}
      ON (s.subject_kind,s.subject_id,s.scope_kind,s.scope_id,s.topic)=(g."subjectKind",g."subjectId",g."scopeKind",g."scopeId",g.topic)
    ON CONFLICT DO NOTHING`, [batch]);
  await connection.query(`DELETE FROM realtime_grants r USING jsonb_to_recordset($1::jsonb) ${grantsRecordset}
    WHERE (r.subject_kind,r.subject_id,r.scope_kind,r.scope_id,r.topic)=(g."subjectKind",g."subjectId",g."scopeKind",g."scopeId",g.topic)
    AND NOT EXISTS(SELECT 1 FROM realtime_entity_grant_sources s
      WHERE (s.subject_kind,s.subject_id,s.scope_kind,s.scope_id,s.topic)=(r.subject_kind,r.subject_id,r.scope_kind,r.scope_id,r.topic))`, [batch]);
}
async function apply(connection: PoolClient, before: EntityRealtimeProjection, after: EntityRealtimeProjection): Promise<void> {
  const oldValues = new Map(before.revisions.map(row => [revisionKey(row), row]));
  const newValues = new Set(after.revisions.map(revisionKey));
  const changedValues = after.revisions.filter(row => oldValues.get(revisionKey(row))?.value !== row.value);
  const removedValues = before.revisions.filter(row => !newValues.has(revisionKey(row)));
  const oldGrants = new Set(before.grants.map(grantKey)); const newGrants = new Set(after.grants.map(grantKey));
  const addedGrants = after.grants.filter(row => !oldGrants.has(grantKey(row)));
  const removedGrants = before.grants.filter(row => !newGrants.has(grantKey(row)));
  const affectedGrants = [...addedGrants, ...removedGrants];
  await materializeGrants(connection, affectedGrants);
  if (removedValues.length) await connection.query(`DELETE FROM realtime_entity_values r USING jsonb_to_recordset($1::jsonb) ${valuesRecordset}
    WHERE (r.source_kind,r.source_id,r.scope_kind,r.scope_id,r.topic)=(v."sourceKind",v."sourceId",v."scopeKind",v."scopeId",v.topic)`, [JSON.stringify(removedValues)]);
  if (removedGrants.length) await connection.query(`DELETE FROM realtime_entity_grant_sources r USING jsonb_to_recordset($1::jsonb) ${grantsRecordset}
    WHERE (r.source_kind,r.source_id,r.subject_kind,r.subject_id,r.scope_kind,r.scope_id,r.topic)=
      (g."sourceKind",g."sourceId",g."subjectKind",g."subjectId",g."scopeKind",g."scopeId",g.topic)`, [JSON.stringify(removedGrants)]);
  await writeSources(connection, changedValues, addedGrants);
  await updateGrantRows(connection, affectedGrants);
  const scopes = [...new Map([...changedValues, ...removedValues].map(row => [scopeKey(row), row])).values()]
    .sort((left, right) => scopeKey(left).localeCompare(scopeKey(right)));
  if (scopes.length) await connection.query(`INSERT INTO realtime_revisions(scope_kind,scope_id,topic,value_hash)
    SELECT "scopeKind","scopeId",topic,'entities-v1' FROM jsonb_to_recordset($1::jsonb) ${valuesRecordset}
    ORDER BY "scopeKind" COLLATE "C","scopeId" COLLATE "C",topic COLLATE "C"
    ON CONFLICT(scope_kind,scope_id,topic) DO UPDATE SET revision=realtime_revisions.revision+1,value_hash='entities-v1'`, [JSON.stringify(scopes)]);
}

/** Local transaction delta; neither side is interpreted as the complete database. */
export async function projectEntityRealtimeChanges(connection: PoolClient, state: { before: OrderingState; after: OrderingState }): Promise<void> {
  await apply(connection, deriveEntityRealtimeProjection(state.before as unknown as Record<string, unknown>), deriveEntityRealtimeProjection(state.after as unknown as Record<string, unknown>));
}
export async function isEntityRealtimeStateInitialized(connection: PoolClient): Promise<boolean> {
  return (await connection.query("SELECT 1 FROM realtime_entity_state WHERE id=1 AND model_version=1")).rowCount === 1;
}
/** Full-state administrative initialization after the legacy projection has been reconciled. */
export async function seedEntityRealtimeState(connection: PoolClient, state: OrderingState): Promise<void> {
  const projection = deriveEntityRealtimeProjection(state as unknown as Record<string, unknown>);
  await connection.query("DELETE FROM realtime_entity_values");
  await connection.query("DELETE FROM realtime_entity_grant_sources");
  await writeSources(connection, projection.revisions, projection.grants);
  const scopes = [...new Map(projection.revisions.map(row => [scopeKey(row), row])).values()];
  if (scopes.length) await connection.query(`INSERT INTO realtime_revisions(scope_kind,scope_id,topic,value_hash)
    SELECT "scopeKind","scopeId",topic,'entities-v1' FROM jsonb_to_recordset($1::jsonb) ${valuesRecordset}
    ON CONFLICT(scope_kind,scope_id,topic) DO NOTHING`, [JSON.stringify(scopes)]);
  await connection.query("UPDATE realtime_revisions SET value_hash='entities-v1' WHERE topic <> 'delivery-tracking' AND value_hash IS DISTINCT FROM 'entities-v1'");
  await connection.query(`DELETE FROM realtime_grants r WHERE NOT EXISTS(SELECT 1 FROM realtime_entity_grant_sources s
    WHERE (s.subject_kind,s.subject_id,s.scope_kind,s.scope_id,s.topic)=(r.subject_kind,r.subject_id,r.scope_kind,r.scope_id,r.topic))`);
  await updateGrantRows(connection, projection.grants);
  await connection.query("INSERT INTO realtime_entity_state(id,model_version) VALUES(1,1) ON CONFLICT(id) DO UPDATE SET model_version=1");
}
/** Full-state administrative comparison; surviving counters advance only for changed sources. */
export async function reconcileEntityRealtimeState(connection: PoolClient, state: OrderingState): Promise<{ revisions: number; grants: number }> {
  const values = (await connection.query<EntityRevisionValue>(`SELECT source_kind AS "sourceKind",source_id AS "sourceId",scope_kind AS "scopeKind",scope_id AS "scopeId",topic,value_hash AS value FROM realtime_entity_values`)).rows;
  const grants = (await connection.query<EntityRealtimeGrant>(`SELECT source_kind AS "sourceKind",source_id AS "sourceId",subject_kind AS "subjectKind",subject_id AS "subjectId",scope_kind AS "scopeKind",scope_id AS "scopeId",topic FROM realtime_entity_grant_sources`)).rows;
  await apply(connection, { revisions: values, grants }, deriveEntityRealtimeProjection(state as unknown as Record<string, unknown>));
  // This administrative operation has complete coverage. Runtime deltas must
  // retain rows belonging to sources outside their selection.
  await connection.query(`DELETE FROM realtime_revisions r WHERE r.topic <> 'delivery-tracking' AND NOT EXISTS(SELECT 1 FROM realtime_entity_values v
    WHERE (v.scope_kind,v.scope_id,v.topic)=(r.scope_kind,r.scope_id,r.topic))`);
  await connection.query(`DELETE FROM realtime_grants r WHERE NOT EXISTS(SELECT 1 FROM realtime_entity_grant_sources s
    WHERE (s.subject_kind,s.subject_id,s.scope_kind,s.scope_id,s.topic)=(r.subject_kind,r.subject_id,r.scope_kind,r.scope_id,r.topic))`);
  const counts = (await connection.query<{ revisions: number; grants: number }>("SELECT (SELECT count(*)::int FROM realtime_revisions) AS revisions,(SELECT count(*)::int FROM realtime_grants) AS grants")).rows[0];
  return counts;
}
