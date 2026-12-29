import { createHash } from "node:crypto";
import { executionBlocks, type AgentReport, type ExecutionEvent, type ExecutionRecord, type ExecutionState } from "@pizzaos/domain";
import { z } from "zod";
import { automatic, conflict, duplicate, finding, ownerPlan, project, additionalTasks, reviewRequest, reassess } from "./planning";
import type { PlanningEvent } from "@pizzaos/domain";
import { agent } from "./agent-reports";
import { delegationFor } from "./execution-delegation";

const sha = z.string().regex(/^[a-f0-9]{40}$/);
const base = { operation: z.uuid(), expected: z.int().nonnegative() };
const reference = { ...base, id: z.string().regex(/^T\d+$/), scope: z.string().regex(/^[a-f0-9]{64}$/) };
const manual = z.union([
  z.strictObject({ ...base, action: z.enum(["pause", "resume"]) }),
  z.strictObject({ ...reference, action: z.enum(["authorize", "revoke"]) })
]);

export const executionChange = z.union([manual, ...ownerPlan]);
const worker = { ...reference, policy: z.int().nonnegative() };
const checks = { head: sha, tests: z.literal(true), independent: z.literal(true) };
const actions = z.discriminatedUnion("action", [
  z.strictObject({ ...worker, action: z.literal("start"), agent, risk: z.enum(["light", "standard"]),
    scopeChecked: z.literal(true), readOnly: z.boolean() }),
  z.strictObject({ ...worker, action: z.literal("block"), reason: z.enum(executionBlocks) }),
  z.strictObject({ ...worker, action: z.literal("correct") }),
  z.strictObject({ ...worker, action: z.literal("verify"), equivalence: z.literal(true).optional(), ...checks, pr: z.int().positive(), ci: z.int().positive() }),
  z.strictObject({ ...worker, action: z.literal("complete"), pr: z.int().positive(), head: sha,
    release: sha, run: z.int().positive(), online: z.literal(true) }),
  z.strictObject({ ...worker, action: z.literal("inspect"), findings: z.array(finding).max(26).optional(), ...checks, readOnly: z.literal(true) })
]);

export const workInput = z.discriminatedUnion("action", [...actions.options, reviewRequest, reassess]);
export type Change = z.infer<typeof actions> | z.infer<typeof manual>;
type Task = AgentReport["tasks"][number];

function dependencies(task: Task, tasks: Task[]) {
  if (task.dependencies === "—") return [];
  const deps = new Set<string>();
  for (const token of task.dependencies.split(",")) {
    const match = /^T(\d{3,6})(?:[–-]T(\d{3,6}))?$/.exec(token.trim());
    if (!match) return [task.dependencies];
    const start = Number(match[1]), end = Number(match[2] ?? match[1]);
    if (end < start || end - start >= tasks.length) return [task.dependencies];
    for (let i = start; i <= end; i++) deps.add("T" + String(i).padStart(3, "0"));
  }
  return [...deps];
}

function prerequisites(task: Task, tasks: Task[]) {
  const resolved = new Set<string>();
  const path = new Set([task.id]);
  function completed(id: string): boolean {
    if (path.has(id)) return false;
    if (resolved.has(id)) return true;
    const previous = tasks.find(t => t.id === id);
    if (!previous || previous.status !== "Completata") return false;
    path.add(id);
    const valid = dependencies(previous, tasks).every(completed);
    path.delete(id);
    if (valid) resolved.add(id);
    return valid;
  }
  return dependencies(task, tasks).filter(id => !completed(id));
}

export const inProgress = (record?: ExecutionRecord) => record &&
  ["running", "correction", "verified"].includes(record.stage);

export function snapshot(sheets: Task[], history: ExecutionEvent[], day: string, hour: number, changed: Set<string>, events: PlanningEvent[] = []): ExecutionState {
  const planning = project(events, history, sheets, day, hour);
  const tasks = [...sheets, ...additionalTasks(planning, sheets)];
  const policy = history.find(event => "paused" in event.value);
  const paused = Boolean(policy && "paused" in policy.value && policy.value.paused);
  const today = history.filter(e => e.day === day && "stage" in e.value && e.value.stage === "running").length;
  return { planning, policy: policy?.revision ?? 0, paused, today, history, open: planning.interventionOpen || planning.reviewOpen,
    tasks: tasks.map(task => {
      const proposal = planning.proposals.find(p => p.id === task.id);
      const review = planning.reviews.find(r => r.id === task.id);
      const item = proposal ?? review;
      const delegation = item ? undefined : delegationFor(task);
      const requirements = review ? [review.id, planning.visionRevision]
        : item ? [task, item, planning.visionRevision] : [task, delegation];
      const scope = createHash("sha256").update(JSON.stringify(requirements)).digest("hex");
      const event = history.find(e => "id" in e.value && e.value.id === task.id);
      const grant = proposal && ["auto","approved"].includes(proposal.decision);
      const invalid = item && (item.vision !== planning.visionRevision || (proposal && (
        sheets.some(t => duplicate(proposal,t)) || (proposal.decision === "auto" && (!automatic(proposal,planning.limits) || events.some(e => e.revision > proposal.revision && "limits" in e.value && !automatic(proposal,e.value.limits)))))));
      const last = event && "id" in event.value ? event.value : undefined;
      const renewed = proposal && proposal.revision > (event?.revision ?? 0);
      const old: ExecutionRecord | undefined = renewed ? grant ? { id:task.id, scope, stage:"authorized", corrections:0 } : undefined : last;
      const eligible = item ? !invalid && Boolean(review || grant)
        : delegation?.kind !== "human" && ["In corso", "Da avviare"].includes(task.status) && task.priority !== "Futuro";
      const current: ExecutionRecord | undefined = old && ((item ? (invalid || old.scope !== scope) && (inProgress(old) || old.stage === "authorized") : old.scope !== scope && (eligible || old.stage !== "completed" || task.status !== "Completata"))
          || ((inProgress(old) || old.stage === "authorized") && changed.has(task.id)))
        ? { ...old, stage: "blocked", reason: "Requisiti modificati" } : old;
      // Only local preparation is independent. Downstream checks always traverse the original graph.
      const waiting = delegation?.kind === "mixed" && delegation.preparationOnly
        ? dependencies(task, sheets).filter(id => !sheets.some(t => t.id === id))
        : prerequisites(task, tasks);
      return { task, delegation, eligible, scope, revision: renewed ? proposal.revision : event?.revision ?? 0,
        current, waiting };
    }) };
}


export function transition(state: ExecutionState, change: Change): ExecutionEvent["value"] {
  if (!("id" in change)) {
    const paused = change.action === "pause";
    if (change.expected !== state.policy || paused === state.paused) conflict();
    return { paused };
  }
  const row = state.tasks.find(r => r.task.id === change.id);
  if (!row || row.scope !== change.scope || row.revision !== change.expected) conflict();
  const { task, current } = row;
  const active = inProgress(current);
  const proposal = state.planning.proposals.find(p => p.id === task.id);
  const review = state.planning.reviews.find(p => p.id === task.id);
  const queued = current?.stage === "authorized";
  if (change.action === "authorize") {
    if (proposal || review || !row.eligible || row.waiting.length || active || queued ||
      (current?.stage === "completed" && current.scope === row.scope)) conflict();
    return { id: change.id, scope: row.scope, stage: "authorized", corrections: 0,
      ...(row.delegation?.kind === "mixed" ? { partial: true as const } : {}) };
  }
  if (!current || !(active || queued)) conflict();
  if (change.action === "revoke") return { ...current, stage: "revoked" };
  if (!("policy" in change) || change.policy !== state.policy || state.paused) conflict();
  if (change.action === "block") return { ...current, stage: "blocked", reason: change.reason };
  if (!row.eligible || row.waiting.length) conflict();
  if (change.action === "start") {
    if (review || (proposal && (change.readOnly || (proposal.decision === "auto" && change.risk !== "light")))) conflict();
    if (row.delegation?.kind === "mixed" && !change.readOnly) conflict();
    if (row.delegation?.kind === "agent" && row.delegation.readOnly !== change.readOnly) conflict();
    if (!queued || !state.planning.interventionOpen || state.tasks.some(t => inProgress(t.current))
      || ![task.owner, ...task.collaborators].includes(change.agent)) conflict();
    return { ...current, stage: "running", agent: change.agent, risk: change.risk, readOnly: change.readOnly };
  }
  if (!active) conflict();
  if (change.action === "complete") {
    if (current.stage !== "verified" || current.pr !== change.pr || current.head !== change.head) conflict();
    return { ...current, stage: "completed", run: change.run, release: change.release };
  }
  if (change.action === "correct") {
    if (current.readOnly !== false) conflict();
    if (current.corrections >= 2) return { ...current, stage: "blocked", reason: "Due correzioni fallite" };
    return { id: current.id, scope: current.scope, agent: current.agent, risk: current.risk, readOnly: false,
      corrections: current.corrections + 1, stage: "correction" };
  }
  if (current.stage === "verified") conflict();
  if (change.action === "inspect") {
    if (current.readOnly !== true || (review ? !change.findings || change.head !== review.head : Boolean(change.findings))) conflict();
    return { ...current, stage: "completed", head: change.head };
  }
  if (current.readOnly !== false) conflict();
  if (proposal?.category === "Pulizia del codice" && !change.equivalence) conflict();
  if (state.history.some(e => "id" in e.value && e.value.id !== task.id && e.value.pr === change.pr)) conflict();
  return { ...current, stage: "verified", pr: change.pr, head: change.head, ci: change.ci };
}
