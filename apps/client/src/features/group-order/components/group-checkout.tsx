"use client";

import { PrivacyLinks, useOrderDocuments } from "@/features/privacy";
import { OrderNoteLabel, OrderNoteTextarea } from "@pizzaos/ui";
import type { GroupFulfillment, GroupQuote, GroupSnapshot, IndividualApi, IndividualSession, IndividualStore, PromotionsApi } from "@pizzaos/domain";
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
  pricesBlocked?: boolean;
  group: GroupSnapshot;
  store: IndividualStore | null;
  session: IndividualSession | null;
  sessionLoading: boolean;
  sessionError: string;
  fulfillment: GroupFulfillment;
  preview?: import("@pizzaos/domain").IndividualQuote["planningAdvice"];
  quote: GroupQuote | null;
  estimate: number | null;
  prepaidCents: number;
  phone: string;
  method: "cash" | "card";
  busy: boolean;
  pending: boolean;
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
  onSubmit: (simulation?: "paid" | "declined") => void;
  onRecover: () => void;
  onCardReady: (confirm: ConfirmIndividualPayment | null) => void;
  onTermsChange: () => void;
}

/** Presentation only: the group owner retains authoritative revisions and payment transitions. */
export function GroupCheckout({ preview, group, store, session, sessionLoading, sessionError, fulfillment, quote, estimate, prepaidCents,
  phone, method, busy, pending, error, errorRecovery, outsideDeliveryArea = false, cardReady, canConfirm, signIn, promotionsApi, individualApi, refreshVersion = 0,
  onFulfillment, onMethod, onVerify, onSubmit, onRecover, onCardReady, onTermsChange, contextReady = true, pricesBlocked = false }: GroupCheckoutProps) {
  const id = useId();
  const documents = useOrderDocuments(session, individualApi);
  const hasLines = group.participants.some(person => person.lines.length > 0);
  const frozen = busy || pending || !contextReady;
  const remaining = quote ? quote.remainingCents ?? quote.quote.totalCents : null;
  const belowCardMinimum = remaining !== null && remaining > 0 && remaining < 50;
  const cashAllowed = quote?.quote.cashAllowed !== false;
  const simulated = store?.simulatedCard && method === "card" && remaining !== 0;
  const cardUnavailable = !store?.simulatedCard && store?.acceptingCards === false && !pending && !busy;
  const estimatedRemaining = estimate === null ? null : Math.max(0, estimate - prepaidCents);
  const timingIncomplete = fulfillment.slotId === "" || fulfillment.flexibleSlotId === "";
  const verifyBlocked = frozen || pricesBlocked || !hasLines || !store?.acceptingOrders || timingIncomplete ||
    (fulfillment.mode === "delivery" && !hasDeliveryPoint(fulfillment.address));
  // Retain only card fields already required by the verified amount, including while the quote is hidden for 3DS.
  const needsCard = remaining !== null && remaining >= 50;
  const retainedCard = useRef(false);
  useEffect(() => { if (quote && !busy && !pending) retainedCard.current = needsCard; }, [busy, pending, needsCard, quote]);
  const showCard = method === "card" && (needsCard || (!quote || busy || pending) && retainedCard.current);

  let reason = "";
  if (sessionLoading) reason = "Verifica dell’accesso…";
  else if (sessionError) reason = sessionError;
  else if (!session) reason = "Verifica dell’accesso…";
  else if (!session.actor) reason = "Accedi per confermare l’ordine";
  else if (pending) reason = "Un tentativo deve essere verificato prima di cambiare il gruppo.";
  else if (!hasLines) reason = "Il carrello è vuoto. Scegli dal menu.";
  else if (!store) reason = "Caricamento della sede…";
  else if (!store.acceptingOrders) reason = "Gli ordini sono temporaneamente sospesi.";
  else if (pricesBlocked) reason = "Verifica il carrello condiviso prima di confermare.";
  else if (timingIncomplete) reason = "Scegli una fascia disponibile.";
  else if (fulfillment.mode === "delivery" && !hasDeliveryPoint(fulfillment.address)) reason = "Scegli l'indirizzo completo dai suggerimenti.";
  else if (documents) reason = "Conferma i documenti PizzaOS prima di inviare l’ordine.";
  else if (!phone.trim()) reason = "Completa il telefono dopo l’accesso prima di confermare.";
  else if (!quote) reason = "Verifica in corso…";
  else if (method === "card" && belowCardMinimum) reason = cashAllowed ? "Il residuo sotto 0,50 € si salda in contanti." : "Il pagamento online richiede almeno 0,50 €.";
  else if (method === "card" && remaining !== 0 && cardUnavailable) reason = cashAllowed ? "La carta è temporaneamente indisponibile. Puoi pagare in contanti." : "Il pagamento online è temporaneamente indisponibile.";
  else if (method === "card" && remaining !== 0 && !simulated && !cardReady) reason = cashAllowed ? "Attendi il caricamento del pagamento sicuro o scegli i contanti." : "Attendi il caricamento del pagamento sicuro.";

  return <CheckoutFrame>
    <CheckoutHeader storeName={store?.name} />
    <PrivacyLinks checkout storeId={group.storeId} />
    {!pending && hasLines && documents}
    {hasLines && <>
      <section className={styles.section} aria-label="Consegna e ritiro">
        <CheckoutChoices focusOnError={outsideDeliveryArea && !busy} label="Modalità" value={fulfillment.mode} disabled={frozen}
          options={[{ value: "pickup", label: "Ritiro in pizzeria" }, { value: "delivery", label: "Consegna a domicilio" }]}
          onChange={mode => onFulfillment({ ...fulfillment, mode, deliveryInstructions: undefined, address: undefined })} />
        {fulfillment.mode === "delivery" && <div className={styles.address}>
          <DeliveryAddressField key={group.id} storeId={group.storeId} address={fulfillment.address} search={individualApi.searchDeliveryAddresses}
            locate={individualApi.locateDeliveryAddress} disabled={frozen} onChange={address => onFulfillment({ ...fulfillment, address })} />
        </div>}
        <fieldset className={styles.fields} disabled={frozen}>
          <OrderSlotSelect service={fulfillment.mode} store={store} advice={preview ?? quote?.quote.planningAdvice} value={fulfillment.slotId} flexibleSlotId={fulfillment.flexibleSlotId} detailed
            onChange={(slotId, flexibleSlotId) => onFulfillment({ ...fulfillment, slotId, flexibleSlotId })} />
          <OrderNoteLabel>Note per l&apos;ordine<OrderNoteTextarea maxLength={1000} value={fulfillment.notes}
            onChange={event => onFulfillment({ ...fulfillment, notes: event.target.value })} /></OrderNoteLabel>
            {fulfillment.mode === "delivery" && <OrderNoteLabel>Istruzioni per la consegna<OrderNoteTextarea maxLength={500} value={fulfillment.deliveryInstructions ?? ""}
            onChange={event => onFulfillment({ ...fulfillment, deliveryInstructions: event.target.value })} /></OrderNoteLabel>}
        </fieldset>
      </section>
      {session?.actor && <>
        <section className={styles.section} aria-labelledby={`${id}-contact`}>
          <h2 id={`${id}-contact`}>Ordine di {session.actor.name}</h2>
          <p className={styles.muted}>{session.actor.email}</p>
        {phone.trim() ? <p className={styles.muted}>{phone} · <a href="/ordina/profilo">Telefono per l&apos;ordine</a></p>
          : <a href={`/accesso/telefono?ritorno=${encodeURIComponent("/ordina/checkout?sede=" + encodeURIComponent(group.storeId))}`}>Telefono per l&apos;ordine</a>}
        </section>
        {promotionsApi && <div className={styles.promotions}>
          <PromotionSelectionPanel api={promotionsApi} storeId={group.storeId} selection={fulfillment.benefits} disabled={frozen} refreshVersion={refreshVersion}
            onChange={benefits => onFulfillment({ ...fulfillment, benefits })} onTermsChange={onTermsChange} />
        </div>}
        <section className={styles.section} aria-label="Pagamento">
          {(cashAllowed || remaining !== 0) && <CheckoutChoices label="Come paghi?" value={method} disabled={frozen}
            options={[...(cashAllowed ? [{ value: "cash" as const, label: "Contanti al ritiro o alla consegna" }] : []), { value: "card", label: "Carta", disabled: belowCardMinimum || cardUnavailable }]}
            onChange={onMethod} />}
          {!cashAllowed && remaining !== 0 && <p className={styles.small}>Per questo ordine è richiesto il pagamento online.</p>}
          {belowCardMinimum && <p className={styles.small}>{cashAllowed ? "Il residuo sotto 0,50 € si salda in contanti." : "Il pagamento online richiede almeno 0,50 €."}</p>}
          {simulated ? <><p>Pagamento carta simulato: non inserire dati di carte. Non verrà effettuato alcun addebito.</p>
            <button type="button" disabled={!!documents || verifyBlocked || !canConfirm || belowCardMinimum || pending} onClick={() => onSubmit("declined")}>Simula rifiuto</button>
            {!busy && !pending && <a href="/ordina/carrello">Annulla</a>}
          </> : showCard && !cardUnavailable && <div className={styles.stripe}><IndividualStripeFields onReady={onCardReady} stripeAccount={store?.checkoutCard ?? undefined} /></div>}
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
            : pending ? <button type="button" disabled={busy} aria-describedby={`${id}-next-step`} onClick={onRecover}>Recupera tentativo gruppo</button>
            : <button type="button" disabled={!!documents || verifyBlocked || !canConfirm || method === "card" && (belowCardMinimum || remaining !== 0 && cardUnavailable)}
                aria-describedby={`${id}-next-step`} onClick={() => onSubmit(simulated ? "paid" : undefined)}>{simulated ? "Simula pagamento" : method === "card" && (cashAllowed || remaining !== 0) ? remaining === null ? "Conferma e paga" : `Conferma e paga ${money(remaining)}` : "Conferma e invia ordine"}</button>}
    </OrderActionDock>}
  </CheckoutFrame>;
}
