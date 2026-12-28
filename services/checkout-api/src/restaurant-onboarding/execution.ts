import type { ExecutionChange, ExecutionEvent, ExecutionState, IndividualActor } from "@pizzaos/domain";
import type { Pool, PoolClient } from "pg";
import type { z } from "zod";
import { agentTransaction } from "./agent-runs";
import { reportContent } from "./agent-reports";
import { conflict, executionChange, snapshot, transition, workInput, type Change } from "./execution-policy";

type Publisher = { digest: string; emails: string[] };

async function read(db: PoolClient) {
  const { rows: [report] } = await db.query("SELECT content FROM pizzaos_agent_reports ORDER BY captured_at DESC LIMIT 1");
  const tasks = report ? reportContent.parse(report.content).tasks : [];
  const { rows: history } = await db.query<ExecutionEvent>(`SELECT revision,operation,content AS value,
    to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at,
    to_char(created_at AT TIME ZONE 'Europe/Rome','YYYY-MM-DD') AS day
    FROM pizzaos_agent_execution ORDER BY revision DESC`);
  // Check intermediate imports too, so reverting a changed task cannot restore consent.
  const { rows } = await db.query<{ id: string }>(`WITH grants AS (
    SELECT content->>'id' AS id,max(created_at) AS since FROM pizzaos_agent_execution
    WHERE content->>'stage'='authorized' GROUP BY 1
  ), current_tasks AS (
    SELECT jsonb_array_elements(content->'tasks') AS item FROM
      (SELECT content FROM pizzaos_agent_reports ORDER BY captured_at DESC LIMIT 1) latest
  )
  SELECT id FROM grants JOIN current_tasks ON item->>'id'=id
    WHERE EXISTS (SELECT 1 FROM pizzaos_agent_reports WHERE captured_at>since
      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(content->'tasks') t WHERE t=item))`);
  const { rows: [clock] } = await db.query<{ now: Date; day: string; hour: number }>(`
    WITH t AS (SELECT clock_timestamp() AS instant)
    SELECT instant AS now, to_char(instant AT TIME ZONE 'Europe/Rome','YYYY-MM-DD') AS day,
      extract(hour FROM instant AT TIME ZONE 'Europe/Rome')::int AS hour FROM t`);
  return { state: snapshot(tasks, history, clock.day, clock.hour, new Set(rows.map(r => r.id))), clock };
}

export function execution(pool: Pool, actor: IndividualActor, change?: ExecutionChange): Promise<ExecutionState>;
export function execution(pool: Pool, actor: Publisher, change?: z.infer<typeof workInput>): Promise<ExecutionState>;
export function execution(pool: Pool, actor: IndividualActor | Publisher, input?: Change) {
  return agentTransaction(pool, actor, async db => {
    const { state, clock } = await read(db);
    if (!input) return state;
    const change = ("digest" in actor ? workInput : executionChange).parse(input);
    if (state.history.some(e => e.operation === change.operation)) conflict();
    const value = transition(state, change);
    await db.query("INSERT INTO pizzaos_agent_execution(revision,operation,created_at,content) VALUES ($1,$2,$3,$4)",
      [(state.history[0]?.revision ?? 0) + 1, change.operation, clock.now, value]);
    return (await read(db)).state;
  });
}

// The release endpoint only answers yes/no for the exact task, PR and reviewed commit.
export async function executionPermits(pool: Pool, emails: string[], target: { id: string; pr: number; head: string }) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(62188814)");
    const grant = await db.query(`SELECT 1 FROM pizzaos_agent_publisher JOIN pizzaos_agent_reader
      USING(user_id,email) WHERE email=ANY($1::text[])`, [emails]);
    if (grant.rowCount !== 1) return false;
    const { state } = await read(db);
    return !state.paused && state.tasks.some(({ task, current, eligible, waiting }) =>
      task.id === target.id && eligible && !waiting.length && current?.stage === "verified" &&
      current.pr === target.pr && current.head === target.head);
  } finally {
    try { await db.query("ROLLBACK"); } finally { db.release(); }
  }
}
