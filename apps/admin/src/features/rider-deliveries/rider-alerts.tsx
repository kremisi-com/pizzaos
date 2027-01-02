import type { OrderPushApi, RiderLoad } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import styles from "./rider-deliveries.module.css";

export function RiderAlerts({ api, loads, soundVersion }: { soundVersion: number; api: OrderPushApi; loads: RiderLoad[] }) {
  const audio = useRef<AudioContext | null>(null);
  const lastSignal = useRef(soundVersion);
  const previous = useRef<Set<string> | null>(null);
  const [pending, setPending] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => () => {
    void audio.current?.close();
    audio.current = null;
  }, []);
  useEffect(() => {
    const ids = new Set(loads.flatMap(load => load.orderIds));
    const old = previous.current;
    previous.current = ids;
    const fresh = lastSignal.current !== soundVersion;
    lastSignal.current = soundVersion;
    if (!fresh) return;
    const context = audio.current;
    if (!old || !context || context.state !== "running" || document.visibilityState !== "visible" ||
      ![...ids].some(id => !old.has(id))) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.1, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.45);
    oscillator.frequency.value = 740;
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.45);
  }, [loads, soundVersion]);

  async function activate() {
    setPending(true);
    setError(false);
    try {
      if ("AudioContext" in window) {
        audio.current ??= new AudioContext();
        void audio.current.resume().catch(() => undefined);
      }
      if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) ||
        await Notification.requestPermission() !== "granted") throw new Error();
      await navigator.serviceWorker.register("/rider-push.js");
      const registration = await navigator.serviceWorker.ready;
      for (const load of loads) {
        const existing = await registration.pushManager.getSubscription();
        const production = process.env.NEXT_PUBLIC_PIZZAOS_PRODUCTION === "1";
        const config = await api.configuration(load.storeId, production ? undefined : existing?.endpoint);
        if (!config.enabled || !config.publicKey) throw new Error();
        if (!production && config.subscribed) continue;
        const key = Uint8Array.from(atob(config.publicKey.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
        const matches = (value: PushSubscription) => {
          const bytes = new Uint8Array(value.options?.applicationServerKey ?? new ArrayBuffer(0));
          return key.length === bytes.length && key.every((byte, i) => byte === bytes[i]);
        };
        let subscription = existing;
        if (production && existing) {
          if (matches(existing)) {
            if ((await api.configuration(load.storeId, existing.endpoint)).subscribed) continue;
          } else {
            if (!await existing.unsubscribe()) throw new Error();
            subscription = null;
          }
        }
        subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        if (production && !matches(subscription)) throw new Error();
        const keys = subscription.toJSON().keys;
        if (!keys?.auth || !keys.p256dh) throw new Error();
        await api.subscribe(load.storeId, { endpoint: subscription.endpoint, keys: { auth: keys.auth, p256dh: keys.p256dh } });
      }
      setEnabled(true);
    } catch { setError(true); }
    finally { setPending(false); }
  }
  return enabled ? null : <div className={styles.actions}>
    <button className={styles.button} type="button" disabled={pending} onClick={() => void activate()}>Attiva notifiche</button>
    {error && <span role="status">Notifiche temporaneamente non disponibili.</span>}
  </div>;
}
