"use client";

import { PrivacyLinks, useOrderDocuments } from "@/features/privacy";
import { OrderNoteLabel, OrderNoteTextarea } from "@pizzaos/ui";
import { isCatalogBundle, resolveMealComposition, resolveMenuComposition } from "@pizzaos/domain";
import type { CartPriceView, IndividualApi, IndividualAvailability, IndividualCart, IndividualOrder, IndividualQuote, IndividualSession, IndividualStore, PromotionsApi } from "@pizzaos/domain";
import { useEffect, useId, useRef, type ReactNode } from "react";
import Link from "next/link";
import type { IndividualCheckoutAttempt } from "../checkout-attempt";
import { PromotionSelectionPanel } from "../../promotions";
import { DeliveryAddressField, hasDeliveryPoint } from "./delivery-address-field";
import { IndividualStripeFields, type ConfirmIndividualPayment } from "./individual-stripe-fields";
import { OrderSlotSelect } from "./order-slot-select";
import { OrderActionDock } from "../../cart";
import { MenuLineDetails } from "../../menu";
import { CheckoutFrame, CheckoutHeader, CheckoutChoices, CheckoutSummary, checkoutPresentationStyles as styles } from "./checkout-presentation";

const money = (cents: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(cents / 100);

interface IndividualCheckoutProps {
  api: IndividualApi;
  cart: IndividualCart;
  store: IndividualStore | null;
  session: IndividualSession | null;
  preview?: import("@pizzaos/domain").IndividualQuote["planningAdvice"];
  quote: IndividualQuote | null;
  phone: string;
  acceptsSatispay?: boolean;
  method: "cash" | "card" | "satispay";
  busy: boolean;
  confirmingPayment: boolean;
  verifying: boolean;
  cardReady: boolean;
  error: string;
  availability?: IndividualAvailability;
  availabilityError?: boolean;
  onCorrectAvailability?: (lineIndex: number) => void;
  couponError?: string;
  outsideDeliveryArea?: boolean;
  unresolved: boolean;
  attempt: IndividualCheckoutAttempt | null;
  pendingOrder: IndividualOrder | undefined;
  promotionsApi?: PromotionsApi;
  refreshVersion: number;
  onChange: (cart: IndividualCart) => void;
  onMethod: (method: "cash" | "card" | "satispay") => void;
  onVerify: (cart?: IndividualCart) => void;
  onSend: (simulation?: "paid" | "declined") => void;
  onRecoverAttempt: () => void;
  onRecoverPayment: (complete: boolean) => void;
  onCardReady: (confirm: ConfirmIndividualPayment | null) => void;
  onCatalogRefresh: () => void;
  onPromotionTermsChange: () => void;
  readyForSubmission?: boolean;
  contextReady?: boolean;
  pricing?: ReactNode;
  pricesBlocked?: boolean;
  lineAmounts?: CartPriceView["lineAmounts"];
}

/** Dedicated operational checkout; the ordering screen retains payment and attempt ownership. */
export function IndividualCheckout({ acceptsSatispay, preview, api, cart, store, session, quote, phone, method, busy, confirmingPayment, verifying, cardReady, error, availability, availabilityError = false, onCorrectAvailability, couponError, outsideDeliveryArea = false,
  unresolved, attempt, pendingOrder, promotionsApi, refreshVersion, onChange, onMethod, onVerify, onSend,
  onRecoverAttempt, onRecoverPayment, onCardReady, onCatalogRefresh, onPromotionTermsChange, readyForSubmission = true, contextReady = true,
  pricing, pricesBlocked = false, lineAmounts }: IndividualCheckoutProps) {
  const id = useId();
  const amounts = cart.lines.map((line, index) => {
    const confirmed = lineAmounts?.find(item => item.lineIndex === index);
    if (confirmed) return confirmed.unitCents === null ? null : confirmed.unitCents * line.quantity;
    const product = store?.products.find(item => item.id === line.productId);
    if (!product) return null;
    const composition = isCatalogBundle(product)
      ? resolveMealComposition(product, line.mealSelections ?? [], store?.products ?? [])
      : resolveMenuComposition(product, line.selections ?? line.optionIds.map(optionId => ({ optionId, quantity: 1 })));
    return composition.unitCents * line.quantity;
  });
  const estimate = amounts.every(amount => amount !== null) ? amounts.reduce<number>((sum, amount) => sum + (amount ?? 0), 0) : null;
  const documents = useOrderDocuments(session, api);
  const hasLines = cart.lines.length > 0;
  const recovering = Boolean(attempt || pendingOrder);
  const retainedCard = useRef(false);
  useEffect(() => { if (quote && !busy && !recovering) retainedCard.current = quote.totalCents > 0; }, [quote, busy, recovering]);
  const wallet = pendingOrder ? pendingOrder.wallet : attempt?.input ? attempt.input.wallet : method === "satispay" ? "satispay" : undefined;
  const simulated = !pendingOrder && (attempt?.input ? !!attempt.input.simulation : store?.simulatedCard && method === "card" && quote?.totalCents !== 0);
  const needsCard = !simulated && (confirmingPayment || (pendingOrder ? pendingOrder.payment === "requires_action"
    : method !== "cash" && (quote ? quote.totalCents > 0 : retainedCard.current)));
  const cardUnavailable = !recovering && !busy && !store?.simulatedCard && store?.acceptingCards === false;
  const cashAllowed = quote?.cashAllowed !== false && store?.cashAllowed !== false;
  const belowMinimum = !cashAllowed && Boolean(quote && quote.totalCents > 0 && quote.totalCents < 50);
  const amount = pendingOrder?.quote.totalCents ?? (attempt ? null : quote?.totalCents ?? estimate);
  const canRecoverAttempt = Boolean(attempt?.input && attempt.actorId === session?.actor?.id);
  const timingIncomplete = cart.slotId === "" || cart.flexibleSlotId === "";
  const verifyBlocked = busy || !contextReady || !readyForSubmission || pricesBlocked || !hasLines || !store?.acceptingOrders || unresolved || !!attempt || timingIncomplete ||
    (cart.mode === "delivery" && !hasDeliveryPoint(cart.address));
  const hasCardKey = Boolean(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY);

  let reason = "";
  if (pendingOrder) reason = pendingOrder.payment === "processing"
    ? "Pagamento in verifica: non effettuare un altro pagamento."
    : "Completa il pagamento dell'ordine esistente prima di inviarne un altro.";
  else if (attempt) reason = canRecoverAttempt
    ? "Recupera l'esito del tentativo precedente. Il carrello attuale resta salvato."
    : attempt.input ? "Accedi con lo stesso account usato per il tentativo per recuperarlo."
      : "Verifica i tuoi ordini e contatta il ristorante per recuperare il tentativo precedente.";
  else if (unresolved) reason = "Hai un pagamento da verificare. Recuperalo nei tuoi ordini prima di inviarne un altro.";
  else if (!hasLines) reason = "Il carrello è vuoto. Scegli dal menu.";
  else if (!store) reason = "Caricamento della sede…";
  else if (!store.acceptingOrders) reason = "Gli ordini sono temporaneamente sospesi.";
  else if (pricesBlocked) reason = "Verifica il carrello prima di confermare.";
  else if (timingIncomplete) reason = "Scegli una fascia disponibile.";
  else if (cart.mode === "delivery" && !hasDeliveryPoint(cart.address)) reason = "Scegli l'indirizzo completo dai suggerimenti.";
  else if (!session?.actor) reason = "Accedi per completare l'ordine. Il carrello resta su questo dispositivo.";
  else if (documents) reason = "Conferma i documenti PizzaOS prima di inviare l’ordine.";
  else if (!phone.trim()) reason = "Completa il telefono dopo l’accesso prima di confermare.";
  else if (!quote) reason = "Verifica in corso…";
  else if (belowMinimum) reason = "Il pagamento online richiede almeno 0,50 €.";
  else if (needsCard && cardUnavailable) reason = cashAllowed ? "La carta è temporaneamente indisponibile. Puoi pagare in contanti." : "Il pagamento online è temporaneamente indisponibile.";
  else if (needsCard && !hasCardKey) reason = cashAllowed ? "Pagamento carta non configurato. Puoi scegliere i contanti." : "Il pagamento online è temporaneamente indisponibile.";
  else if (needsCard && !cardReady) reason = cashAllowed ? "Attendi il caricamento del pagamento sicuro o scegli i contanti." : "Attendi il caricamento del pagamento sicuro.";

  const confirmBlocked = !!documents || busy || !contextReady || !quote || !phone.trim() || unresolved || !!attempt || belowMinimum || (needsCard && (cardUnavailable || !hasCardKey || !cardReady));
  const helpId = `${id}-next-step`;
  const frozen = busy || recovering || !contextReady;

  return <CheckoutFrame>
    <CheckoutHeader storeName={store?.name} />
    <PrivacyLinks checkout storeId={store?.id === cart.storeId ? store.id : undefined} />
    {!recovering && hasLines && documents}
    {!recovering && pricing}

    {availability && !recovering && <section className={`${styles.section} ${styles.availability}`} role="alert" aria-label="Prodotti da correggere">
      <h2>Prodotti da correggere</h2>
      <ul className={styles.corrections}>{availability.issues.map(issue => {
        const line = cart.lines[issue.lineIndex];
        const product = store?.products.find(item => item.id === issue.productId);
        return <li key={issue.lineIndex}>
          <strong>{issue.name}</strong>
          {line && product && <MenuLineDetails product={product} line={line} products={store?.products} />}
          <p>{issue.reason === "shared_stock"
            ? `La disponibilità è condivisa con altri prodotti nel carrello. Mantenendo gli altri, puoi tenere ${issue.availableQuantity} di ${issue.requestedQuantity} unità. Scegli quale prodotto ridurre.`
            : issue.availableQuantity === 0 ? `Non disponibile. Nel carrello: ${issue.requestedQuantity}.`
              : `Disponibile: ${issue.availableQuantity}. Nel carrello: ${issue.requestedQuantity}.`}</p>
          <button type="button" className={styles.secondary} disabled={frozen || verifying || unresolved}
            onClick={() => onCorrectAvailability?.(issue.lineIndex)}>Rimuovi {issue.requestedQuantity - issue.availableQuantity} {issue.name}</button>
        </li>;
      })}</ul>
    </section>}

    {hasLines && !recovering && <>
      <section className={styles.section} aria-label="Consegna e ritiro">
        <CheckoutChoices focusOnError={outsideDeliveryArea && !busy} label="Modalità" value={cart.mode} disabled={frozen}
          options={[{ value: "pickup", label: "Ritiro in pizzeria" }, { value: "delivery", label: "Consegna a domicilio" }]}
          onChange={mode => onChange({ ...cart, mode, deliveryInstructions: undefined, address: undefined })} />
        {cart.mode === "delivery" && <div className={styles.address}>
          <DeliveryAddressField key={cart.storeId} storeId={cart.storeId} address={cart.address} search={api.searchDeliveryAddresses}
            locate={api.locateDeliveryAddress} disabled={frozen} onChange={address => onChange({ ...cart, address })} />
        </div>}
        <fieldset className={styles.fields} disabled={frozen}>
          <OrderSlotSelect service={cart.mode} store={store} advice={preview ?? quote?.planningAdvice} value={cart.slotId} flexibleSlotId={cart.flexibleSlotId} detailed
            onChange={(slotId, flexibleSlotId) => onChange({ ...cart, slotId, flexibleSlotId })} onFocus={onCatalogRefresh} />
          <OrderNoteLabel>Note per l&apos;ordine<OrderNoteTextarea maxLength={1000} value={cart.notes} onChange={event => onChange({ ...cart, notes: event.target.value })} /></OrderNoteLabel>
          {cart.mode === "delivery" && <OrderNoteLabel>Istruzioni per la consegna<OrderNoteTextarea maxLength={500} value={cart.deliveryInstructions ?? ""}
            onChange={event => onChange({ ...cart, deliveryInstructions: event.target.value })} /></OrderNoteLabel>}
        </fieldset>
      </section>

      {session?.actor && <section className={styles.section} aria-labelledby={`${id}-contact`}>
        <h2 id={`${id}-contact`}>Ordine di {session.actor.name}</h2>
        <p className={styles.muted}>{session.actor.email}</p>
        {phone.trim() ? <p className={styles.muted}>{phone} · <a href="/ordina/profilo">Telefono per l&apos;ordine</a></p>
          : <a href={`/accesso/telefono?ritorno=${encodeURIComponent("/ordina/checkout?sede=" + encodeURIComponent(cart.storeId))}`}>Telefono per l&apos;ordine</a>}
      </section>}

      {promotionsApi && session?.actor && <div className={styles.promotions}>
        <PromotionSelectionPanel api={promotionsApi} storeId={cart.storeId} selection={cart.benefits}
          couponError={couponError} onApply={benefits => { const next = { ...cart, benefits }; onChange(next); }}
          disabled={frozen || unresolved} refreshVersion={refreshVersion} onChange={benefits => onChange({ ...cart, benefits })}
          onTermsChange={onPromotionTermsChange} />
      </div>}
    </>}

    {session?.actor && (confirmingPayment || hasLines || pendingOrder || attempt?.input?.method === "card") && <section className={styles.section} aria-label="Pagamento">
      {!recovering && <>{(cashAllowed || quote?.totalCents !== 0) && <CheckoutChoices label="Come paghi?" value={method} disabled={frozen}
        options={[...(cashAllowed ? [{ value: "cash" as const, label: "Contanti al ritiro o alla consegna" }] : []), { value: "card", label: "Carta", disabled: cardUnavailable || belowMinimum }, ...(acceptsSatispay && quote && quote.totalCents >= 50 && quote.totalCents <= 99_999_999 ? [{ value: "satispay" as const, label: "Satispay", disabled: cardUnavailable }] : [])]}
        onChange={onMethod} />}
        {!cashAllowed && quote?.totalCents !== 0 && <p className={styles.small}>Per questo ordine è richiesto il pagamento online.</p>}</>}
      {pendingOrder && <h2>Pagamento da completare</h2>}
      {simulated && <>
        <p>Pagamento carta simulato: non inserire dati di carte. Non verrà effettuato alcun addebito.</p>
        {!recovering && <>
          <button type="button" className={styles.secondary} disabled={verifyBlocked || confirmBlocked} onClick={() => onSend("declined")}>Simula rifiuto</button>
          {!busy && <Link className={styles.secondary} href="/ordina/carrello">Annulla</Link>}
        </>}
      </>}
      {needsCard && !cardUnavailable && !belowMinimum && <div className={styles.stripe} aria-busy={!cardReady && hasCardKey}><IndividualStripeFields wallet={wallet} onReady={onCardReady} stripeAccount={pendingOrder ? pendingOrder.stripeAccount : store?.checkoutCard ?? undefined} /></div>}
      {!simulated && <p className={styles.small}>Il ristorante deve accettare l&apos;ordine.{needsCard && <> Se viene annullato, il rimborso {wallet ? "su Satispay" : "della carta"} viene avviato automaticamente.</>}</p>}
    </section>}

    {quote && <CheckoutSummary quote={quote} products={store?.products ?? []} focusOnChange={false} />}

    {!session?.actor && hasLines && <section className={styles.section} aria-label="Accesso">
      <h2>Accedi quando sei pronto</h2>
      <p className={styles.muted}>Il carrello resta su questo dispositivo mentre accedi con Google o con un link via email.</p>
    </section>}

    {error && !quote && !recovering && session?.actor && !availability && (availabilityError
      ? <Link className={styles.secondary} href="/ordina/carrello">Correggi il carrello</Link>
      : <button type="button" className={styles.secondary} disabled={verifyBlocked || verifying} onClick={() => onVerify()}>Riprova verifica</button>)}

    {!hasLines && !recovering && <section className={styles.section}>
      <p className={styles.muted}>Il carrello è vuoto. Scegli dal menu.</p>
      <Link className={styles.secondary} href="/ordina#il-menu">Sfoglia il menu</Link>
    </section>}

    {(hasLines || recovering || unresolved) && <OrderActionDock label={quote || recovering ? "Totale" : "Totale stimato"}
      amount={amount} testId="checkout-dock"
      message={<span id={helpId} className={outsideDeliveryArea && !busy ? styles.errorMessage : undefined}>{busy || verifying ? "Verifica dell'ordine in corso…" : availability ? "Correggi i prodotti indicati per continuare." : error || reason || "Riepilogo verificato. Puoi confermare l'ordine."}</span>}>
      {pendingOrder ? <button type="button" className={styles.primary} disabled={busy || (pendingOrder.payment === "requires_action" && !cardReady)}
        aria-describedby={helpId} onClick={() => onRecoverPayment(pendingOrder.payment === "requires_action")}>
        {busy ? "Verifica in corso…" : pendingOrder.payment === "requires_action" ? wallet ? "Riprendi pagamento" : "Riprendi pagamento esistente" : "Verifica pagamento"}
      </button> : attempt ? canRecoverAttempt
        ? <button type="button" className={styles.primary} disabled={busy} aria-describedby={helpId} onClick={onRecoverAttempt}>Recupera tentativo ordine</button>
        : <a className={styles.primary} href={attempt.input ? "/accesso" : "/ordina#i-tuoi-ordini"}>{attempt.input ? "Accedi per completare l'ordine" : "I tuoi ordini"}</a>
        : unresolved ? <a className={styles.primary} href="/ordina#i-tuoi-ordini">I tuoi ordini</a>
          : !session?.actor ? <a className={styles.primary} href={`/accesso?ritorno=${encodeURIComponent("/ordina/checkout?sede=" + encodeURIComponent(cart.storeId))}`} aria-describedby={helpId}>Accedi per completare l&apos;ordine</a>
            : <button type="button" className={styles.primary} disabled={verifyBlocked || confirmBlocked} aria-describedby={helpId} onClick={() => onSend(simulated ? "paid" : undefined)}>
                {busy ? "Verifica in corso…" : simulated ? "Simula pagamento" : method !== "cash" && (cashAllowed || quote?.totalCents !== 0) ? quote ? `Conferma e paga ${money(quote.totalCents)}` : "Conferma e paga" : "Conferma e invia ordine"}</button>}
    </OrderActionDock>}
  </CheckoutFrame>;
}
