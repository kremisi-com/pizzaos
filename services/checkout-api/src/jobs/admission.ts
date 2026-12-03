import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { OrderingState } from "../ordering-contract";
import type { DurableAdmission, RuntimeJobSpec } from "./contract";
import { planRuntimeJobs, record } from "./planner";

export class RuntimeJobAdmissionError extends Error {
  readonly code = "service_unavailable";
  readonly statusCode = 503;
  constructor() { super("Esecuzione automatica temporaneamente non disponibile. Riprova."); this.name = "RuntimeJobAdmissionError"; }
}

/** One admitted dispatcher guards every new job written by a domain transaction. */
export interface RuntimeAdmissionOptions { admission: DurableAdmission; now?: () => Date; admissionTimeoutMs?: number; }
export function createRuntimeJobHooks(options: RuntimeAdmissionOptions) {
  return {
    async beforeCommit(connection: Pick<PoolClient, "query">, context: { before: OrderingState; after: OrderingState; now: Date }): Promise<void> {
      const before = new Map(planRuntimeJobs(record(context.before), context.now, context.before.__context?.queues).map(job => [job.key, job]));
      const after = planRuntimeJobs(record(context.after), context.now, context.after.__context?.queues);
      const keys = new Set(after.map(job => job.key));
      const removed = [...before.keys()].filter(key => !keys.has(key));
      if (removed.length) await connection.query("UPDATE runtime_jobs SET status = 'obsolete', updated_at = now() WHERE key = ANY($1::text[]) AND status IN ('pending','running')", [removed]);
      const changed = after.filter(job => before.get(job.key)?.fingerprint !== job.fingerprint);
      await admitRuntimeJobBatch(connection, changed, options);
    }
  };
}

/** Cutover/recovery uses the same admission barrier as ordinary domain writes. */
export async function admitRuntimeJobBatch(connection: Pick<PoolClient, "query">, jobs: RuntimeJobSpec[], options: RuntimeAdmissionOptions): Promise<void> {
      if (!jobs.length) return;
      const attemptId = randomUUID();
      const visibilityDeadline = new Date((options.now?.() ?? new Date()).getTime() + 15_000).toISOString();
      await connection.query("INSERT INTO runtime_job_dispatches (id, visibility_deadline) VALUES ($1,$2)", [attemptId, visibilityDeadline]);
      await connection.query(`
        INSERT INTO runtime_jobs (key,kind,entity_id,related_id,due_at,fingerprint,dispatch_id)
        SELECT key,kind,"entityId","relatedId","dueAt",fingerprint,$2 FROM jsonb_to_recordset($1::jsonb)
          AS batch(key text,kind text,"entityId" text,"relatedId" text,"dueAt" timestamptz,fingerprint text)
        ON CONFLICT (key) DO UPDATE SET kind=EXCLUDED.kind, entity_id=EXCLUDED.entity_id, related_id=EXCLUDED.related_id,
          due_at=EXCLUDED.due_at, fingerprint=EXCLUDED.fingerprint, dispatch_id=EXCLUDED.dispatch_id,
          generation=runtime_jobs.generation+1, status='pending', run_id=NULL, attempts=0, last_error_code=NULL, updated_at=now()
      `, [JSON.stringify(jobs), attemptId]);
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const admitted = await Promise.race([
          options.admission.admit(attemptId, visibilityDeadline),
          new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new RuntimeJobAdmissionError()), options.admissionTimeoutMs ?? 3000); })
        ]);
        if (!admitted.runId) throw new RuntimeJobAdmissionError();
        await connection.query("UPDATE runtime_job_dispatches SET run_id=$2 WHERE id=$1", [attemptId, admitted.runId]);
      } catch { throw new RuntimeJobAdmissionError(); }
      finally { if (timer) clearTimeout(timer); }
}
