"use client";

import { CardElement, Elements, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js/pure";
import { useEffect, useMemo } from "react";
import { sandboxDemoOrigins } from "@pizzaos/domain";
import styles from "./individual-checkout.module.css";

type CardConfirmationContext = { targetedOrder?: boolean; reference?: string; wallet?: "satispay"; stripeAccount?: string; authenticationRequired?: boolean };
export type ConfirmIndividualPayment = (clientSecret: string, context?: CardConfirmationContext) => Promise<void>;

export async function confirmScopedCardPayment(confirm: ConfirmIndividualPayment | null, clientSecret: string, context: CardConfirmationContext) {
  if (!confirm) throw new Error("Attendi il caricamento del pagamento sicuro e riprendi il pagamento.");
  const { stripeAccount, authenticationRequired } = context;
  if (stripeAccount || authenticationRequired) await confirm(clientSecret, { stripeAccount, authenticationRequired });
  else await confirm(clientSecret);
}

function SecureCard({ onReady, stripeAccount, authenticationRequired, wallet, sandbox }: {
  sandbox: boolean;
  onReady: (confirm: ConfirmIndividualPayment | null) => void; wallet?: "satispay"; stripeAccount?: string; authenticationRequired?: boolean;
}) {
  const stripe = useStripe();
  const elements = useElements();
  useEffect(() => {
    if (!stripe || !elements) { onReady(null); return; }
    let active = true;
    onReady(async (clientSecret, context) => {
      if (!active || context?.wallet !== wallet || context?.stripeAccount !== stripeAccount) {
        throw new Error("Il conto della sede è cambiato. Riprendi il pagamento per usare i campi carta corretti.");
      }
      const resumeAuthentication = authenticationRequired || context?.authenticationRequired;
      if (wallet) {
        if (!stripeAccount || !context?.reference) throw new Error("Pagamento non disponibile.");
        const payment_method_data = { type: wallet, billing_details: {} };
        const result = resumeAuthentication
          ? await stripe.handleNextAction({ clientSecret })
          : await stripe.confirmPayment({ clientSecret, confirmParams: {
              payment_method_data, return_url: window.location.origin + window.location.pathname + "?tentativo=" + encodeURIComponent(context.reference)
                + (context.targetedOrder ? "&ordine=1" : "")
            } });
        if (result.error) throw new Error(result.error.message ?? "Il pagamento non è riuscito.");
        return;
      }
      const card = resumeAuthentication ? null : elements.getElement(CardElement);
      if (!resumeAuthentication && !card) throw new Error("Completa i dati della carta.");
      const result = card
        ? await stripe.confirmCardPayment(clientSecret, { payment_method: { card } })
        : await stripe.confirmCardPayment(clientSecret);
      if (result.error) throw new Error(result.error.message ?? "Il pagamento non è riuscito.");
    });
    return () => { active = false; onReady(null); };
  }, [stripe, elements, onReady, stripeAccount, authenticationRequired, wallet]);
  if (authenticationRequired || wallet) return null;
  return <div aria-label="Dati carta sicuri">
    {sandbox && <aside className={styles.testCards}>
      <strong>Stripe Sandbox · Nessun addebito reale</strong>
      <p>Usa solo queste carte di prova. Non inserire dati reali.</p>
      <dl>
        <div><dt>Pagamento riuscito</dt><dd>4242 4242 4242 4242</dd></div>
        <div><dt>Pagamento rifiutato</dt><dd>4000 0000 0000 0002</dd></div>
        <div><dt>3D Secure</dt><dd>4000 0000 0000 3220</dd></div>
      </dl>
      <p>Inserisci una scadenza futura e tre cifre qualsiasi per il CVC.</p>
    </aside>}
    <CardElement options={{ hidePostalCode: true, disableLink: sandbox }} />
  </div>;
}

export function IndividualStripeFields({ onReady, stripeAccount, authenticationRequired, wallet }: {
  onReady: (confirm: ConfirmIndividualPayment | null) => void; wallet?: "satispay"; stripeAccount?: string; authenticationRequired?: boolean;
}) {
  const sandbox = typeof document !== "undefined" && (document.body.dataset.sandboxOperational === "1"
    || document.location.origin === sandboxDemoOrigins.client);
  const configured = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  const key = sandbox && (!configured?.startsWith("pk_test_") || !stripeAccount || wallet) ? undefined : configured;
  const stripe = useMemo(() => key ? loadStripe(key, { locale: "it", ...(stripeAccount ? { stripeAccount } : {}) }) : null, [key, stripeAccount]);
  if (!stripe) return <p role="alert">{stripeAccount ? "Pagamento con carta temporaneamente indisponibile." : "Pagamento carta non configurato. Puoi scegliere i contanti."}</p>;
  return <Elements key={stripeAccount ?? "platform"} stripe={stripe}>
    <SecureCard sandbox={sandbox} wallet={wallet} onReady={onReady} stripeAccount={stripeAccount} authenticationRequired={authenticationRequired} />
  </Elements>;
}
