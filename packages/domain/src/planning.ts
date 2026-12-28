import type { AgentId } from "./restaurant-onboarding";

export const automaticCategories = ["Grafica", "Test", "Documentazione", "Pulizia del codice"] as const;
export type Category = typeof automaticCategories[number];
export type Vision = { goals: string; priorities: string; constraints: string };
export type Limits = { total: number; reviews: number; interventions: number; proposals: number; categories: Category[] };
export type Finding = {
  title: string; criterion: string; goal: string; reason: string; proof: string; agent: AgentId;
  priority: "P0" | "P1" | "P2" | "P3";
  category: Category | "Altro";
  risk: "light" | "standard" | "critical" | "uncertain";
};
export type Proposal = Finding & {
  id: string; parent: string; vision: number; decision: "auto" | "pending" | "approved" | "deferred" | "rejected" | "blocked";
};
export type Assessment = { agent: AgentId; review: boolean; reason: string };
export type Exploration = {
  id: string; agent: AgentId; goal: string; reason: string; title: string; head: string;
  vision: number; votes: Assessment[];
};
export type PlanningValue = { vision: Vision } | { limits: Limits } | { proposal: Proposal } | { review: Exploration };
export type PlanningEvent = { revision: number; at: string; operation: string; value: PlanningValue };
export interface Planning {
  vision: Vision; visionRevision: number; limits: Limits; limitsRevision: number;
  history: PlanningEvent[]; reviews: Exploration[]; proposals: (Proposal & { revision: number })[];
  reviewsToday: number; interventionsToday: number; reviewOpen: boolean; interventionOpen: boolean;
  version: number; catalog: string;
}
export type PlanningCommand =
  | { action: "vision"; vision: Vision }
  | { action: "limits"; limits: Limits }
  | { action: "approve" | "reject" | "defer"; id: string; vision: number }
  | { action: "edit"; id: string; vision: number; title: string; criterion: string };
