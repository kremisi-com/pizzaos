/** Admission must complete before the application transaction commits. Inputs contain opaque identifiers only. */
export interface Admission { admit(attemptId: string, visibilityDeadline: string): Promise<{ runId: string }>; }
export type Outcome = { status: "done" } | { status: "wait"; nextAttemptAt: string } | { status: "blocked"; code: string };
