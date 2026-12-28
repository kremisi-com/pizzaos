import type { PoolClient } from "pg";
import { createHash, randomUUID } from "node:crypto";
import { automaticCategories, type AgentReport, type ExecutionEvent, type ExecutionState,
  type Finding, type Limits, type Planning, type PlanningEvent, type Proposal, type Vision } from "@pizzaos/domain";
import { z } from "zod";
import { agent } from "./agent-reports";
import { OrderingError } from "../ordering-service";

const text = z.string().trim().min(1).max(1200);
const title = text.max(160);
const number = z.int().nonnegative();
const id = z.string().regex(/^T\d+$/);
const base = { expected: number, operation: z.uuid() };
const choice = { ...base, id, vision: number };
const size = z.int().min(0).max(26);
const vision = z.strictObject({ goals: text, priorities: text, constraints: text });
const limits = z.strictObject({ total: size, reviews: size, interventions: size, proposals: size,
  categories: z.array(z.enum(automaticCategories)).max(4).refine(values => new Set(values).size === values.length) });
export const ownerPlan = [
  z.strictObject({ ...base, action: z.literal("vision"), vision }),
  z.strictObject({ ...base, action: z.literal("limits"), limits }),
  z.strictObject({ ...choice, action: z.enum(["approve","reject","defer"]) }),
  z.strictObject({ ...choice, action: z.literal("edit"), title, criterion: text })
] as const;
const hash = z.string().regex(/^[0-9a-f]{64}$/);
export const finding = z.strictObject({
  title, criterion: text, goal: text, reason: text, proof: text, agent,
  priority: z.enum(["P0","P1","P2","P3"]), category: z.enum([...automaticCategories,"Altro"]),
  risk: z.enum(["light","standard","critical","uncertain"])
});
const vote = z.strictObject({ agent, review: z.boolean(), reason: text });
const planner = { ...base, policy: number, catalog: hash, vision: number };
export const reviewRequest = z.strictObject({ ...planner, action: z.literal("review"), title, goal: text, reason: text, agent,
  head: z.string().regex(/^[0-9a-f]{40}$/), votes: z.array(vote).length(agent.options.length - 1) });
export const reassess = z.strictObject({ ...planner, action: z.literal("reassess"), id, goal: text, reason: text,
  relevant: z.boolean(), independent: z.literal(true) });

const initial: Vision = {
  goals: "Prima pizzeria reale operativa quotidianamente in produzione\nPiattaforma affidabile, sicura e gestibile\nPreparazione commerciale e presentazione ad altre pizzerie\nCompletamento dei requisiti funzionali\nScalabilità ed evoluzione",
  priorities: "P0 · Prima pizzeria reale\nP1 · Affidabilità, sicurezza e preparazione commerciale\nP2 · Requisiti funzionali\nP3 · Scalabilità ed evoluzione",
  constraints: "Dare precedenza ai rischi immediati per dati, sicurezza e operatività, poi ai prerequisiti di P0. A parità di impatto privilegiare le attività che ne sbloccano altre e il lavoro già avviato."
};
const defaults: Limits = { total: 16, reviews: 4, interventions: 12, proposals: 3, categories: [...automaticCategories] };
type Task = AgentReport["tasks"][number];
export function conflict(): never {
  throw new OrderingError("revision_conflict", "Lo stato è cambiato o l’azione non è consentita. Verifica prima di riprovare.");
}
export function normalized(s: string) {
  return s.toLowerCase().normalize("NFKD").replace(/\p{M}/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
}
export const duplicate = (a: Pick<Task,"title"|"criterion">, b: Pick<Task,"title"|"criterion">) =>
  normalized(a.title) === normalized(b.title) || normalized(a.criterion) === normalized(b.criterion);
export function forbidden(item: Finding) {
  return item.risk === "critical" || item.risk === "uncertain" ||
    /\b(produzione|production|permess\w*|credenzial\w*|pagament\w*|stripe|oauth|segreti|password|dati personali|accessi|autorizz\w*|token|invii|deploy|rilascio|costi|agent[ei]|coordinatore)\b/i
      .test([item.title,item.criterion,item.proof,item.reason].join(" "));
}
export function automatic(item: Finding, config: Limits) {
  return !forbidden(item) && item.risk === "light" && item.category !== "Altro" && config.categories.includes(item.category);
}
export function project(history: PlanningEvent[], executions: ExecutionEvent[], sheets: Task[], day: string, hour: number): Planning {
  const v = history.find(e => "vision" in e.value);
  const l = history.find(e => "limits" in e.value);
  const settings = l && "limits" in l.value ? l.value.limits : defaults;
  const reviews: Planning["reviews"] = [];
  const proposals: Planning["proposals"] = [];
  for (const { value, revision } of history) {
    if ("review" in value) reviews.push(value.review);
    if ("proposal" in value && !proposals.some(p => p.id === value.proposal.id)) proposals.push({ ...value.proposal, revision });
  }
  const starts = executions.filter(e => e.day === day && "stage" in e.value && e.value.stage === "running");
  const reviewsToday = starts.filter(({ value }) => "id" in value && reviews.some(r => r.id === value.id)).length;
  const interventionsToday = starts.length - reviewsToday;
  const open = hour >= 8 && hour < 21 && starts.length < settings.total;
  return { history, vision: v && "vision" in v.value ? v.value.vision : initial, visionRevision: v?.revision ?? 0,
    limits: settings, limitsRevision: l?.revision ?? 0, reviews, proposals, reviewsToday, interventionsToday,
    reviewOpen: open && reviewsToday < settings.reviews, interventionOpen: open && interventionsToday < settings.interventions,
    version: Math.max(history[0]?.revision ?? 0, executions[0]?.revision ?? 0),
    catalog: createHash("sha256").update(JSON.stringify(sheets)).digest("hex") };
}

// Run under the same advisory lock as the import. A later undo cannot restore consent.
export async function invalidateDuplicates(db:PoolClient, tasks:Task[]) {
  const { rows } = await db.query<{ revision:number; content:{ planning?:{ proposal?:Proposal }; id?:string; stage?:string } }>(
    "SELECT revision,content FROM pizzaos_agent_execution ORDER BY revision DESC");
  let revision = rows[0]?.revision ?? 0;
  const seen = new Set<string>();
  for (const { content } of rows) {
    if (content.id && ["completed","blocked","revoked"].includes(content.stage ?? "")) seen.add(content.id);
    const p = content.planning?.proposal;
    if (!p || seen.has(p.id)) continue;
    seen.add(p.id);
    if (["blocked","rejected"].includes(p.decision) || !tasks.some(t => duplicate(t,p))) continue;
    await db.query("INSERT INTO pizzaos_agent_execution VALUES ($1,$2,clock_timestamp(),$3)",
      [++revision,randomUUID(),{ planning:{ proposal:{ ...p,decision:"blocked" } } }]);
  }
}

export function additionalTasks(plan: Planning, sheets: Task[]): Task[] {
  return [...plan.reviews,...plan.proposals].map((p): Task => {
    if (sheets.some(t => t.id === p.id)) conflict();
    return { id:p.id, title:p.title, criterion:"criterion" in p ? p.criterion : p.reason,
      owner:p.agent, collaborators:[], priority:"priority" in p ? p.priority : "P1",
      dependencies:"—", status:"Da avviare" };
  });
}
export function hasGoal(plan: Planning, goal: string) {
  return plan.vision.goals.split("\n").some(s => s.trim() === goal);
}
export function newProposal(state: ExecutionState, parent: string, id: string, f: Finding): Proposal {
  const plan = state.planning;
  if (!hasGoal(plan,f.goal) || !normalized(f.title) || !normalized(f.criterion) ||
    state.tasks.some(t => duplicate(t.task,f) || t.task.id === id)) conflict();
  return { ...f, parent, id, vision:plan.visionRevision, decision:forbidden(f) ? "blocked"
    : automatic(f,plan.limits) ? "auto" : "pending" };
}
