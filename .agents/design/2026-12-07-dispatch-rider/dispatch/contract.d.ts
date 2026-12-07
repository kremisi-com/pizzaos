import type { IndividualOrder } from "@pizzaos/domain";

export interface DeliveryDispatchOptions {
  status: IndividualOrder["status"];
  riders: { id: string; name: string }[];
  suggestedRiderId: string | null;
  assignment: DispatchAssignment | null;
}

export interface DispatchAssignment {
  riderId: string;
  assignedAt: string;
}

/** Conferma esplicita della partenza rispetto all'assegnazione osservata. */
export interface DeliveryDispatchAction {
  action: "dispatch";
  riderId: string | null;
  expectedAssignment: DispatchAssignment | null;
}
