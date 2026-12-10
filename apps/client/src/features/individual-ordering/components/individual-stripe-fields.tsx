"use client";

import { CardElement, Elements, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js/pure";
import { useEffect, useMemo } from "react";

type CardConfirmationContext = { stripeAccount?: string; authenticationRequired?: boolean };
export type ConfirmIndividualPayment = (clientSecret: string, context?: CardConfirmationContext) => Promise<void>;

export async function confirmScopedCardPayment(confirm: ConfirmIndividualPayment | null, clientSecret: string, context: CardConfirmationContext) {
  if (!confirm) throw new Error("Attendi il caricamento del pagamento sicuro e riprendi il pagamento.");
  const { stripeAccount, authenticationRequired } = context;
  if (stripeAccount || authenticationRequired) await confirm(clientSecret, { stripeAccount, authenticationRequired });
  else await confirm(clientSecret);
}

function SecureCard({ onReady, stripeAccount, authenticationRequired }: {
  onReady: (confirm: ConfirmIndividualPayment | null) => void; stripeAccount?: string; authenticationRequired?: boolean;
}) {
  const stripe = useStripe();
  const elements = useElements();
  useEffect(() => {
    if (!stripe || !elements) { onReady(null); return; }
    let active = true;
    onReady(async (clientSecret, context) => {
      if (!active || context?.stripeAccount !== stripeAccount) {
        throw new Error("Il conto della sede è cambiato. Riprendi il pagamento per usare i campi carta corretti.");
      }
      const resumeAuthentication = authenticationRequired || context?.authenticationRequired;
      const card = resumeAuthentication ? null : elements.getElement(CardElement);
      if (!resumeAuthentication && !card) throw new Error("Completa i dati della carta.");
      const result = card
        ? await stripe.confirmCardPayment(clientSecret, { payment_method: { card } })
        : await stripe.confirmCardPayment(clientSecret);
      if (result.error) throw new Error(result.error.message ?? "Il pagamento non è riuscito.");
    });
    return () => { active = false; onReady(null); };
  }, [stripe, elements, onReady, stripeAccount, authenticationRequired]);
  if (authenticationRequired) return null;
  return <div aria-label="Dati carta sicuri"><CardElement options={{ hidePostalCode: true }} /></div>;
}

export function IndividualStripeFields({ onReady, stripeAccount, authenticationRequired }: {
  onReady: (confirm: ConfirmIndividualPayment | null) => void; stripeAccount?: string; authenticationRequired?: boolean;
}) {
  const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  const stripe = useMemo(() => key ? loadStripe(key, { locale: "it", ...(stripeAccount ? { stripeAccount } : {}) }) : null, [key, stripeAccount]);
  if (!stripe) return <p role="alert">{stripeAccount ? "Pagamento con carta temporaneamente indisponibile." : "Pagamento carta non configurato. Puoi scegliere i contanti."}</p>;
  return <Elements key={stripeAccount ?? "platform"} stripe={stripe}>
    <SecureCard onReady={onReady} stripeAccount={stripeAccount} authenticationRequired={authenticationRequired} />
  </Elements>;
}
