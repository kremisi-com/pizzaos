"use client";

import type { GroupFulfillment, GroupQuote, GroupSnapshot, IndividualApi, IndividualOrder, IndividualSession, IndividualStore, PromotionsApi } from "@pizzaos/domain";
import { useEffect, useId, useRef } from "react";
import { OrderActionDock } from "../../cart";
import {
  CheckoutChoices, CheckoutFrame, CheckoutHeader, CheckoutSummary, checkoutPresentationStyles as styles,
  DeliveryAddressField, hasDeliveryPoint, IndividualStripeFields, OrderSlotSelect, type ConfirmIndividualPayment
} from "../../individual-ordering";
import { PromotionSelectionPanel } from "../../promotions";

const money = (cents: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(cents / 100);

interface GroupCheckoutProps {
  contextReady?: boolean;
  group: GroupSnapshot;
  store: IndividualStore | null;
  session: IndividualSession | null;
  sessionLoading: boolean;
  sessionError: string;
  fulfillment: GroupFulfillment;
  quote: GroupQuote | null;
  estimate: number | null;
  prepaidCents: number;
  phone: string;
  method: "cash" | "card";
  busy: boolean;
  pending: boolean;
  pendingOrder?: IndividualOrder;
  error: string;
  errorRecovery: "cart" | "retry" | null;
  outsideDeliveryArea?: boolean;
  cardReady: boolean;
  canConfirm: boolean;
  signIn: string;
  promotionsApi?: PromotionsApi;
  refreshVersion?: number;
  individualApi: IndividualApi;
  onFulfillment: (next: GroupFulfillment) => void;
  onMethod: (value: "cash" | "card") => void;
  onVerify: () => void;
  onSubmit: () => void;
  onRecover: () => void;
  onCardReady: (confirm: ConfirmIndividualPayment | null) => void;
  onTermsChange: () => void;
}

/** Presentation only: the group owner retains authoritative revisions and payment transitions. */
export function GroupCheckout({ group, store, session, sessionLoading, sessionError, fulfillment, quote, estimate, prepaidCents,
  phone, method, busy, pending, pendingOrder, error, errorRecovery, outsideDeliveryArea = false, cardReady, canConfirm, signIn, promotionsApi, individualApi, refreshVersion = 0,
  onFulfillment, onMethod, onVerify, onSubmit, onRecover, onCardReady, onTermsChange, contextReady = true }: GroupCheckoutProps) {
  const id = useId();
  const hasLines = group.participants.some(person => person.lines.length > 0);
  const frozen = busy || pending || !contextReady;
  const remaining = quote ? quote.remainingCents ?? quote.quote.totalCents : null;
  const belowCardMinimum = remaining !== null && remaining > 0 && remaining < 50;
  const estimatedRemaining = estimate === null ? null : Math.max(0, estimate - prepaidCents);
  const timingIncomplete = fulfillment.slotId === "" || fulfillment.flexibleSlotId === "";
  const verifyBlocked = frozen || !hasLines || !store?.acceptingOrders || timingIncomplete ||
    (fulfillment.mode === "delivery" && !hasDeliveryPoint(fulfillment.address));
  // Retain only card fields already required by the verified amount, including while the quote is hidden for 3DS.
  const needsCard = remaining !== null && remaining >= 50;
  const retainedCard = useRef<{ groupId: string; quote: GroupQuote } | null>(null);
  useEffect(() => {
    if (quote && !busy && !pending) retainedCard.current = { groupId: group.id, quote };
  }, [busy, pending, group.id, quote]);
  const cardQuote = quote ?? (retainedCard.current?.groupId === group.id ? retainedCard.current.quote : null);
  const cardAvailability = cardQuote?.quote.cardAvailability ?? group.cardAvailability;
  const cardUnavailable = !pendingOrder && cardAvailability?.available === false && remaining !== 0;
  const hasRetainedCard = Boolean(cardQuote && (cardQuote.remainingCents ?? cardQuote.quote.totalCents) >= 50);
  const showCard = pendingOrder ? pendingOrder.payment === "requires_action"
    : method === "card" && !cardUnavailable && (needsCard || (!quote || busy || pending) && hasRetainedCard);
  const stripeAccount = pendingOrder ? pendingOrder.stripeAccount : cardAvailability?.available ? cardAvailability.accountId : undefined;

  let reason = "";
  if (sessionLoading) reason = "Verifica dell’accesso…";
  else if (sessionError) reason = sessionError;
  else if (!session) reason = "Verifica dell’accesso…";
  else if (!session.actor) reason = "Accedi per confermare l’ordine";
  else if (pending) reason = "Un tentativo deve essere verificato prima di cambiare il gruppo.";
  else if (!hasLines) reason = "Il carrello è vuoto. Scegli dal menu.";
  else if (!store) reason = "Caricamento della sede…";
  else if (!store.acceptingOrders) reason = "Gli ordini sono temporaneamente sospesi.";
  else if (timingIncomplete) reason = "Scegli una fascia disponibile.";
  else if (fulfillment.mode === "delivery" && !hasDeliveryPoint(fulfillment.address)) reason = "Scegli l'indirizzo completo dai suggerimenti.";
  else if (!phone.trim()) reason = "Completa il telefono dopo l’accesso prima di confermare.";
  else if (!quote) reason = "Verifica in corso…";
  else if (method === "card" && cardUnavailable) reason = "Il pagamento con carta non è disponibile per questa sede. Puoi scegliere i contanti.";
  else if (method === "card" && belowCardMinimum) reason = "Il residuo sotto 0,50 € si salda in contanti.";
  else if (method === "card" && remaining !== 0 && !cardReady) reason = "Attendi il caricamento del pagamento sicuro o scegli i contanti.";

  return <CheckoutFrame>
    <CheckoutHeader storeName={store?.name} />
    {hasLines && <>
      <section className={styles.section} aria-label="Consegna e ritiro">
        <CheckoutChoices focusOnError={outsideDeliveryArea && !busy} label="Modalità" value={fulfillment.mode} disabled={frozen}
          options={[{ value: "pickup", label: "Ritiro in pizzeria" }, { value: "delivery", label: "Consegna a domicilio" }]}
          onChange={mode => onFulfillment({ ...fulfillment, mode, address: undefined })} />
        {fulfillment.mode === "delivery" && <div className={styles.address}>
          <DeliveryAddressField key={group.id} storeId={group.storeId} address={fulfillment.address} search={individualApi.searchDeliveryAddresses}
            locate={individualApi.locateDeliveryAddress} disabled={frozen} onChange={address => onFulfillment({ ...fulfillment, address })} />
        </div>}
        <fieldset className={styles.fields} disabled={frozen}>
          <OrderSlotSelect store={store} value={fulfillment.slotId} flexibleSlotId={fulfillment.flexibleSlotId} detailed
            onChange={(slotId, flexibleSlotId) => onFulfillment({ ...fulfillment, slotId, flexibleSlotId })} />
          <label>Note per l&apos;ordine<textarea maxLength={1000} value={fulfillment.notes}
            onChange={event => onFulfillment({ ...fulfillment, notes: event.target.value })} /></label>
        </fieldset>
      </section>
      {session?.actor && <>
        <section className={styles.section} aria-labelledby={`${id}-contact`}>
          <h2 id={`${id}-contact`}>Ordine di {session.actor.name}</h2>
          <p className={styles.muted}>{session.actor.email}</p>
        {phone.trim() ? <p className={styles.muted}>{phone} · <a href="/ordina/profilo">Telefono per l&apos;ordine</a></p>
          : <a href="/accesso/telefono?ritorno=%2Fordina%2Fcheckout">Telefono per l&apos;ordine</a>}
        </section>
        {promotionsApi && <div className={styles.promotions}>
          <PromotionSelectionPanel api={promotionsApi} storeId={group.storeId} selection={fulfillment.benefits} disabled={frozen} refreshVersion={refreshVersion}
            onChange={benefits => onFulfillment({ ...fulfillment, benefits })} onTermsChange={onTermsChange} />
        </div>}
        <section className={styles.section} aria-label="Pagamento">
          <CheckoutChoices label="Come paghi?" value={method} disabled={frozen}
            options={[{ value: "cash", label: "Contanti al ritiro o alla consegna" }, { value: "card", label: "Carta", disabled: belowCardMinimum || cardUnavailable }]}
            onChange={onMethod} />
          {belowCardMinimum && <p className={styles.small}>Il residuo sotto 0,50 € si salda in contanti.</p>}
          {showCard && <div className={styles.stripe}><IndividualStripeFields onReady={onCardReady} stripeAccount={stripeAccount} /></div>}
          <p className={styles.small}>L’organizzatore conferma un solo ordine e copre il residuo.</p>
        </section>
      </>}
    </>}
    {quote && <CheckoutSummary quote={quote.quote} products={store?.products ?? []} focusOnChange={false}>
      <dl className={styles.amounts}>
        <div><dt>Quote già pagate:</dt><dd>{money(quote.prepaidCents ?? 0)}</dd></div>
        <div className={styles.total}><dt>Da pagare</dt><dd>{money(remaining ?? 0)}</dd></div>
      </dl>
    </CheckoutSummary>}
    {!hasLines && !pending && <section className={styles.section}>
      <p className={styles.muted}>Il carrello è vuoto. Scegli dal menu.</p>
      <a className={styles.secondary} href="/ordina#il-menu">Sfoglia il menu</a>
    </section>}
    {(hasLines || pending) && <OrderActionDock label="Da pagare"
      amount={pending ? null : remaining ?? estimatedRemaining} testId="checkout-dock"
      message={<span id={`${id}-next-step`} className={outsideDeliveryArea && !busy ? styles.errorMessage : undefined}>{busy ? "Verifica dell'ordine in corso…" : error || reason || "Riepilogo verificato. Puoi confermare l'ordine."}</span>}
      breakdown={<><div><span>{quote ? "Totale" : "Totale stimato"}</span><strong>{quote ? money(quote.quote.totalCents) : estimate === null ? "—" : money(estimate)}</strong></div>
        <div><span>Quote già pagate:</span><strong>{money(quote?.prepaidCents ?? prepaidCents)}</strong></div></>}>
      {error && !quote && !pending && !busy && session?.actor && <>
        {errorRecovery === "cart" && <a className={styles.secondary} href="/ordina/carrello">Correggi il carrello</a>}
        {errorRecovery === "retry" && <button type="button" className={styles.secondary} disabled={verifyBlocked} onClick={onVerify}>Riprova caricamento</button>}
      </>}
      {!session || sessionLoading || sessionError ? <button type="button" disabled>Conferma e invia ordine</button>
          : !session.actor ? <a href={signIn} aria-describedby={`${id}-next-step`}>Accedi per confermare l’ordine</a>
            : pending ? <button type="button" disabled={busy || pendingOrder?.payment === "requires_action" && !cardReady} aria-describedby={`${id}-next-step`} onClick={onRecover}>Recupera tentativo gruppo</button>
            : <button type="button" disabled={verifyBlocked || !canConfirm || method === "card" && belowCardMinimum}
                aria-describedby={`${id}-next-step`} onClick={onSubmit}>{method === "card" ? remaining === null ? "Conferma e paga" : `Conferma e paga ${money(remaining)}` : "Conferma e invia ordine"}</button>}
    </OrderActionDock>}
  </CheckoutFrame>;
}
