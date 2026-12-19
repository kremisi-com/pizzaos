"use client";

import { useEffect, useRef } from "react";
import type { OrderPushApi } from "@pizzaos/domain";
import { OrderPushPrompt } from "../order-push";
import styles from "./order-confirmation.module.css";

/** Presentation of an authoritatively submitted order, never a payment in progress. */
export function OrderConfirmation({ orderId, storeId, accountId, pushApi, simulatedCard, awaitingAcceptance = true }: {
  orderId: string; storeId: string; accountId?: string; pushApi?: OrderPushApi; simulatedCard?: boolean; awaitingAcceptance?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, [orderId]);

  return <>
    <main className={styles.page} aria-labelledby="order-confirmation-title">
      <div className={styles.content}>
        <span className={styles.check} aria-hidden="true"><svg viewBox="0 0 48 48" fill="none"><path d="m12 24 8 8 17-18" /></svg></span>
        <h1 id="order-confirmation-title" ref={heading} tabIndex={-1}>Ordine inviato</h1>
        {simulatedCard && <p className={styles.status}>Pagamento simulato</p>}
        {awaitingAcceptance && <p className={styles.status}>Il ristorante deve ancora accettarlo.</p>}
        <p className={styles.description}>Segui lo stato aggiornato nei tuoi ordini.</p>
        <div className={styles.actions}>
          <a className={styles.primary} href={`/ordina/ordini#ordine-${encodeURIComponent(orderId)}`}>Segui l&apos;ordine</a>
          <a className={styles.secondary} href="/ordina#il-menu">Menu</a>
        </div>
      </div>
    </main>
    {!simulatedCard && pushApi && accountId && <OrderPushPrompt key={`${accountId}-${orderId}`} api={pushApi} accountId={accountId} storeId={storeId} orderId={orderId} />}
  </>;
}
