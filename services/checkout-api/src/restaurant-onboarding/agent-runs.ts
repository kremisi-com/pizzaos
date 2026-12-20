import type { AgentRun, IndividualActor } from "@pizzaos/domain";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { OrderingError } from "../ordering-service";
import { agent, reportContent } from "./agent-reports";

const text = z.string().trim().min(1).max(2000);
export const outcome = z.union([
  z.strictObject({ failed: z.literal(true) }),
  z.strictObject({
    revision: z.string().regex(/^[0-9a-f]{40}$/), summary: text,
    assessments: z.array(z.strictObject({ id: agent, assessment: text })).min(1).max(9)
  }).refine(({ assessments }) => assessments.some(a => a.id === "coordinator")
    && new Set(assessments.map(a => a.id)).size === assessments.length)
]);

type Principal = IndividualActor | { digest: string; emails: string[] };

export async function authorized(db: Pool | PoolClient, principal: Principal) {
  const grant = "digest" in principal
    ? await db.query(`SELECT 1 FROM pizzaos_agent_publisher JOIN pizzaos_agent_reader USING(user_id,email)
        WHERE digest=$1 AND email=ANY($2::text[])`, [principal.digest, principal.emails])
    : await db.query("SELECT 1 FROM pizzaos_agent_reader WHERE user_id=$1 AND email=$2",
      [principal.id, principal.email.toLowerCase()]);
  return grant.rowCount === 1;
}

async function transaction<T>(pool: Pool, principal: Principal, action: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(62188814)");
    if (!await authorized(db, principal)) throw new OrderingError("forbidden", "Accesso riservato.");
    await db.query(`UPDATE pizzaos_agent_runs SET result='{"failed":true}'
      WHERE result IS NULL AND started_at < now() - interval '90 minutes'`);
    const value = await action(db);
    await db.query("COMMIT");
    return value;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally { db.release(); }
}

async function latest(db: PoolClient): Promise<AgentRun | null> {
  const { rows } = await db.query<AgentRun>(`SELECT id, CASE WHEN result IS NOT NULL THEN
    CASE WHEN result ? 'failed' THEN 'failed' ELSE 'completed' END
    WHEN started_at IS NULL THEN 'queued' ELSE 'running' END AS status
    FROM pizzaos_agent_runs ORDER BY created_at DESC LIMIT 1`);
  return rows[0] ?? null;
}

export function agentRun(pool: Pool, actor: IndividualActor, expectedId?: string | null) {
  return transaction(pool, actor, async db => {
    const current = await latest(db);
    if (expectedId !== (current?.id ?? null) || current?.status === "queued" || current?.status === "running") return current;
    await db.query("INSERT INTO pizzaos_agent_runs DEFAULT VALUES");
    return latest(db);
  });
}

type Publisher = { digest: string; emails: string[] };
export function claim(pool: Pool, publisher: Publisher, attempt: string) {
  return transaction(pool, publisher, async db => {
    const existing = await db.query<{ active: boolean }>(
      "SELECT result IS NULL AS active FROM pizzaos_agent_runs WHERE attempt=$1", [attempt]);
    if (existing.rowCount && !existing.rows[0].active) return { state: "closed" };
    if (!existing.rowCount) {
      const current = await latest(db);
      if (current?.status === "running") return { state: "idle" };
      if (current?.status !== "queued") {
        const today = await db.query(`SELECT 1 FROM pizzaos_agent_runs WHERE
          (started_at AT TIME ZONE 'Europe/Rome')::date = (now() AT TIME ZONE 'Europe/Rome')::date LIMIT 1`);
        if (today.rowCount) return { state: "idle" };
        await db.query("INSERT INTO pizzaos_agent_runs DEFAULT VALUES");
      }
      await db.query(`UPDATE pizzaos_agent_runs SET attempt=$1, started_at=clock_timestamp(),
        (base_at,base_content)=(SELECT captured_at,content FROM pizzaos_agent_reports ORDER BY captured_at DESC LIMIT 1) WHERE result IS NULL`, [attempt]);
    }
    const { rows } = await db.query(`SELECT base_content AS content FROM pizzaos_agent_runs WHERE attempt=$1`, [attempt]);
    return { state: "claimed", report: reportContent.parse(rows[0]?.content) };
  });
}

export function finish(pool: Pool, publisher: Publisher, attempt: string, value: z.infer<typeof outcome>) {
  const result = outcome.parse(value);
  return transaction(pool, publisher, async db => {
    const { rows } = await db.query(`SELECT result IS NOT NULL AS closed, result=$2::jsonb AS identical,
      base_content=content AND base_at=(SELECT max(captured_at) FROM pizzaos_agent_reports) AS fresh, content,
      GREATEST(date_trunc('milliseconds',clock_timestamp()),date_trunc('milliseconds',base_at)+interval '1 millisecond') AS captured
      FROM pizzaos_agent_runs LEFT JOIN pizzaos_agent_reports ON captured_at=base_at WHERE attempt=$1`, [attempt, result]);
    const run = rows[0];
    if (!run || run.closed) return { state: run?.identical ? "confirmed" : "conflict" };
    if (!("failed" in result)) {
      if (!run.fresh) {
        await db.query("UPDATE pizzaos_agent_runs SET result=$2 WHERE attempt=$1", [attempt, { failed: true }]);
        return { state: "conflict" };
      }
      const previous = reportContent.parse(run.content);
      const captured: Date = run.captured;
      const agents = previous.agents.map(item => {
        const update = result.assessments.find(a => a.id === item.id);
        return update ? { ...item, assessment: update.assessment, reviewedAt: captured.toISOString(), revision: result.revision } : item;
      });
      const report = reportContent.parse({ ...previous, agents, summary: result.summary, revision: result.revision });
      await db.query("INSERT INTO pizzaos_agent_reports VALUES ($1,$2)", [captured, report]);
    }
    await db.query("UPDATE pizzaos_agent_runs SET result=$2 WHERE attempt=$1", [attempt, result]);
    return { state: "confirmed" };
  });
}
