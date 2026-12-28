export const defaultPowerPlan = {
  enabled: true, wake: "08:00", start: "23:00", idle: 30, warning: 60, interval: 15, cutoff: 60
};
export type PowerPlan = typeof defaultPowerPlan;
export const powerReasons = ["sync", "disabled", "day", "hold", "waiting", "input", "windows",
  "codex", "work", "unknown", "warning", "cancelled", "ready"] as const;
export type PowerContact = {
  observedAt: string;
  revision: number;
  reason: typeof powerReasons[number];
};
export interface PowerState {
  plan: PowerPlan;
  revision: number;
  night: string;
  hold: boolean;
  now: string;
  busy: boolean;
  contact: PowerContact | null;
}
export type PowerChange = { expected: PowerPlan; patch: Partial<PowerPlan> }
  | { night: string; hold: boolean; expected: boolean };
