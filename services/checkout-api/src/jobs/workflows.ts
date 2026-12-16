import {expireDemand} from "../checkout-demand";
import { sleep, RetryableError } from "workflow";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { executeRuntimeJob, runtimeJobContext, type StoredJobRow } from "./runtime";
import type { JobOutcome } from "./contract";

export async function demandExpiryWorkflow(time:string){
  "use workflow";
  await sleep(new Date(time));
  await aggregateExpired();
}
async function aggregateExpired(){
  "use step";
  const {pool,config}=await runtimeJobContext();
  if(!config)throw new Error("Configurazione mancante.");
  await expireDemand(pool,config.authSecret);
}

/** A dispatcher is admitted before COMMIT; aborted transactions leave harmless orphans. */
export async function transactionDispatchWorkflow(attemptId: string, visibilityDeadline: string, epoch = 0): Promise<void> {
  "use workflow";
  for (let index = 0; index < 64; index++) {
    try {
      let batch = await readDispatch(attemptId);
      if (batch === null) {
        await sleep(new Date(visibilityDeadline));
        batch = await readDispatch(attemptId);
      }
      if (batch === null) return;
      for (const job of batch) await startRuntimeChild(job.key, job.generation, 0);
      return;
    } catch { await sleep("15m"); }
  }
  await continueDispatch(attemptId, visibilityDeadline, epoch + 1);
}

async function continueDispatch(attemptId: string, visibilityDeadline: string, epoch: number): Promise<void> {
  "use step";
  try { await start(transactionDispatchWorkflow, [attemptId, visibilityDeadline, epoch], { experimental_hook: { token: `runtime-dispatch:${attemptId}:${epoch}` } }); }
  catch (error) { if (!(error instanceof HookConflictError)) throw new RetryableError("Ripresa lavoro automatico non disponibile.", { retryAfter: "15m" }); }
}

async function readDispatch(attemptId: string): Promise<{ key: string; generation: number }[] | null> {
  "use step";
  try {
    const { pool } = await runtimeJobContext();
    const dispatch = await pool.query("SELECT id FROM runtime_job_dispatches WHERE id=$1", [attemptId]);
    if (!dispatch.rowCount) return null;
    const result = await pool.query<{ key: string; generation: number }>("SELECT key,generation FROM runtime_jobs WHERE dispatch_id=$1 AND status='pending' ORDER BY key", [attemptId]);
    return result.rows;
  } catch { throw new RetryableError("Lettura lavoro automatico non disponibile.", { retryAfter: "30s" }); }
}

async function startRuntimeChild(key: string, generation: number, epoch: number): Promise<void> {
  "use step";
  try {
    let runId: string;
    try { runId = (await start(runtimeJobWorkflow, [key, generation, epoch], { experimental_hook: { token: `runtime-job:${key}:${generation}:${epoch}` } })).runId; }
    catch (error) { if (error instanceof HookConflictError && error.conflictingRunId) runId = error.conflictingRunId; else throw error; }
    const { pool } = await runtimeJobContext();
    await pool.query("UPDATE runtime_jobs SET run_id=$3 WHERE key=$1 AND generation=$2 AND status IN ('pending','running')", [key, generation, runId]);
  } catch {
    throw new RetryableError("Avvio lavoro automatico non disponibile.", { retryAfter: "30s" });
  }
}

/** Runs are bounded; unresolved work continues without accumulating an unbounded event log. */
export async function runtimeJobWorkflow(key: string, generation: number, epoch = 0): Promise<void> {
  "use workflow";
  let first: { dueAt: string } | null | undefined;
  for (let index = 0; index < 64 && first === undefined; index++) {
    try { first = await readJob(key, generation); } catch { await sleep("15m"); }
  }
  if (first === undefined) { await startRuntimeChild(key, generation, epoch + 1); return; }
  if (!first) return;
  await sleep(new Date(first.dueAt));
  for (let index = 0; index < 64; index++) {
    let outcome: JobOutcome;
    try { outcome = await runJob(key, generation); }
    catch { await sleep("15m"); continue; }
    if (outcome.status !== "wait") return;
    await sleep(new Date(outcome.nextAttemptAt));
  }
  await startRuntimeChild(key, generation, epoch + 1);
}

async function readJob(key: string, generation: number): Promise<{ dueAt: string } | null> {
  "use step";
  try {
    const { pool } = await runtimeJobContext();
    const result = await pool.query<StoredJobRow>("SELECT * FROM runtime_jobs WHERE key=$1 AND generation=$2 AND status IN ('pending','running')", [key, generation]);
    return result.rows[0] ? { dueAt: new Date(result.rows[0].due_at).toISOString() } : null;
  } catch { throw new RetryableError("Lettura lavoro automatico non disponibile.", { retryAfter: "30s" }); }
}

async function runJob(key: string, generation: number): Promise<JobOutcome> {
  "use step";
  const context = await runtimeJobContext();
  try {
    const result = await context.pool.query<StoredJobRow>("UPDATE runtime_jobs SET status='running',updated_at=now() WHERE key=$1 AND generation=$2 AND status IN ('pending','running') RETURNING *", [key, generation]);
    const row = result.rows[0];
    if (!row) return { status: "done" };
    context.diagnostics.record("job_started", { operation: `job_${row.kind}`, jobId: key });
    const outcome = await executeRuntimeJob(context, row);
    const status = outcome.status === "wait" ? "running" : outcome.status;
    const finalized = await context.pool.query("UPDATE runtime_jobs SET status=$3,due_at=COALESCE($4,due_at),attempts=attempts+1,last_error_code=$5,updated_at=now() WHERE key=$1 AND generation=$2 AND status IN ('pending','running') RETURNING key", [key, generation, status, outcome.status === "wait" ? outcome.nextAttemptAt : null, outcome.status === "blocked" ? outcome.code : null]);
    if (!finalized.rowCount) return { status: "done" };
    return outcome;
  } catch (error) {
    context.diagnostics.report(error, { operation: "durable_job", jobId: key, code: "job_failed", category: "dependency" });
    throw new RetryableError("Lavoro automatico temporaneamente non disponibile.", { retryAfter: "30s" });
  }
}
