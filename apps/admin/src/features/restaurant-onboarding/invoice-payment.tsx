"use client";

import type { RestaurantBillingCard, RestaurantInvoice, RestaurantInvoicePayment, RestaurantInvoicePaymentChoice } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { CardElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { useEffect, useRef, useState } from "react";
import { useUnsavedChanges } from "../unsaved-changes";
import type { RestaurantBillingApi } from "./billing-contract";
import { BillingCardField, BillingStripe } from "./billing-stripe";
import { describeBillingCard, formatMoney } from "./presentation";
import { useBillingAction } from "./use-billing-action";
import styles from "./restaurant-onboarding.module.css";

type PendingAuthentication = Extract<RestaurantInvoicePayment, { status: "ready"; actionRequired: true }>;

interface InvoicePaymentProps {
  storeId: string;
  invoice: RestaurantInvoice;
  card: RestaurantBillingCard | null;
  api: Pick<RestaurantBillingApi, "prepareInvoicePayment" | "reconcileInvoicePayment">;
  onConfirmed: () => void;
  onCancel: () => void;
  onChanged: () => void;
}

function InvoicePaymentForm({ storeId, invoice, card, api, onConfirmed, onCancel, onChanged }: InvoicePaymentProps) {
  const stripe = useStripe();
  const elements = useElements();
  const action = useBillingAction();
  const [method, setMethod] = useState<"saved" | "new">(card ? "saved" : "new");
  const [resume, setResume] = useState<PendingAuthentication | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  useUnsavedChanges(action.busy || verifying);

  function submit() {
    void action.run(async active => {
      if (!stripe) return;
      const finish = (result: RestaurantInvoicePayment, error?: string) => {
        if (!active()) return;
        if (result.status === "paid") {
          setVerifying(false);
          onConfirmed();
        } else if (result.status === "retry") {
          setVerifying(false);
          throw new Error(error ?? "Il pagamento non è riuscito. Puoi provare di nuovo.");
        } else if (result.status === "unavailable") {
          setVerifying(false);
          setUnavailable(true);
          onChanged();
          throw new Error("Il pagamento della fattura non è disponibile. Controlla lo stato della fattura.");
        } else {
          setVerifying(true);
        }
      };
      if (verifying) return finish(await api.reconcileInvoicePayment(storeId, invoice.id));
      const choice: RestaurantInvoicePaymentChoice = method === "saved" && card
        ? { method, expectedDueCents: invoice.dueCents, expectedCardRevision: card.revision }
        : { method: "new", expectedDueCents: invoice.dueCents };
      const enteredCard = method === "new" ? elements?.getElement(CardElement) : null;
      if (!resume && method === "new" && !enteredCard) throw new Error("Completa i dati della carta.");
      const result = await api.prepareInvoicePayment(storeId, invoice.id, choice).catch(failure => {
        if (active() && failure && typeof failure === "object" && "status" in failure && failure.status === 409) {
          setUnavailable(true);
          onChanged();
        }
        throw failure;
      });
      if (!active()) return;
      if (result.status !== "ready") return finish(result);
      if (result.actionRequired && (!resume || result.clientSecret !== resume.clientSecret
        || result.actionCard?.last4 !== resume.actionCard?.last4 || result.actionCard?.brand !== resume.actionCard?.brand)) {
        setResume(result);
        return;
      }
      if (resume && !result.actionRequired) {
        setResume(null);
        throw new Error("Il tentativo precedente è cambiato. Scegli come pagare la fattura.");
      }
      const paymentMethod = method === "saved" ? result.paymentMethodId : enteredCard && { card: enteredCard };
      if (!result.actionRequired && !paymentMethod) throw new Error("La carta selezionata non è disponibile.");
      setVerifying(true);
      setResume(null);
      let error: string | undefined;
      try {
        const confirmation = result.actionRequired
          ? await stripe.confirmCardPayment(result.clientSecret)
          : paymentMethod && await stripe.confirmCardPayment(result.clientSecret, { payment_method: paymentMethod });
        if (confirmation) error = confirmation.error?.message;
      } catch {
        error = "La conferma della carta è stata interrotta.";
      }
      if (!active()) return;
      finish(await api.reconcileInvoicePayment(storeId, invoice.id), error);
    });
  }

  return <form className={styles.fields} onSubmit={event => { event.preventDefault(); submit(); }}>
    {!resume && (!verifying || action.busy) && !unavailable && <>
      <fieldset className={styles.paymentChoice} disabled={action.busy}>
        <legend>Carta</legend>
        {card && <label><input type="radio" name="invoice-card" checked={method === "saved"} onChange={() => setMethod("saved")} />
          Usa la carta di rinnovo <span>{describeBillingCard(card)}</span>
        </label>}
        <label><input type="radio" name="invoice-card" checked={method === "new"} onChange={() => setMethod("new")} />Usa un’altra carta</label>
      </fieldset>
      {method === "new" && <BillingCardField />}
    </>}
    {resume?.actionRequired && <p>Un pagamento per questa fattura è già in attesa di autenticazione
      {resume.actionCard ? ` con ${resume.actionCard.brand.toUpperCase()} •••• ${resume.actionCard.last4}` : ""}. Conferma per completare quella verifica.</p>}
    {action.busy && <p role="status">Verifica del pagamento in corso…</p>}
    {!action.busy && verifying && <p role="status">Pagamento in verifica. Controlla l’esito prima di riprovare.</p>}
    {action.error && <p role="alert" className={styles.error}>{action.error}</p>}
    <div className={styles.actions}>
      {!unavailable && <Button type="submit" disabled={!stripe || action.busy}>{verifying ? "Verifica esito" : "Conferma"}</Button>}
      <Button type="button" variant="secondary" disabled={action.busy} onClick={onCancel}>Annulla</Button>
    </div>
  </form>;
}

export default function InvoicePayment(props: InvoicePaymentProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return <section className={styles.paymentPanel}>
    <h3 ref={heading} tabIndex={-1}>Paga fattura {props.invoice.number}</h3>
    <p>{formatMoney(props.invoice.dueCents)}</p>
    <BillingStripe onCancel={props.onCancel}><InvoicePaymentForm {...props} /></BillingStripe>
  </section>;
}
