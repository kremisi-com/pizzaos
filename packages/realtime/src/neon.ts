import { createRealtimeClient, type RealtimeClient } from "@neon/realtime/client";
import type { UpdateSignal } from "@pizzaos/domain";
import type { ConnectUpdates } from "./controller";

const clients = new Map<string, { client: RealtimeClient; subscriptions: number }>();

/** Multiplex subscriptions to one socket per URL; close when its last consumer leaves. */
export const connectNeonUpdates: ConnectUpdates = (access, onChange, onState) => {
  let shared = clients.get(access.url);
  if (!shared) {
    shared = { client: createRealtimeClient({ url: access.url }), subscriptions: 0 };
    clients.set(access.url, shared);
  }
  shared.subscriptions++;
  const subscription = (() => {
    try { return shared.client.subscribe<UpdateSignal>(access.query); }
    catch (error) {
      shared.subscriptions--;
      if (!shared.subscriptions) { shared.client.close(); clients.delete(access.url); }
      throw error;
    }
  })();
  let closed = false;
  const unsubscribe = subscription.onChange(snapshot => {
    if (closed) return;
    onState(snapshot.status);
    if (snapshot.data) onChange(snapshot.data);
  });
  return {
    renew(query) { void subscription.renew(query).catch(() => { if (!closed) onState("error"); }); },
    close() {
      if (closed) return;
      closed = true; unsubscribe(); subscription.unsubscribe();
      shared.subscriptions--;
      if (!shared.subscriptions) { shared.client.close(); clients.delete(access.url); }
    },
  };
};
