"use client";

import { CardElement, Elements, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js/pure";
import { useEffect, useMemo } from "react";

export type ConfirmIndividualPayment = (clientSecret: string) => Promise<void>;

function SecureCard({ onReady, authenticationRequired }: {
  onReady: (confirm: ConfirmIndividualPayment | null) => void; authenticationRequired?: boolean;
}) {
  const stripe = useStripe();
  const elements = useElements();
  useEffect(() => {
    if (!stripe || !elements) { onReady(null); return; }
    onReady(async clientSecret => {
      const card = elements.getElement(CardElement);
      if (!authenticationRequired && !card) throw new Error("Completa i dati della carta.");
      const result = card
        ? await stripe.confirmCardPayment(clientSecret, { payment_method: { card } })
        : await stripe.confirmCardPayment(clientSecret);
      if (result.error) throw new Error(result.error.message ?? "Il pagamento non è riuscito.");
    });
    return () => onReady(null);
  }, [stripe, elements, onReady, authenticationRequired]);
  if (authenticationRequired) return null;
  return <div aria-label="Dati carta sicuri"><CardElement options={{ hidePostalCode: true }} /></div>;
}

export function IndividualStripeFields({ onReady, stripeAccount, authenticationRequired }: {
  onReady: (confirm: ConfirmIndividualPayment | null) => void; stripeAccount?: string; authenticationRequired?: boolean;
}) {
  const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  const stripe = useMemo(() => key ? loadStripe(key, { locale: "it", ...(stripeAccount ? { stripeAccount } : {}) }) : null, [key, stripeAccount]);
  if (!stripe) return <p role="alert">{stripeAccount ? "Pagamento della mancia temporaneamente indisponibile." : "Pagamento carta non configurato. Puoi scegliere i contanti."}</p>;
  return <Elements stripe={stripe}><SecureCard onReady={onReady} authenticationRequired={authenticationRequired} /></Elements>;
}
