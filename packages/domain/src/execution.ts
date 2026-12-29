import type { Planning, PlanningCommand } from "./planning";
import type { AgentId, AgentReport } from "./restaurant-onboarding";

export const executionBlocks = ["Rischio critico", "Requisiti incerti", "Fuori perimetro",
  "Conflitto con altri lavori", "Verifiche fallite", "Due correzioni fallite",
  "Requisiti modificati", "Prove insufficienti"] as const;
export type ExecutionStage = "authorized" | "running" | "correction" | "verified" | "completed" | "revoked" | "blocked";
export type ExecutionChange = { operation: string; expected: number } & (
  PlanningCommand |
  { action: "pause" | "resume" } |
  { action: "authorize" | "revoke"; id: string; scope: string }
);
export interface ExecutionRecord {
  id: string;
  scope: string;
  stage: ExecutionStage;
  reason?: typeof executionBlocks[number];
  agent?: AgentId;
  risk?: "light" | "standard";
  readOnly?: boolean;
  partial?: true;
  corrections: number;
  pr?: number;
  head?: string;
  ci?: number;
  release?: string;
  run?: number;
}
export interface ExecutionEvent {
  revision: number;
  at: string;
  operation: string;
  day: string;
  value: ExecutionRecord | { paused: boolean };
}
export type TaskDelegation =
  | { kind: "human"; human: string }
  | { kind: "mixed"; human: string; criterion: string; preparationOnly?: true }
  | { kind: "agent"; readOnly: boolean };

export interface ExecutionState {
  planning: Planning;
  paused: boolean;
  policy: number;
  today: number;
  open: boolean;
  history: ExecutionEvent[];
  tasks: {
    task: AgentReport["tasks"][number];
    scope: string;
    revision: number;
    current?: ExecutionRecord;
    delegation?: TaskDelegation;
    eligible: boolean;
    waiting: string[];
  }[];
}
