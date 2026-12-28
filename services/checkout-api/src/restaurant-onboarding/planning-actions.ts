import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { ExecutionChange, ExecutionEvent, ExecutionState, PlanningValue, Proposal } from "@pizzaos/domain";
import type { z } from "zod";
import { agent } from "./agent-reports";
import { inProgress, transition, type workInput } from "./execution-policy";
import { conflict, duplicate, forbidden, hasGoal, newProposal, normalized } from "./planning";

type Entry = ExecutionEvent["value"] | { planning: PlanningValue };
export type PlanChange = ExecutionChange | z.infer<typeof workInput>;
const generated = (rev: number) => "T0" + String(rev).padStart(9,"0");

export function apply(state: ExecutionState, change: PlanChange): Entry[] {
  const plan = state.planning;
  const next = plan.version + 1;
  const running = state.tasks.some(t => inProgress(t.current));
  const entry = (proposal: Proposal) => ({ planning: { proposal } });
  if (change.action === "vision") {
    if (change.expected !== plan.visionRevision || isDeepStrictEqual(change.vision,plan.vision) ||
      !change.vision.goals.split("\n").every(g => g.trim().length > 0)) conflict();
    return [{ planning: { vision:change.vision } }];
  }
  if (change.action === "limits") {
    if (change.expected !== plan.limitsRevision || isDeepStrictEqual(change.limits,plan.limits)) conflict();
    return [{ planning: { limits:change.limits } }];
  }
  if (change.action === "review" || change.action === "reassess") {
    if (state.paused || !state.open || running || change.catalog !== plan.catalog ||
      change.policy !== state.policy || change.expected !== plan.version ||
      change.vision !== plan.visionRevision || !hasGoal(plan,change.goal)) conflict();
    if (change.action === "review") {
      const { votes, title, head, reason, goal, agent: owner } = change;
      if (!plan.reviewOpen || !agent.options.every(id => id === "coordinator" || votes.some(v => v.agent === id)) ||
        !votes.some(v => v.review && v.agent === owner) ||
        plan.reviews.some(r => r.vision === change.vision && r.head === head && normalized(r.title) === normalized(title))) conflict();
      const id = generated(next);
      return [{ id, stage:"running", agent:owner, risk:"light", readOnly:true, corrections:0,
        scope:reviewScope(id,change.vision) },
        { planning:{ review:{ id, agent:owner, title, reason, goal, head, votes, vision:change.vision } } }];
    }
  }
  if ("vision" in change) {
    const row = state.tasks.find(r => r.task.id === change.id);
    const item = plan.proposals.find(p => p.id === change.id);
    if (!row || !item || change.vision !== plan.visionRevision ||
      (change.action !== "reassess" && change.expected !== item.revision) ||
      (row.current && row.revision > item.revision) || item.decision === "rejected") conflict();
    const { revision, ...p } = item;
    if (!revision) conflict();
    if (change.action === "reject") return [entry({ ...p, decision:"rejected" })];
    if (p.decision === "blocked") conflict();
    if (change.action === "defer") return [entry({ ...p, decision:"deferred" })];
    if (change.action === "reassess") {
      if (p.vision === change.vision) conflict();
      const updated = { ...p, vision:change.vision, goal:change.goal, reason:change.reason };
      return [entry({ ...updated, decision:change.relevant && !forbidden(updated) ? (p.decision === "deferred" ? "deferred" : "pending") : "blocked" })];
    }
    if (change.action === "edit") {
      const edit = { ...p, title:change.title, criterion:change.criterion };
      if (state.tasks.some(r => r.task.id !== p.id && duplicate(edit,r.task))) conflict();
      return [entry({ ...edit, decision:forbidden(edit) ? "blocked" : "pending" })];
    }
    if (change.action !== "approve" || p.vision !== change.vision || !["pending","deferred"].includes(p.decision) ||
      forbidden(p) || state.tasks.some(t => t.task.id !== p.id && duplicate(t.task,p))) conflict();
    return [entry({ ...p, decision:"approved" })];
  }
  const value = transition(state, change);
  if (change.action !== "inspect" || !change.findings) return [value];
  if (change.findings.length > plan.limits.proposals) conflict();
  return [value, ...change.findings.map((f,i) => {
    if (change.findings?.slice(0,i).some(other => duplicate(f,other))) conflict();
    return entry(newProposal(state, change.id, generated(next+i+1),f));
  })];
}


export function reviewScope(id: string, vision: number) {
  return createHash("sha256").update(JSON.stringify([id,vision])).digest("hex");
}
