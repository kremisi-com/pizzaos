import type { AgentReport, IndividualActor } from "@pizzaos/domain";
import type { Pool } from "pg";
import { z } from "zod";
import { OrderingError } from "../ordering-service";

const text = z.string().trim().min(1).max(2000);
export const agent = z.enum(["coordinator", "product", "tech", "qa", "security", "operations", "payments", "business", "marketing"]);
export const task = z.strictObject({
  id: z.string().regex(/^T\d+$/), title: text, owner: agent, collaborators: z.array(agent),
  priority: z.enum(["P0", "P1", "P2", "P3", "Futuro"]), criterion: text, dependencies: text,
  status: z.enum(["Da decidere", "In corso", "Da avviare", "Completata", "Condizionale"])
});
export const reportContent = z.strictObject({
  revision: z.string().regex(/^[0-9a-f]{8,40}$/),
  summary: text, objectives: z.array(text).min(1),
  agents: z.array(z.strictObject({ id: agent, name: text, mission: text, assessment: text, reviewedAt: z.iso.datetime().optional(), revision: text.optional() })).length(agent.options.length),
  tasks: z.array(task)
}).refine(value => new Set(value.agents.map(item => item.id)).size === value.agents.length
  && new Set(value.tasks.map(item => item.id)).size === value.tasks.length);

const reader = "FROM pizzaos_agent_reader WHERE user_id = $1 AND email = $2";
const identity = (actor: IndividualActor) => [actor.id, actor.email.toLowerCase()];

export async function canReadAgents(pool: Pool, actor: IndividualActor) {
  return (await pool.query(`SELECT 1 ${reader}`, identity(actor))).rowCount === 1;
}

// The caller checks the current superadmin role before this account-specific grant.
export async function readAgentReports(pool: Pool, actor: IndividualActor): Promise<AgentReport[]> {
  const { rows } = await pool.query<{ captured_at: Date | null; content: unknown }>(
    `SELECT captured_at, content FROM (SELECT 1 ${reader}) AS authorized
     LEFT JOIN pizzaos_agent_reports ON true ORDER BY captured_at DESC`, identity(actor));
  if (!rows.length) throw new OrderingError("forbidden", "Accesso riservato.");
  return rows.flatMap(row => {
    if (!row.captured_at) return [];
    const result = reportContent.safeParse(row.content);
    if (!result.success) throw new OrderingError("service_unavailable", "Rapporto non disponibile.");
    return [{ capturedAt: row.captured_at.toISOString(), ...result.data }];
  });
}
