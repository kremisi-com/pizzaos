"use client";

import type { RestaurantCommercialChange, RestaurantStoreOverview } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useEffect, useRef, useState } from "react";
import { errorMessage, formatDate, formatMoney, openStripePage } from "./presentation";
import styles from "./restaurant-onboarding.module.css";

export interface CommercialActions {
  commercial?(id: string, input: RestaurantCommercialChange): Promise<{ revision: string }>;
  trialCheckout?(id: string, revision: string): Promise<{ url: string }>;
}

export function CommercialControls({ overview, api, disabled, superadmin, refresh }: {
  overview: RestaurantStoreOverview; api: CommercialActions; disabled: boolean; superadmin: boolean; refresh(): void;
}) {
  const { commercial: terms, storeId, billingStatus } = overview;
  const [price, setPrice] = useState("");
  const [until, setUntil] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState<RestaurantCommercialChange | null>(null);
  const mounted = useRef(false);
  const writing = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  if (!terms || !storeId || !api.commercial) return null;
  if(terms.awaitingVerification)return <p>Proposta in attesa di verifica. Nessun pagamento richiesto.</p>;
  const { revision, plan, amountCents, method, nextPlan, checkoutPending } = terms;
  const due = billingStatus === "grace" || billingStatus === "suspended";
  const amount = due ? terms.proposal?.dueCents ?? terms.nextCents ?? amountCents : terms.adjustmentCents;
  const cents = Math.round(Number(price) * 100);
  const alternate = terms.names[plan === "grow" ? "essential" : "grow"];
  const manual = method !== "stripe" && !checkoutPending;
  async function send(change: RestaurantCommercialChange | "checkout") {
    if (writing.current || !storeId || !api.commercial || disabled) return;
    writing.current = true;
    setPending(true);
    setError("");
    try {
      if (change === "checkout" && api.trialCheckout) {
        const result = await api.trialCheckout(storeId, revision);
        if (mounted.current) openStripePage(result.url);
      } else if (change !== "checkout") await api.commercial(storeId, change);
    } catch (failure) {
      if (mounted.current) setError(errorMessage(failure));
    } finally {
      writing.current = false;
      if (mounted.current) {
        setPending(false);
        setConfirm(null);
        refresh();
      }
    }
  }
  return <fieldset className={styles.fields} disabled={disabled || pending}>
    <legend>{terms.names[plan]} · {formatMoney(amountCents)} al mese</legend>
    {terms.proposal?.pendingPublication && <p>La prova inizierà alla pubblicazione.</p>}
    {method === "trial" && !terms.proposal && <p>Fine prova il {formatDate(terms.trialEndsAt)}. Pagamento mensile con Stripe o bonifico.</p>}
    {method === "wire" && <p>Bonifico mensile con conferma manuale dell’incasso.</p>}
    {terms.recoveryEndsAt && <p>Recupero dati fino al {formatDate(terms.recoveryEndsAt)}.</p>}
    {nextPlan && <p>{terms.names[nextPlan] + (nextPlan === "essential" ? " al rinnovo" : " dopo il pagamento")}
      {amount ? " · " + formatMoney(amount) : ""}</p>}
    {superadmin ? <>
      {manual && !terms.proposal && !nextPlan && <>
        <label>Canone mensile in euro
          <input type="number" step="0.01" min="0.01" value={price} onChange={event => setPrice(event.target.value)} />
        </label>
        <Button type="button" disabled={!Number.isSafeInteger(cents) || cents < 1 || cents === amountCents}
          onClick={() => setConfirm({ action: "price", cents, revision })}>Modifica canone</Button>
      </>}
      {manual && terms.proposal?.method !== "stripe" && !terms.proposal?.pendingPublication && amount && <Button type="button" onClick={() => setConfirm({ action: "wire", revision, cents: amount })}>
        Conferma bonifico di {formatMoney(amount)}
      </Button>}
      {due && <>
        <label>Proroga tolleranza fino al
          <input type="datetime-local" value={until} onChange={event => setUntil(event.target.value)} />
        </label>
        <Button type="button" disabled={!until} onClick={() => setConfirm({ action: "extend", revision, until: new Date(until).toISOString() })}>
          Proroga tolleranza
        </Button>
      </>}
    </> : <>
      {manual && !terms.proposal && plan !== "complete" && billingStatus === "active" && <Button type="button" onClick={() => setConfirm({
        action: "plan", revision, plan: nextPlan ? plan : plan === "grow" ? "essential" : "grow"
      })}>{nextPlan ? "Annulla cambio piano" : "Passa a " + alternate}</Button>}
      {method === "trial" && terms.proposal?.method !== "wire" && !terms.proposal?.pendingPublication && due && api.trialCheckout &&
        <Button type="button" onClick={() => void send("checkout")}>{checkoutPending ? "Riprendi il pagamento" : "Paga con Stripe"}</Button>}
      {method === "wire" && !due && billingStatus !== "ended" && <Button type="button" variant="secondary"
        onClick={() => setConfirm({ action: overview.renews ? "cancel" : "resume", revision })}>
        {overview.renews ? "Programma disdetta" : "Riattiva rinnovo"}
      </Button>}
      <a href="/registrazione">Registra un’altra sede</a>
    </>}
    {confirm && <div>
      {confirm.action === "plan" && !nextPlan && terms.alternativeCents && <p>
        {alternate} · {formatMoney(terms.alternativeCents)} al mese.
        {method === "trial" ? " La scadenza della prova e i consumi non cambiano."
          : plan === "grow" ? " Il piano cambia al rinnovo." : " Il piano cambia alla conferma del conguaglio."}
      </p>}
      {confirm.action === "extend" && <p>Nuova scadenza {formatDate(confirm.until)}</p>}
      <p>Confermi la modifica per {overview.name}{"cents" in confirm ? " · " + formatMoney(confirm.cents) : ""}?</p>
      <Button type="button" onClick={() => void send(confirm)}>Conferma</Button>
      <Button type="button" variant="secondary" onClick={() => setConfirm(null)}>Annulla</Button>
    </div>}
    {error && <p role="alert">{error}</p>}
  </fieldset>;
}
