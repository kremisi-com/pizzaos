import type { PushSubscriptionData } from "@pizzaos/domain";
import type { OrderPushPayload } from "./payload";

export interface OrderPushSubscription {
  marketing?: true;
  riderId?: string;
  generation?: string;
  id: string; customerId: string; storeId: string; origin: string; sessionId: string;
  subscription: PushSubscriptionData; active: boolean; createdAt: string;
}
export interface OrderPushMessage {
  assignmentVersion?: string;
  subscriptionGeneration?: string;
  id: string; key: string; subscriptionId: string; orderId: string; payload: OrderPushPayload;
  status: "pending" | "sent" | "skipped" | "blocked"; attempts: number; createdAt: string;
  nextAttemptAt: string | null; claim: string | null; leaseUntil: string | null; lastError: string | null;
}
export interface OrderPushState { subscriptions: OrderPushSubscription[]; messages: OrderPushMessage[]; }
