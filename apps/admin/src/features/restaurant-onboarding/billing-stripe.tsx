"use client";

import { CardElement, Elements } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js/pure";
import type { Stripe } from "@stripe/stripe-js";
import { Button } from "@pizzaos/ui";
import { useEffect, useState, type ReactNode } from "react";
import styles from "./restaurant-onboarding.module.css";

export function BillingStripe({ children, onCancel }: { children: ReactNode; onCancel: () => void }) {
  const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  const [stripe, setStripe] = useState<Stripe | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!key) return;
    let active = true;
    void loadStripe(key, { locale: "it" }).then(instance => {
      if (!active) return;
      if (instance) setStripe(instance);
      else setFailed(true);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [key]);
  if (!stripe) return <>
    {!key || failed ? <p className={styles.error} role="alert">{key
      ? "Impossibile caricare il modulo della carta. Chiudi il modulo e riprova."
      : "Il pagamento con carta non è configurato."}</p> : <p role="status">Caricamento del modulo carta…</p>}
    <Button type="button" variant="secondary" onClick={onCancel}>Annulla</Button>
  </>;
  return <Elements stripe={stripe}>{children}</Elements>;
}

export function BillingCardField() {
  return <div className={styles.cardField} aria-label="Dati carta sicuri"><CardElement /></div>;
}
