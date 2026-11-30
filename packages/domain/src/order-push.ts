/** Browser-owned Web Push subscription; never contains an account identity. */
export interface PushSubscriptionData {
  readonly endpoint: string;
  readonly keys: { readonly p256dh: string; readonly auth: string };
}

/** Subscription status refers to this endpoint and the current authenticated session. */
export interface OrderPushConfiguration {
  readonly enabled: boolean;
  readonly publicKey: string | null;
  readonly subscribed: boolean;
}

/** Operational order notifications, independent of checkout and payment commands. */
export interface OrderPushApi {
  configuration(storeId: string, endpoint?: string): Promise<OrderPushConfiguration>;
  subscribe(storeId: string, subscription: PushSubscriptionData): Promise<void>;
  unsubscribe(storeId: string, endpoint: string): Promise<void>;
}
