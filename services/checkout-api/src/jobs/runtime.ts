import type { Pool } from "pg";
import type { Diagnostics } from "../diagnostics";
import type { OrderingService } from "../ordering-contract";
import type { GroupOrderingService } from "../group/group-service";
import type { OperationalEmailService } from "../operational-emails/contract";
import type { JobOutcome, RuntimeJobKind, RuntimeJobSpec } from "./contract";
import { createExecutionRuntime } from "../execution-runtime";

interface JobContext {
  config?:{authSecret:string};
  pool: Pool;
  service: OrderingService;
  groups: GroupOrderingService;
  emails: OperationalEmailService;
  diagnostics: Diagnostics;
  push?: import("../order-push").OrderPushService;
  memberships?: import("../customer-memberships").CustomerMembershipService;
  tips?: import("../delivery-tips/service").DeliveryTipService;
}
let registered: JobContext | undefined;
let initializing: Promise<void> | undefined;

/** Runtime composition supplies the same authoritative services used by HTTP. */
export function registerRuntimeJobExecutor(context: JobContext): void { registered = context; }
export async function runtimeJobContext(): Promise<JobContext> {
  if (!registered) {
    initializing ??= createExecutionRuntime().then(context => { registerRuntimeJobExecutor(context); });
    try { await initializing; } catch { initializing = undefined; throw new Error("Esecuzione automatica non disponibile."); }
  }
  if (!registered) throw new Error("Esecutore automatico non configurato.");
  return registered;
}

export interface StoredJobRow {
  key: string; kind: RuntimeJobKind; entity_id: string; related_id: string | null;
  due_at: Date | string; fingerprint: string; generation: number; attempts: number;
  status: "pending" | "running" | "done" | "blocked" | "obsolete";
}
export function jobSpec(row: StoredJobRow): RuntimeJobSpec {
  return { key: row.key, kind: row.kind, entityId: row.entity_id, ...(row.related_id ? { relatedId: row.related_id } : {}), dueAt: new Date(row.due_at).toISOString(), fingerprint: row.fingerprint };
}
export async function executeRuntimeJob(context: JobContext, row: StoredJobRow): Promise<JobOutcome> {
  if (row.kind === "customer-membership") {
    if (!context.memberships || !row.related_id) return { status: "blocked", code: "customer_membership_not_configured" };
    return context.memberships.reconcileJob(row.entity_id, row.related_id);
  }
  if (row.kind === "delivery-tip") {
    if (!context.tips) return { status: "blocked", code: "delivery_tips_not_configured" };
    return context.tips.reconcileJob(row.entity_id, row.attempts);
  }
  if (row.kind === "push") {
    if (!context.push) return { status: "blocked", code: "push_not_configured" };
    return context.push.dispatchFor(row.entity_id);
  }
  if (row.kind === "order") return context.service.reconcileJob(row.entity_id, row.attempts);
  if (row.kind === "email") {
    if (!row.related_id) throw new Error("Coda email non valida.");
    return context.emails.dispatchFor(row.entity_id, row.related_id);
  }
  return context.groups.reconcileJob(row.kind, row.entity_id, row.related_id ?? undefined, row.attempts);
}
