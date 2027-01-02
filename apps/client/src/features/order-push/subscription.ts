import type { OrderPushApi } from "@pizzaos/domain";

function applicationKey(value: string) {
  const decoded = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(decoded, character => character.charCodeAt(0));
}

function matches(subscription: PushSubscription, key: Uint8Array) {
  const current = subscription.options?.applicationServerKey;
  if (!current || current.byteLength !== key.length) return false;
  const bytes = new Uint8Array(current);
  return key.every((value, i) => value === bytes[i]);
}

/** A reused host may still have the Pilot subscription. Never disclose its endpoint to Production. */
export async function deviceConfiguration(api: OrderPushApi, storeId: string, device?: PushSubscription | null) {
  if (process.env.NEXT_PUBLIC_PIZZAOS_PRODUCTION !== "1" || !device) return api.configuration(storeId, device?.endpoint);
  const config = await api.configuration(storeId);
  if (!config.enabled || !config.publicKey || !matches(device, applicationKey(config.publicKey))) {
    return { ...config, subscribed: false };
  }
  return api.configuration(storeId, device.endpoint);
}

/** Only an explicit activation may renew an incompatible device subscription. */
export async function activateDevice(manager: PushManager, publicKey: string) {
  const key = applicationKey(publicKey);
  const previous = await manager.getSubscription();
  const isolated = process.env.NEXT_PUBLIC_PIZZAOS_PRODUCTION === "1";
  if (previous) {
    if (!isolated || matches(previous, key)) return previous;
    if (!await previous.unsubscribe()) throw new Error("Notifiche non disponibili.");
  }
  const subscription = await manager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  if (isolated && !matches(subscription, key)) throw new Error("Notifiche non disponibili.");
  return subscription;
}
