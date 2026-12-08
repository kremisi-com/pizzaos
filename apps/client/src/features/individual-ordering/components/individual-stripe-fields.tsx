"use client";

import { CardElement, Elements, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js/pure";
import { useEffect, useMemo } from "react";

export type ConfirmIndividualPayment = (clientSecret: string, expectedAccount?: string) => Promise<void>;

function SecureCard({ onReady, stripeAccount }: { onReady: (confirm: ConfirmIndividualPayment | null) => void; stripeAccount?: string }) {
  const stripe = useStripe();
  const elements = useElements();
  useEffect(() => {
    if (!stripe || !elements) { onReady(null); return; }
    onReady(async (clientSecret, expectedAccount) => {
      if (expectedAccount !== stripeAccount) throw new Error("Il conto Stripe della sede è cambiato. Aggiorna la pagina per riprendere il pagamento.");
      const card = elements.getElement(CardElement);
      if (!card) throw new Error("Completa i dati della carta.");
      const result = await stripe.confirmCardPayment(clientSecret, { payment_method: { card } });
      if (result.error) throw new Error(result.error.message ?? "Il pagamento non è riuscito.");
    });
    return () => onReady(null);
  }, [stripe, elements, onReady, stripeAccount]);
  return <div aria-label="Dati carta sicuri"><CardElement options={{ hidePostalCode: true }} /></div>;
}

export function IndividualStripeFields({ onReady, stripeAccount }: { onReady: (confirm: ConfirmIndividualPayment | null) => void; stripeAccount?: string }) {
  const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  const stripe = useMemo(() => key ? loadStripe(key, { locale: "it", ...(stripeAccount ? { stripeAccount } : {}) }) : null, [key, stripeAccount]);
  if (!stripe) return <p role="alert">Pagamento carta non configurato. Puoi scegliere i contanti.</p>;
  return <Elements key={stripeAccount ?? "platform"} stripe={stripe}><SecureCard onReady={onReady} stripeAccount={stripeAccount} /></Elements>;
}
