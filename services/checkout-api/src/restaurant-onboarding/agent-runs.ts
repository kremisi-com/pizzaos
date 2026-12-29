import { invalidateDuplicates } from "./planning";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Vision, AgentRun, IndividualActor } from "@pizzaos/domain";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { OrderingError } from "../ordering-service";
import { agent, reportContent, task } from "./agent-reports";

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

export async function agentTransaction<T>(pool: Pool, principal: Principal, action: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(62188814)");
    if (!await authorized(db, principal)) throw new OrderingError("forbidden", "Accesso riservato.");

    const value = await action(db);
    await db.query("COMMIT");
    return value;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally { db.release(); }
}

async function transaction<T>(pool: Pool, principal: Principal, action: (db: PoolClient) => Promise<T>) {
  return agentTransaction(pool, principal, async db => {
    await db.query(`UPDATE pizzaos_agent_runs SET result='{"failed":true}'
      WHERE result IS NULL AND started_at < now() - interval '90 minutes'`);
    return action(db);
  });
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

const sheetTask = task.extend({
  id: z.string().regex(/^T(?:\d{3}|[1-9]\d{3,})$/).refine(id => id !== "T000"),
  priority: z.enum(["P0", "P1", "Futuro"])
}).refine(item => new Set([item.owner, ...item.collaborators]).size === item.collaborators.length + 1
  && ![item.title, item.dependencies, item.id === "T052"
    ? item.criterion.replaceAll("50 / 200 / 500", "#").replaceAll("500 / 2.500 / 10.000", "#")
    : item.criterion].some(value =>
    /@|(?:\d[\s()./\u2010-\u2015-]*){7}\d|(?:sk-|Bearer |postgres(?:ql)?:\/\/)\S+|[a-f0-9]{64}/i.test(value)));
export const roadmapInput = z.strictObject({
  expected: z.string().regex(/^[a-f0-9]{64}$/),
  modifiedAt: z.iso.datetime({ precision: 3 }),
  tasks: z.array(sheetTask).min(77)
});

export function roadmap(pool: Pool, publisher: Publisher, input?: z.infer<typeof roadmapInput>) {
  return transaction(pool, publisher, async db => {
    const { rows: [base] } = await db.query<{ content: unknown; stamp: string; captured: Date }>(
      "SELECT content, captured_at::text AS stamp, GREATEST(date_trunc('milliseconds',clock_timestamp())," +
      "date_trunc('milliseconds',captured_at)+interval '1 millisecond') AS captured " +
      "FROM pizzaos_agent_reports ORDER BY captured_at DESC LIMIT 1");
    if (!base) throw new OrderingError("service_unavailable", "Rapporto non disponibile.");
    const report = reportContent.parse(base.content);
    const { rows: [source] } = await db.query<{ modified: Date | null }>(
      "SELECT max(modified_at) AS modified FROM pizzaos_agent_roadmap_versions");
    const modifiedAt = source.modified?.toISOString();
    const version = createHash("sha256").update(JSON.stringify([base.stamp, base.content, modifiedAt])).digest("hex");
    if (!input) return { version, tasks: report.tasks, modifiedAt };
    const ids = new Set(input.tasks.map(item => item.id));
    const required = Array.from({ length: 77 }, (_, i) => "T" + String(i + 1).padStart(3, "0"));
    if (ids.size !== input.tasks.length || required.some(id => !ids.has(id))
      || input.tasks.some(item => item.dependencies.match(/T\d+/g)?.some(id => !ids.has(id) || id === item.id))) {
      return { state: "invalid" };
    }
    const assignments = new Map(report.tasks.map(item => [item.id, item]));
    const tasks = input.tasks.map(item => {
      const current = assignments.get(item.id);
      return current ? { ...item, owner: current.owner, collaborators: current.collaborators } : item;
    });
    const unchanged = isDeepStrictEqual(tasks, report.tasks);
    if (unchanged && input.modifiedAt === modifiedAt) return { state: "confirmed" };
    if (version !== input.expected || (modifiedAt && input.modifiedAt <= modifiedAt)
      || Date.parse(input.modifiedAt) > base.captured.getTime()) return { state: "conflict" };
    // Missing IDs are a deletion only if the caller actually saw them.
    if (report.tasks.some(item => !ids.has(item.id))) return { state: "invalid" };
    if ((await latest(db))?.status === "running") return { state: "busy" };
    await db.query("INSERT INTO pizzaos_agent_roadmap_versions VALUES ($1)", [input.modifiedAt]);
    if (!unchanged) {
      const next = reportContent.parse({ ...report, tasks });
      await invalidateDuplicates(db, tasks);
      await db.query("INSERT INTO pizzaos_agent_reports VALUES ($1,$2)", [base.captured, next]);
    }
    return { state: "confirmed" };
  });
}

async function withObjectives(db:PoolClient, attempt:string, content:unknown) {
  const report = reportContent.parse(content);
  const { rows:[row] } = await db.query<{ vision:Vision }>(`SELECT content->'planning'->'vision' AS vision
    FROM pizzaos_agent_execution WHERE content->'planning' ? 'vision'
    AND created_at <= (SELECT started_at FROM pizzaos_agent_runs WHERE attempt=$1)
    ORDER BY revision DESC LIMIT 1`, [attempt]);
  if (row) report.objectives = [...row.vision.goals.split("\n"),row.vision.priorities,row.vision.constraints];
  return report;
}

export function claim(pool: Pool, publisher: Publisher, attempt: string) {
  return transaction(pool, publisher, async db => {
    const existing = await db.query<{ active: boolean }>(
      "SELECT result IS NULL AS active FROM pizzaos_agent_runs WHERE attempt=$1", [attempt]);
    if (existing.rowCount && !existing.rows[0].active) return { state: "closed" };
    if (!existing.rowCount) {
      // A new local analysis must not start between the final check and Windows entering S4.
      const sleep = await db.query(`SELECT 1 FROM pizzaos_agent_power WHERE contact->>'reason'='ready'
        AND (contact->>'observedAt')::timestamptz > clock_timestamp() - interval '45 seconds'`);
      if (sleep.rowCount) return { state: "idle" };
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
    return { state: "claimed", report: await withObjectives(db,attempt,rows[0]?.content) };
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
      const previous = await withObjectives(db,attempt,run.content);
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
