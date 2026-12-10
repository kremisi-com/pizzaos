/** Server-owned work descriptions. Payloads contain opaque resource IDs only. */
export type RuntimeJobKind = "order" | "group-payment" | "group-checkout" | "group-settlement" | "email" | "push" | "customer-membership" | "delivery-tip";

export interface RuntimeJobSpec {
  key: string;
  kind: RuntimeJobKind;
  entityId: string;
  relatedId?: string;
  dueAt: string;
  fingerprint: string;
}

export type JobOutcome = { status: "done" } | { status: "wait"; nextAttemptAt: string } | { status: "blocked"; code: string };

export interface DurableAdmission {
  admit(attemptId: string, visibilityDeadline: string): Promise<{ runId: string }>;
}

export interface RuntimeJobExecutor {
  execute(job: RuntimeJobSpec): Promise<JobOutcome>;
}
