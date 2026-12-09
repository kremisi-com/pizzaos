"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./cart-prices.module.css";

const dismissalKey = "pizzaos.cart-price-offer-dismissed";

function wasDismissed(offer: string) {
  try { return sessionStorage.getItem(dismissalKey) === offer; } catch { return false; }
}

function PriceDialog({ label, onDismiss, children }: { label: string; onDismiss?: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);

  return <dialog ref={ref} className={styles.dialog} aria-label={label} onCancel={event => {
    event.preventDefault();
    onDismiss?.();
  }}>
    {children}
  </dialog>;
}

export function CartPriceTimer({ expiresAt, token, canExtend, busy, expired, expiredPricing, onCloseExpiry, onExtend, onRetry, error }: {
  expiresAt: string;
  token: string;
  canExtend: boolean;
  busy: boolean;
  expired: boolean;
  expiredPricing?: ReactNode;
  onCloseExpiry?: () => void;
  onExtend: () => void;
  onRetry?: () => void;
  error?: string;
}) {
  const offer = `${token}:${expiresAt}`;
  const deadline = Date.parse(expiresAt);
  const [dismissed, setDismissed] = useState(() => wasDismissed(offer));
  const [remainingSeconds, setRemainingSeconds] = useState(() => Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
  useEffect(() => {
    if (expired) return;
    const tick = () => setRemainingSeconds(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    const timer = setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, [deadline, expired]);
  function dismissOffer() {
    setDismissed(true);
    try { sessionStorage.setItem(dismissalKey, offer); } catch { /* Tab storage can be unavailable. */ }
  }

  const seconds = expired ? 0 : remainingSeconds;
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  const countdown = `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
  const remaining = [
    minutes > 0 ? `${minutes} ${minutes === 1 ? "minuto" : "minuti"}` : "",
    remainder > 0 ? `${remainder} ${remainder === 1 ? "secondo" : "secondi"}` : "",
  ].filter(Boolean).join(" e ");

  return <>
    <span className={styles.timerPill}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="9" cy="20" r="1.5" />
        <circle cx="17" cy="20" r="1.5" />
        <path d="M3 4h2l2.4 10.4a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H7" />
      </svg>
      <time dateTime={expiresAt} role="timer" aria-label="Tempo residuo della garanzia prezzi">{countdown}</time>
    </span>
    {seconds > 0 && seconds <= 180 && canExtend && !dismissed &&
      <PriceDialog key="offer" label="Proroga garanzia prezzi" onDismiss={dismissOffer}>
        <p>I prezzi del carrello sono garantiti ancora per {remaining}. Puoi mantenerli per altri 5 minuti.</p>
        {error && <p role="alert">{error}</p>}
        <div className={styles.dialogActions}>
          <button type="button" onClick={dismissOffer}>Chiudi</button>
          {onRetry
            ? <button type="button" className={styles.primary} onClick={onRetry}>Riprova verifica prezzi</button>
            : <button type="button" className={styles.primary} onClick={onExtend} disabled={busy}>Proroga di 5 minuti</button>}
        </div>
      </PriceDialog>}
    {expiredPricing &&
      <PriceDialog key="expiry" label="Garanzia scaduta" onDismiss={onCloseExpiry}>
        {expiredPricing}
        {error && <p role="alert">{error}</p>}
        {onCloseExpiry && <div className={styles.dialogActions}><button type="button" onClick={onCloseExpiry} disabled={busy}>Chiudi</button></div>}
      </PriceDialog>}
  </>;
}
