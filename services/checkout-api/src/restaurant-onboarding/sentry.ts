import { isDeepStrictEqual } from "node:util";
import { sentryDecision, sentryBlocks, sentryDiagnoses, sentryStages, sentryResults, type IndividualActor } from "@pizzaos/domain";
import type { Pool } from "pg";
import { z } from "zod";
import { OrderingError } from "../ordering-service";
import { authorized } from "./agent-runs";

const revision = z.int().positive();
const sha = z.string().regex(/^[0-9a-f]{40}$/);
const result = z.enum(sentryResults).nullable();
const mode = z.enum(["monitor", "assisted", "automatic"]);
const observation = z.strictObject({
  issue: z.string().regex(/^PIZZAOS-BACKEND-[A-Z0-9]{1,8}$/),
  severity: z.enum(["error", "fatal"]).nullable(),
  eventsInTwoHours: z.int().nonnegative().nullable(),
  observedAt: z.iso.datetime().nullable(),
  diagnosis: z.enum(sentryDiagnoses),
  stage: z.enum(sentryStages),
  prs: z.array(revision).max(20),
  head: sha.nullable(),
  tests: result, ci: result, run: revision.nullable(), release: sha.nullable(),
  pathSucceeded: z.boolean().nullable(), clean30m: z.boolean().nullable(),
  blocks: z.array(z.enum(sentryBlocks)).max(sentryBlocks.length)
}).refine(value => (value.eventsInTwoHours === null || value.observedAt !== null)
  && new Set(value.prs).size === value.prs.length
  && (value.stage !== "Risolta" || (value.pathSucceeded && value.clean30m && value.release && !value.blocks.length)));

export const candidate = z.strictObject({ pr: revision, head: sha });
const approval = z.strictObject({ approved: candidate, expected: revision, observationRevision: revision });
const content = z.union([z.strictObject({ mode }), approval, observation.safeExtend({ policy: revision })]);
export const reportInput = z.strictObject({ expected: revision, previous: revision.nullable(), observation });
export const changeInput = z.union([z.strictObject({ expected: revision, mode }), approval]);
type Publisher = { digest: string; emails: string[] };
type Entry = { revision: number; at: string; value: z.infer<typeof content> };

function snapshot(history: Entry[]) {
  const config = history.find(event => "mode" in event.value);
  if (!config || !("mode" in config.value)) throw Error("Sentry");
  return { mode: config.value.mode, revision: config.revision, history };
}

async function state(pool: Pool, principal: IndividualActor | Publisher | null,
  input?: z.infer<typeof reportInput> | z.infer<typeof changeInput>, emails: string[] = []) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(62188814)");
    if (!principal && !(await db.query("SELECT 1 FROM pizzaos_agent_publisher JOIN pizzaos_agent_reader USING(user_id,email) WHERE email=ANY($1::text[])", [emails])).rowCount) {
      throw new OrderingError("forbidden", "Accesso riservato.");
    }
    if ((principal && !await authorized(db, principal)) || (input && (!principal || ("digest" in principal) !== ("observation" in input)))) {
      throw new OrderingError("forbidden", "Accesso riservato.");
    }
    const rows = await db.query<{ revision: number; created_at: Date; content: unknown }>(
      "SELECT * FROM pizzaos_sentry_events ORDER BY revision DESC");
    const history = rows.rows.map(row => ({
      revision: row.revision, at: row.created_at.toISOString(), value: content.parse(row.content)
    }));
    const current = snapshot(history);
    if (input) {
      const value = "observation" in input ? { ...input.observation, policy: input.expected }
        : "approved" in input ? input : { mode: input.mode };
      const last = history.find(event => "issue" in value
        ? "issue" in event.value && event.value.issue === value.issue
        : "approved" in value ? "approved" in event.value && event.value.approved.pr === value.approved.pr
        : "mode" in event.value);
      if (("approved" in input && (current.mode !== "assisted"
        || sentryDecision(current, input.approved)?.revision !== input.observationRevision))
        || current.revision !== input.expected || ("previous" in input && input.previous !== (last?.revision ?? null))) {
        throw new OrderingError("revision_conflict", "Verifica lo stato e riprova.");
      }
      if (!isDeepStrictEqual(value, last?.value)) {
        const next = history[0].revision + 1;
        const inserted = await db.query<{ created_at: Date }>(
          "INSERT INTO pizzaos_sentry_events(revision,content) VALUES ($1,$2) RETURNING created_at", [next, value]);
        history.unshift({ revision: next, at: inserted.rows[0].created_at.toISOString(), value });
      }
    }
    await db.query("COMMIT");
    const updated = snapshot(history);
    if (!principal || !("digest" in principal)) return updated;
    const seen = new Set<string>();
    const latest = history.filter(({ value }) => {
      if ("mode" in value) return value === history.find(row => "mode" in row.value)?.value;
      if (!("issue" in value) || seen.has(value.issue)) return false;
      seen.add(value.issue);
      return true;
    });
    const allowed = latest.flatMap(({ value }) => {
      if (!("issue" in value)) return [];
      const pr = value.prs.at(-1);
      const head = value.head;
      return pr && head && sentryDecision(updated, { pr, head })?.allowed ? [{ pr, head }] : [];
    });
    return { ...updated, history: latest, allowed };
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally { db.release(); }
}

export function sentryState(pool: Pool, principal: IndividualActor | Publisher,
  input?: z.infer<typeof reportInput> | z.infer<typeof changeInput>) {
  return state(pool, principal, input);
}

export async function permits(pool: Pool, target: z.infer<typeof candidate>, emails: string[]) {
  const current = await state(pool, null, undefined, emails);
  return sentryDecision(current, target)?.allowed === true;
}
