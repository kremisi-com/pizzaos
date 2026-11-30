"use client";

import { useEffect, useRef, useState } from "react";
import type { OrderPushApi, OrderPushConfiguration, PushSubscriptionData } from "@pizzaos/domain";
import styles from "./order-push-prompt.module.css";

const dismissed = new Set<string>();
const marker = (accountId: string, orderId: string) => `pizzaos.order-push.dismissed.${encodeURIComponent(accountId)}.${encodeURIComponent(orderId)}`;
function wasDismissed(key: string): boolean {
  try { return dismissed.has(key) || sessionStorage.getItem(key) === "1"; } catch { return dismissed.has(key); }
}
function dismiss(key: string): void {
  dismissed.add(key);
  try { sessionStorage.setItem(key, "1"); } catch { /* In-memory dismissal remains available. */ }
}
function ios(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
}
function standalone(): boolean {
  return window.matchMedia?.("(display-mode: standalone)").matches === true || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
function applicationKey(value: string): ArrayBuffer {
  const decoded = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(decoded, character => character.charCodeAt(0)).buffer;
}
function subscriptionData(value: PushSubscription): PushSubscriptionData {
  const json = value.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error("Iscrizione non disponibile.");
  return { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } };
}
interface Prepared { configuration: OrderPushConfiguration; registration: ServiceWorkerRegistration | null; home: boolean; }
export interface OrderPushPromptProps {
  api: OrderPushApi;
  accountId: string;
  storeId: string;
  orderId: string;
  recovery?: boolean;
}

/** Receives only a confirmed order reference; permission is requested exclusively from the user's click. */
export function OrderPushPrompt({ api, accountId, storeId, orderId, recovery = false }: OrderPushPromptProps) {
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = useRef(0);
  const key = marker(accountId, orderId);
  useEffect(() => {
    const generation = ++current.current;
    setPrepared(null); setHidden(false); setBusy(false); setError("");
    const home = ios() && !standalone();
    if (recovery && !(ios() && standalone()) || wasDismissed(home ? `${key}.home` : key) || !window.isSecureContext
      || !home && (!("Notification" in window) || !("PushManager" in window) || !("serviceWorker" in navigator))
      || "Notification" in window && Notification.permission === "denied") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function prepare() {
      // On iOS the installation guidance is available even before the notification APIs exist.
      const registration = home ? null : await navigator.serviceWorker.register("/order-push-sw.js", { scope: "/" });
      if (registration && !registration.active) await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error("Notifiche non disponibili.")), 8000); })
      ]);
      const subscription = await registration?.pushManager.getSubscription();
      const configuration = await api.configuration(storeId, subscription?.endpoint);
      if (current.current === generation && configuration.enabled && configuration.publicKey && !configuration.subscribed) {
        setPrepared({ configuration, registration, home });
      }
    }
    void prepare().catch(() => { /* An unavailable provider never interrupts ordering. */ }).finally(() => { if (timer) clearTimeout(timer); });
    return () => { current.current = generation + 1; if (timer) clearTimeout(timer); };
  }, [accountId, api, key, recovery, storeId]);

  function activate(): void {
    if (!prepared?.registration || busy || !prepared.configuration.publicKey) return;
    const generation = current.current;
    let permission: Promise<NotificationPermission>;
    try {
      // Do not await setup, network calls or service-worker readiness before this user gesture.
      permission = Notification.permission === "granted" ? Promise.resolve("granted") : Notification.requestPermission();
    } catch { setError("Non è stato possibile attivare le notifiche. Riprova."); return; }
    setBusy(true); setError("");
    const registration = prepared.registration;
    const publicKey = prepared.configuration.publicKey;
    void permission.then(async result => {
      if (current.current !== generation) return;
      if (result === "denied") { setHidden(true); return; }
      if (result !== "granted") return;
      const subscription = await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationKey(publicKey) });
      if (current.current !== generation) return;
      await api.subscribe(storeId, subscriptionData(subscription));
      if (current.current === generation) { dismiss(key); setHidden(true); }
    }).catch(() => {
      if (current.current === generation) setError("Non è stato possibile attivare le notifiche. Riprova.");
    }).finally(() => { if (current.current === generation) setBusy(false); });
  }

  if (!prepared || hidden) return null;
  return <aside className={styles.banner} aria-label="Notifiche ordine">
    <p>Attiva le notifiche per restare aggiornato in tempo reale sul tuo ordine</p>
    {prepared.home ? <>
      <p>Su iPhone e iPad apri il sito in Safari, tocca Condividi e scegli Aggiungi alla schermata Home. Apri il sito dalla Home e vai in Ordini per attivare le notifiche.</p>
      <div className={styles.actions}><button type="button" className={styles.secondary} onClick={() => { dismiss(`${key}.home`); setHidden(true); }}>Non ora</button></div>
    </> : <div className={styles.actions}>
      <button type="button" className={styles.primary} disabled={busy} onClick={activate}>Ok</button>
      <button type="button" className={styles.secondary} disabled={busy} onClick={() => { dismiss(key); setHidden(true); }}>Non ora</button>
    </div>}
    {error && <p className={styles.error} role="alert">{error}</p>}
  </aside>;
}
