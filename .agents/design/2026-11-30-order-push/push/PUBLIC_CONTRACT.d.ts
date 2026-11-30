import type { IndividualActor, OrderPushConfiguration, PushSubscriptionData } from "@pizzaos/domain";

/** Server-authenticated context, never supplied by request JSON. */
export interface PushContext { actor: IndividualActor | null; origin: string; sessionId: string; }
export interface PushPayload { title: string; body: string; orderId: string; tag: string; }
export type PushJobOutcome = { status: "done" } | { status: "wait"; nextAttemptAt: string } | { status: "blocked"; code: string };
export interface OrderPushService {
  /** Returns subscription status only for endpoint + current session, or throws for invalid identity/store. */
  configuration(context: PushContext, storeId: string, endpoint?: string): Promise<OrderPushConfiguration>;
  /** Idempotently enrolls an explicitly consenting browser. Never replays prior order transitions. */
  subscribe(context: PushContext, storeId: string, subscription: PushSubscriptionData): Promise<{id: string}>;
  /** Stops future deliveries to the authenticated browser subscription. */
  unsubscribe(context: PushContext, storeId: string, endpoint: string): Promise<void>;
  /** Server-only logout hook, invalidates every binding for the ended session. */
  deactivateSession(sessionId: string): Promise<void>;
  /** Claims work durably, sends outside the order lock, checks live session and returns bounded retry outcome. */
  dispatchFor(subscriptionId: string): Promise<PushJobOutcome>;
}
