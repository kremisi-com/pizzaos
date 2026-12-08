"use client";

import { TIP_QUICK_AMOUNTS, tipAllocation, type CustomerTipApi, type TipPayment, type TipRecipient } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { confirmScopedCardPayment, IndividualStripeFields, type ConfirmIndividualPayment } from "../../individual-ordering";
import styles from "./delivery-tip.module.css";

const format = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const money = (cents: number) => format.format(cents / 100);
const recipientLabels: Record<TipRecipient, string> = { rider: "Rider", store: "Locale", both: "Entrambi (50/50)" };
const amountInCents = (input: string) => {
  const match = input.trim().match(/^(\d{1,2})(?:[,.](\d{1,2}))?$/);
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : 0;
};

function Shares({ riderCents, storeCents }: { riderCents: number; storeCents: number }) {
  return <dl className={styles.shares}>
    {riderCents > 0 && <div><dt>Rider</dt><dd>{money(riderCents)}</dd></div>}
    {storeCents > 0 && <div><dt>Locale</dt><dd>{money(storeCents)}</dd></div>}
  </dl>;
}

export function DeliveryTip({ api, orderId }: { api: CustomerTipApi; orderId: string }) {
  const [state, setState] = useState<TipPayment | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [quick, setQuick] = useState<number | null>(null);
  const [custom, setCustom] = useState("");
  const [recipient, setRecipient] = useState<TipRecipient | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [canPay, setCanPay] = useState(false);
  const active = useRef(false);
  const inFlight = useRef(false);
  const confirm = useRef<ConfirmIndividualPayment | null>(null);
  const onCardReady = useCallback((next: ConfirmIndividualPayment | null) => {
    confirm.current = next;
    setCanPay(!!next);
  }, []);

  useEffect(() => {
    let current = true;
    active.current = true;
    void api.read(orderId).then(view => { if (current) setState({ view }); }, () => {
      if (current) setError("Non è stato possibile verificare la mancia.");
    });
    return () => { current = false; active.current = false; };
  }, [api, orderId]);

  async function run(operation: () => Promise<TipPayment>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const updated = await operation();
      if (active.current) setState(updated);
    } catch (failure) {
      if (!active.current) return;
      const authoritative = await api.read(orderId).catch(() => null);
      if (!active.current) return;
      setState(previous => authoritative ? { view: authoritative } : previous ? { view: previous.view } : previous);
      if (authoritative?.tip?.status !== "paid") {
        setError(failure instanceof Error ? failure.message : "Non è stato possibile verificare la mancia.");
      }
    } finally {
      inFlight.current = false;
      if (active.current) setBusy(false);
    }
  }

  async function pay() {
    const payment = state?.payment;
    const confirmCard = confirm.current;
    if (!payment || !confirmCard) return;
    await run(async () => {
      let cardError = "";
      try { await confirmScopedCardPayment(confirmCard, payment.clientSecret, payment); }
      catch (failure) { cardError = failure instanceof Error ? failure.message : "Verifica i dati della carta."; }
      // A failure from Stripe.js can follow a successful charge. Read the reserved intent either way.
      const current = await api.reconcile(orderId);
      if (active.current && current.view.tip?.status === "action") setError(cardError);
      return current;
    });
  }

  const tip = state?.view.tip;
  const recipients = state?.view.recipients ?? [];
  const selected = recipient && recipients.includes(recipient) ? recipient : recipients.length === 1 ? recipients[0] : null;
  const amount = quick ?? amountInCents(custom);
  const allocation = selected ? tipAllocation(amount, selected) : null;

  if (!state && !error) return null;
  if (state && !tip && recipients.length === 0 && !error) return null;

  return <div className={styles.tip}>
    {error && <p role="alert">{error}</p>}
    {!state && error && <Button variant="secondary" disabled={busy} onClick={() => void run(async () => ({ view: await api.read(orderId) }))}>Riprova</Button>}
    {!tip && recipients.length > 0 && !showForm && <Button variant="secondary" onClick={() => setShowForm(true)}>Lascia una mancia</Button>}
    {!tip && recipients.length > 0 && showForm && <form className={styles.form} onSubmit={event => {
      event.preventDefault();
      if (selected && allocation) void run(() => api.start(orderId, { amountCents: amount, recipient: selected }));
    }}>
      <fieldset disabled={busy}>
        <legend>Importo della mancia</legend>
        <div className={styles.choices}>{TIP_QUICK_AMOUNTS.map(cents => <Button key={cents} type="button" variant="secondary"
          aria-pressed={quick === cents} onClick={() => { setQuick(cents); setCustom(""); }}>{money(cents)}</Button>)}</div>
        <label className={styles.custom}>Importo personalizzato (1–20 €)
          <input inputMode="decimal" value={custom} maxLength={5} onChange={event => { setQuick(null); setCustom(event.target.value); }} />
        </label>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Destinatario</legend>
        <div className={styles.recipients}>{recipients.map(option => <label key={option}>
          <input type="radio" name={`tip-recipient-${orderId}`} checked={selected === option} onChange={() => setRecipient(option)} /> {recipientLabels[option]}
        </label>)}</div>
      </fieldset>
      {allocation && <Shares {...allocation} />}
      <Button type="submit" disabled={!allocation || busy}>Continua al pagamento</Button>
    </form>}
    {tip && <div className={styles.form}>
      <strong role={tip.status === "paid" ? "status" : undefined}>{tip.adjustment === "refunded" ? "Mancia rimborsata" : tip.adjustment === "partial_refund" ? "Mancia parzialmente rimborsata"
        : tip.adjustment ? "Mancia in verifica" : tip.status === "paid" ? "Mancia inviata" : "Mancia da completare"} · {money(tip.amountCents)}</strong>
      <Shares {...tip} />
      {tip.status === "processing" && <p role="status">Pagamento in verifica.</p>}
      {tip.status !== "paid" && state?.payment && <IndividualStripeFields key={`${tip.id}:${state.payment.stripeAccount}`}
        onReady={onCardReady} stripeAccount={state.payment.stripeAccount} authenticationRequired={state.payment.authenticationRequired} />}
      {tip.status !== "paid" && <div className={styles.choices}>
        {state?.payment ? <Button disabled={busy || !canPay} onClick={() => void pay()}>Paga {money(tip.amountCents)}</Button>
          : <Button disabled={busy} onClick={() => void run(() => api.reconcile(orderId))}>{tip.status === "processing" ? "Verifica pagamento" : "Riprendi pagamento"}</Button>}
        {tip.status !== "processing" && <Button variant="secondary" disabled={busy} onClick={() => {
          setShowForm(true);
          void run(() => api.cancel(orderId, tip.id));
        }}>Modifica la mancia</Button>}
      </div>}
      {busy && <p role="status">Verifica del pagamento in corso…</p>}
    </div>}
  </div>;
}
