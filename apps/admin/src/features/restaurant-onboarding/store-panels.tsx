"use client";

import type { RestaurantStoreOverview } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useEffect, useRef, useState } from "react";
import { billingLabels, errorMessage, formatDate, openStripePage, stripeLabels } from "./presentation";
import type { RestaurantBillingApi } from "./billing-contract";
import { RestaurantBillingManagement } from "./billing-management";
import { StoreRenewalActions } from "./renewal-actions";
import { CommercialControls } from "./commercial-controls";
import { RestaurantInvoices } from "./restaurant-invoices";
import styles from "./restaurant-onboarding.module.css";

const stripeDescriptions = {
  not_connected: "Collega Stripe per ricevere i pagamenti degli ordini sul conto della pizzeria.",
  action_required: "Stripe ha bisogno di altri dati per completare il collegamento.",
  verifying: "Stripe sta verificando i dati della pizzeria.",
  ready: "La pizzeria può ricevere i pagamenti con carta tramite Stripe.",
  restricted: "Stripe ha limitato gli incassi con carta. Controlla cosa serve per ripristinarli."
} as const;

interface PanelProps {
  overview: RestaurantStoreOverview | null;
  reading: boolean;
  error: string;
  onRefresh: () => void;
  isSuperadmin: boolean;
}

export function StoreBillingNotice({ overview, subscriptionHref }: {
  overview: RestaurantStoreOverview | null;
  subscriptionHref?: string;
}) {
  if (!overview?.canManage || (overview.billingStatus !== "grace" && overview.billingStatus !== "suspended")) return null;
  const grace = overview.billingStatus === "grace";
  return <aside className={grace ? styles.billingWarning : styles.billingSuspended} role="status">
    <span>
      <strong>{grace ? "Rinnovo non riuscito." : "Nuovi ordini sospesi."}</strong>
      {grace && overview.graceEndsAt && <> Tolleranza fino al {formatDate(overview.graceEndsAt)}.</>}
    </span>
    {subscriptionHref && <a href={subscriptionHref}>Gestisci pagamento in Abbonamento</a>}
  </aside>;
}

function useStripeRedirect() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(false);
  const launching = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function launch(action: () => Promise<{ url: string }>) {
    if (launching.current) return;
    launching.current = true;
    setPending(true);
    setError("");
    try {
      const { url } = await action();
      if (mounted.current) openStripePage(url);
    } catch (failure) {
      if (mounted.current) setError(errorMessage(failure));
    } finally {
      launching.current = false;
      if (mounted.current) setPending(false);
    }
  }
  return { pending, error, launch };
}

export function StoreStripePanel({ overview, reading, error, onRefresh, isSuperadmin, onConnect, interrupted }: PanelProps & {
  onConnect: (mode: "new" | "existing") => Promise<{ url: string }>;
  interrupted?: boolean;
}) {
  const stripe = useStripeRedirect();
  const status = overview?.connectStatus;
  const canConnect = overview?.canManage && !isSuperadmin;
  return <section className={styles.card}>
    <h2>Stripe per gli ordini</h2>
    {interrupted && status !== "ready" && <p role="status">Collegamento Stripe interrotto. Puoi riprendere da qui.</p>}
    {(error || stripe.error) && <p className={styles.error} role="alert">{error || stripe.error}</p>}
    {reading && <p role="status">Aggiornamento dello stato Stripe…</p>}
    {overview?.simulatedCard && <p>Carte simulate attive.{canConnect && status === "not_connected" && " Puoi collegare Stripe sandbox per provare il pagamento con Stripe."}</p>}
    {overview && !overview.simulatedCard && !status && <p>Collegamento Stripe gestito per la sede pilota.</p>}
    {status && <>
      <p><strong>{stripeLabels[status]}</strong></p>
      {!overview?.simulatedCard && <p>{stripeDescriptions[status]}</p>}
      {canConnect && status === "not_connected" && <div className={styles.actions}>
        <Button type="button" disabled={stripe.pending || reading || Boolean(error)} onClick={() => void stripe.launch(() => onConnect("existing"))}>Collega un conto esistente</Button>
        <Button type="button" variant="secondary" disabled={stripe.pending || reading || Boolean(error)} onClick={() => void stripe.launch(() => onConnect("new"))}>Apri un conto Stripe</Button>
      </div>}
      {canConnect && (status === "action_required" || status === "restricted") &&
        <div className={styles.actions}>
          <Button type="button" disabled={stripe.pending || reading || Boolean(error)} onClick={() => void stripe.launch(() => onConnect("new"))}>Continua su Stripe</Button>
          {status === "restricted" && <Button type="button" variant="secondary" disabled={stripe.pending || reading || Boolean(error)}
            onClick={() => void stripe.launch(() => onConnect("existing"))}>Ricollega il conto</Button>}
        </div>}
      {canConnect && status === "ready" && <p><a href="https://dashboard.stripe.com/" target="_blank" rel="noreferrer">Apri il pannello Stripe</a></p>}
      {!canConnect && status !== "ready" && <p>Il titolare della pizzeria può completare il collegamento.</p>}
    </>}
    {stripe.pending && <p role="status">Apertura di Stripe…</p>}
    {(!overview || status) && !reading && <Button type="button" variant="secondary" disabled={stripe.pending} onClick={onRefresh}>{error ? "Riprova" : "Aggiorna stato Stripe"}</Button>}
  </section>;
}

export function StoreSubscriptionPanel({ overview, reading, error, onRefresh, isSuperadmin, storeId, api, onOverview }: PanelProps & {
  storeId: string;
  api: RestaurantBillingApi;
  onOverview: (overview: RestaurantStoreOverview) => void;
}) {
  const canManageBilling = overview?.canManageBilling === true && !isSuperadmin;
  return <div className={styles.storeSection}>
    <section className={styles.card}>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {reading && <p role="status">Aggiornamento dell’abbonamento…</p>}
      {overview?.billingStatus && overview.canManage && <>
        <h2>{overview.commercial ? "Abbonamento" : "Grow"}</h2>
        <dl className={styles.metrics}>
          <div><dt>Stato</dt><dd>{billingLabels[overview.billingStatus]}</dd></div>
          {overview.periodEndsAt && <div><dt>{overview.renews ? "Prossimo rinnovo" : "Fine servizio"}</dt><dd>{formatDate(overview.periodEndsAt)}</dd></div>}
          {overview.graceEndsAt && <div><dt>Fine tolleranza</dt><dd>{formatDate(overview.graceEndsAt)}</dd></div>}
        </dl>
        {overview.commercial && <CommercialControls key={storeId + overview.commercial.revision} overview={overview} api={api}
          disabled={reading || Boolean(error)} superadmin={isSuperadmin} refresh={onRefresh} />}
        {canManageBilling && <StoreRenewalActions storeId={storeId} overview={overview} disabled={reading || Boolean(error)}
          api={api} onOverview={onOverview} key={storeId} />}
      </>}
      {overview && (!overview.billingStatus || !overview.canManage) && <p>Abbonamento non disponibile per questo account.</p>}
      {error && !reading && <Button type="button" variant="secondary" onClick={onRefresh}>Riprova</Button>}
    </section>
    {overview?.billingStatus && overview.canManage && (canManageBilling
      ? <RestaurantBillingManagement key={storeId} storeId={storeId} api={api} invoices={overview.invoices}
          overviewReading={reading} canChangeCard={overview.billingStatus !== "ended"} onRefresh={onRefresh} />
      : <div className={styles.card}><RestaurantInvoices invoices={overview.invoices} pdfHref={id => api.invoicePdf(storeId, id)} /></div>)}
  </div>;
}
