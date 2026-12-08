"use client";

import type { RestaurantBillingCard, RestaurantCardSetup } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { CardElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { useRef, useState } from "react";
import { useUnsavedChanges } from "../unsaved-changes";
import type { RestaurantBillingApi } from "./billing-contract";
import { BillingCardField, BillingStripe } from "./billing-stripe";
import { useBillingAction } from "./use-billing-action";
import styles from "./restaurant-onboarding.module.css";

interface CardSetupProps {
  storeId: string;
  api: Pick<RestaurantBillingApi, "billingProfile" | "startCardSetup" | "confirmCardSetup">;
  onSaved: (card: RestaurantBillingCard) => void;
  onChanged: () => void;
  expected: string | null;
  onCancel: () => void;
}

function CardSetupForm({ storeId, api, expected, onSaved, onCancel, onChanged }: CardSetupProps) {
  const stripe = useStripe();
  const elements = useElements();
  const action = useBillingAction();
  const requestId = useRef<string | null>(null);
  const setup = useRef<RestaurantCardSetup | null>(null);
  const attempted = useRef(false);
  const [verifying, setVerifying] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  useUnsavedChanges(action.busy || verifying);

  function submit() {
    void action.run(async active => {
      if (!stripe) return;
      requestId.current ??= crypto.randomUUID();
      const current = setup.current ?? await api.startCardSetup(storeId, requestId.current);
      if (!active()) return;
      setup.current = current;

      const observed = attempted.current ? await stripe.retrieveSetupIntent(current.clientSecret) : null;
      if (!active()) return;
      if (observed?.error) throw new Error(observed.error.message ?? "Impossibile verificare la carta.");
      const status = observed?.setupIntent.status;
      if (status === "canceled") {
        requestId.current = null;
        setup.current = null;
        attempted.current = false;
        setVerifying(false);
        throw new Error("Il tentativo di cambio carta è scaduto. Inserisci nuovamente la carta.");
      }
      if (status === "processing") {
        setVerifying(true);
        return;
      }
      if (verifying && (status === "requires_payment_method" || status === "requires_confirmation")) {
        setVerifying(false);
        throw new Error("Il cambio carta non è stato completato. Verifica i dati e salva di nuovo.");
      }
      if (status !== "succeeded") {
        const card = elements?.getElement(CardElement);
        if (!card && status !== "requires_action") throw new Error("Completa i dati della carta.");
        attempted.current = true;
        setVerifying(true);
        const result = status === "requires_action"
          ? await stripe.confirmCardSetup(current.clientSecret)
          : card && await stripe.confirmCardSetup(current.clientSecret, { payment_method: { card } });
        if (!active()) return;
        if (!result || result.error) {
          if (result && result.error?.type === "card_error") setVerifying(false);
          throw new Error(result?.error?.message ?? "La verifica della carta non è riuscita.");
        }
        if (result.setupIntent.status !== "succeeded") return;
      } else {
        // A previous confirmation might already have applied this setup.
        await api.billingProfile(storeId);
        if (!active()) return;
      }
      const result = await api.confirmCardSetup(storeId, { setupId: current.id, expected }).catch(failure => {
        if (active() && failure && typeof failure === "object" && "status" in failure && failure.status === 409) {
          setVerifying(false);
          setUnavailable(true);
          onChanged();
        }
        throw failure;
      });
      if (active()) onSaved(result);
    });
  }

  return <form className={styles.fields} onSubmit={event => { event.preventDefault(); submit(); }}>
    <BillingCardField />
    {action.error && <p role="alert" className={styles.error}>{action.error}</p>}
    {action.busy && <p role="status">Verifica della carta in corso…</p>}
    {!action.busy && verifying && <p role="status">Verifica l’esito prima di ripetere il cambio carta.</p>}
    <div className={styles.actions}>
      {!unavailable && <Button type="submit" disabled={!stripe || action.busy}>{verifying ? "Verifica esito" : "Salva"}</Button>}
      <Button type="button" variant="secondary" disabled={action.busy} onClick={onCancel}>Annulla</Button>
    </div>
  </form>;
}

export default function BillingCardSetup(props: CardSetupProps) {
  return <BillingStripe onCancel={props.onCancel}><CardSetupForm {...props} /></BillingStripe>;
}
