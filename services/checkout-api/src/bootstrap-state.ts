import type { Pool } from "pg";
import type { DurableAdmission, RuntimeJobKind } from "./jobs/contract";
import { admitRuntimeJobBatch } from "./jobs/admission";
import { planRuntimeJobs, record } from "./jobs/planner";
import { deriveRealtimeProjection } from "./realtime/projection";
import { lockOrderingMaintenance, readOrderingMaintenanceState } from "./entity-ordering-repository";
import { isEntityRealtimeStateInitialized, reconcileEntityRealtimeState, seedEntityRealtimeState } from "./realtime/repository";

export interface RuntimeBootstrapReport {
  applied: boolean;
  revisions: number;
  grants: number;
  jobs: number;
  admissions: number;
  kinds: Partial<Record<RuntimeJobKind, number>>;
}

/** Seed minimal relational projections and only missing/superseded/blocked durable work. */
export async function bootstrapRuntimeState(pool: Pool, options: {
  apply: boolean; environment: string; admission?: DurableAdmission; now?: Date; recoverExistingRuns?: true;
}): Promise<RuntimeBootstrapReport> {
  if (options.environment !== "test") throw new Error("Il bootstrap richiede l'ambiente test.");
  if (options.apply && !options.admission) throw new Error("Ammissione durevole obbligatoria.");
  const connection = await pool.connect();
  try {
    await connection.query(options.apply ? "BEGIN ISOLATION LEVEL READ COMMITTED" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    if (options.apply) await connection.query("SET LOCAL transaction_timeout = '10s'");
    if (options.apply) await lockOrderingMaintenance(connection);
    if (options.recoverExistingRuns) {
      const control = (await connection.query<{ mode: string; writes_paused: boolean }>("SELECT mode,writes_paused FROM ordering_storage_control WHERE id=1")).rows[0];
      if (control?.mode !== "entities" || !control.writes_paused) throw new Error("Il recupero dei run richiede il writer per entità con scritture sospese.");
    }
    const maintenanceState = await readOrderingMaintenanceState(connection);
    const snapshot = record(maintenanceState);
    const projection = deriveRealtimeProjection(snapshot);
    const jobs = planRuntimeJobs(snapshot, options.now ?? new Date(), maintenanceState.__context?.queues);
    let revisionCount = projection.revisions.length;
    let grantCount = projection.grants.length;
    const existing = new Map((await connection.query<{ key: string; fingerprint: string; status: string }>("SELECT key,fingerprint,status FROM runtime_jobs WHERE key=ANY($1::text[])", [jobs.map(job => job.key)])).rows.map(row => [row.key, row]));
    const needed = jobs.filter(job => {
      const old = existing.get(job.key);
      return !old || old.fingerprint !== job.fingerprint || old.status === "blocked" || old.status === "obsolete"
        || options.recoverExistingRuns && (old.status === "pending" || old.status === "running");
    });
    const kinds: Partial<Record<RuntimeJobKind, number>> = {};
    for (const job of needed) kinds[job.kind] = (kinds[job.kind] ?? 0) + 1;
    if (options.apply) {
      if (await isEntityRealtimeStateInitialized(connection)) {
        const counts = await reconcileEntityRealtimeState(connection, maintenanceState);
        revisionCount = counts.revisions;
        grantCount = counts.grants;
      } else {
      // Remove obsolete grants without resetting surviving monotone revision counters.
      await connection.query(`DELETE FROM realtime_grants AS old WHERE NOT EXISTS (
        SELECT 1 FROM jsonb_to_recordset($1::jsonb) AS wanted("subjectKind" text,"subjectId" text,"scopeKind" text,"scopeId" text,topic text)
        WHERE old.subject_kind=wanted."subjectKind" AND old.subject_id=wanted."subjectId" AND old.scope_kind=wanted."scopeKind" AND old.scope_id=wanted."scopeId" AND old.topic=wanted.topic
      )`, [JSON.stringify(projection.grants)]);
      await connection.query(`DELETE FROM realtime_revisions AS old WHERE NOT EXISTS (
        SELECT 1 FROM jsonb_to_recordset($1::jsonb) AS wanted("scopeKind" text,"scopeId" text,topic text)
        WHERE old.scope_kind=wanted."scopeKind" AND old.scope_id=wanted."scopeId" AND old.topic=wanted.topic
      )`, [JSON.stringify(projection.revisions)]);
      await connection.query(`INSERT INTO realtime_revisions(scope_kind,scope_id,topic,value_hash)
        SELECT "scopeKind","scopeId",topic,value FROM jsonb_to_recordset($1::jsonb)
          AS wanted("scopeKind" text,"scopeId" text,topic text,value text)
        ON CONFLICT(scope_kind,scope_id,topic) DO UPDATE SET revision=realtime_revisions.revision+1,value_hash=EXCLUDED.value_hash
        WHERE realtime_revisions.value_hash IS DISTINCT FROM EXCLUDED.value_hash`, [JSON.stringify(projection.revisions)]);
      await connection.query(`INSERT INTO realtime_grants(subject_kind,subject_id,scope_kind,scope_id,topic)
        SELECT "subjectKind","subjectId","scopeKind","scopeId",topic FROM jsonb_to_recordset($1::jsonb)
          AS wanted("subjectKind" text,"subjectId" text,"scopeKind" text,"scopeId" text,topic text)
        ON CONFLICT DO NOTHING`, [JSON.stringify(projection.grants)]);
        // Change representation once, preserving the public counters established above.
        await seedEntityRealtimeState(connection, maintenanceState);
      }
      await connection.query("UPDATE runtime_jobs SET status='obsolete',updated_at=now() WHERE key<>ALL($1::text[]) AND status IN ('pending','running')", [jobs.map(job => job.key)]);
      if (options.admission) await admitRuntimeJobBatch(connection, needed, { admission: options.admission });
    }
    await connection.query(options.apply ? "COMMIT" : "ROLLBACK");
    return { applied: options.apply, revisions: revisionCount, grants: grantCount, jobs: needed.length, admissions: needed.length ? 1 : 0, kinds };
  } catch (error) {
    await connection.query("ROLLBACK");
    throw error;
  } finally { connection.release(); }
}
