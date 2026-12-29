"use client";

import { PrivacyLinks, useOrderDocuments } from "@/features/privacy";
import { OrderNoteLabel, OrderNoteInput } from "@pizzaos/ui";
import {planningFailure} from "@pizzaos/domain";
import { PizzaLoading } from "@/features/loading";
import Link from "next/link";
import { useStoreClientTheme, useCustomerContact } from "../../identity";

import { isCatalogBundle, resolveMealComposition, resolveMenuComposition } from "@pizzaos/domain";
import type {
  CartPriceView, CustomerContactApi, FoodPreferencesApi, GroupCheckout as GroupCheckoutInput, GroupFulfillment, GroupOrderingApi, GroupParticipant, GroupPaymentResult, GroupQuote, GroupSharePayment, GroupSnapshot,
  IndividualApi, IndividualCheckoutResult, IndividualLine, IndividualSession, IndividualStore, PromotionsApi, OrderPushApi
} from "@pizzaos/domain";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { hasDeliveryPoint, IndividualStripeFields, type ConfirmIndividualPayment } from "../../individual-ordering";
import { appendMenuLine, MealCompositionDetails, MenuLineDetails, MenuLineEditor, OperationalMenu, useMenuPreferences, OrderingCover, OrderingMenuHeader, MenuCartEntry } from "../../menu";
import { CartPriceTimer, CartPrices, CartProductRow, cartLineUnitPrice, cartPresentationStyles, OrderActionDock, useCartPriceExpiry } from "../../cart";
import { GroupCheckout } from "./group-checkout";
import { inspectGroupCart, type GroupCartIssue } from "../group-cart-readiness";
import { OrderConfirmation } from "../../order-confirmation";
import styles from "./persistent-group-screen.module.css";
import type { StorePromotionsClientApi } from "@pizzaos/domain";
import { StorePromotionsCarousel, PromotionLineEditor, usePromotionLineContexts, promotionPreviewCatalog, promotionUnitPrice } from "../../store-promotions";

export type SharedCartView = "share" | "menu" | "cart" | "checkout";
const confirmedTerms = (value: GroupQuote) => JSON.stringify([value.quote.subtotalCents, value.quote.deliveryCents,
  value.quote.totalCents, value.quote.flexibleDiscountCents, value.quote.promotions, value.quote.lines,
  value.quote.slotId, value.quote.slotStartsAt, value.quote.slotEndsAt, value.prepaidCents ?? 0,
  value.remainingCents ?? value.quote.totalCents, value.quote.cashAllowed]);
const money = (cents: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(cents / 100);
const initialFulfillment: GroupFulfillment = { mode: "pickup", slotId: null, notes: "" };
const terms = (store: IndividualStore) => JSON.stringify({ menu: store.menu, products: store.products, ingredients: store.ingredients,
  slots: store.slots, deliveryBands: store.deliveryBands, acceptingOrders: store.acceptingOrders });
function publicGroupCatalog(store: IndividualStore): IndividualStore {
  const hidden = new Set(store.products.filter(product => product.goldenOnly).map(product => product.id));
  if (!hidden.size) return store;
  return {
    ...store,
    products: store.products.filter(product => !hidden.has(product.id)).map(product => ({ ...product,
      ...(product.pairingProductIds ? { pairingProductIds: product.pairingProductIds.filter(id => !hidden.has(id)) } : {})
    })),
    ...(store.menu ? { menu: { ...store.menu, sections: store.menu.sections.map(section => ({
      ...section, productIds: section.productIds.filter(id => !hidden.has(id))
    })).filter(section => section.productIds.length > 0) } } : {})
  };
}
function paymentLabel(payment: GroupSharePayment) {
  if (payment.simulatedCard && payment.status === "paid") return "Pagamento simulato";
  if (payment.simulatedCard && payment.status === "refunded") return "Rimborso simulato";
  return payment.wallet && payment.status === "paid" ? "Pagato con Satispay" : paymentLabels[payment.status];
}
const lockedPayment = (payment?: GroupSharePayment) => Boolean(payment && ["processing", "requires_action", "paid", "refund_pending", "refund_failed"].includes(payment.status));
const productCount = (lines: IndividualLine[]) => {
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  return `${count} ${count === 1 ? "prodotto" : "prodotti"}`;
};
const paymentLabels: Record<GroupSharePayment["status"], string> = {
  processing: "Pagamento in verifica", requires_action: "Pagamento da completare", failed: "Pagamento non riuscito",
  paid: "Pagato", refund_pending: "Rimborso in corso", refunded: "Rimborsato", refund_failed: "Rimborso da verificare"
};
function checkoutRecovery(value: unknown): "cart" | "retry" | null {
  const code = value && typeof value === "object" && "code" in value ? String(value.code) : "";
  if (["customization_changed", "product_unavailable", "inventory_changed"].includes(code)) return "cart";
  if (!code || ["service_unavailable", "internal_error", "rate_limited"].includes(code)) return "retry";
  return null;
}

function errorText(value: unknown): string {
  const code = value && typeof value === "object" && "code" in value ? String(value.code) : "";
  const messages: Record<string, string> = {
    revision_conflict: "Le scelte del gruppo sono cambiate. Controlla il riepilogo aggiornato e ripeti l’operazione.",
    group_conflict: "Hai già un gruppo: lascialo o annullalo prima di entrare in un altro.",
    group_closed: "Le scelte sono chiuse. L’organizzatore sta confermando l’ordine.",
    checkout_pending: "Un pagamento è in corso. Verifica il tentativo esistente prima di continuare.",
    idempotency_conflict: "Il tentativo originale è già salvato. Recuperalo senza cambiare la richiesta.",
    price_changed: "Il totale è cambiato. Controlla il riepilogo e conferma di nuovo.",
    customization_changed: "Una personalizzazione è cambiata. Correggi le scelte non pagate prima di continuare.",
    product_unavailable: "Un prodotto non è più disponibile. Correggi le scelte non pagate prima di continuare.",
    inventory_changed: "La disponibilità è cambiata. Riduci le quantità o scegli altri prodotti.",
    slot_unavailable: "La fascia non è più disponibile. Scegli un altro orario.",
    outside_delivery_area: "L’indirizzo è fuori dalla zona di consegna. Puoi scegliere il ritiro.",
    minimum_not_met: "Il gruppo non raggiunge il minimo per la consegna in questa zona.",
    payment_unresolved: "Un pagamento deve essere verificato. Recupera il tentativo prima di continuare.",
    online_payment_required: "Per questo ordine è richiesto il pagamento online.",
    unauthorized: "Accedi per pagare o confermare l’ordine di gruppo.",
    forbidden: "Non puoi effettuare questa operazione. Controlla il link o la tua partecipazione.",
    not_found: "Gruppo o invito non disponibile. Controlla il link ricevuto.",
    invalid_input: "Controlla nome, quantità e dati inseriti. Il pagamento anticipato con carta richiede almeno 0,50 €.",
    service_unavailable: "Connessione al servizio non disponibile. Riprova: il tentativo esistente resta recuperabile.",
    rate_limited: "Troppe richieste. Attendi qualche minuto e riprova.",
    coupon_unavailable: "Un coupon non è applicabile. Controlla codice, validità, prodotti e spesa minima.",
    coupon_limit_reached: "Gli utilizzi del coupon sono terminati. Rimuovilo.",
    loyalty_insufficient: "I punti dell’organizzatore non bastano per il premio. Togli il riscatto.",
    loyalty_unavailable: "Il premio non è applicabile. Togli il riscatto."
  };
  return messages[code] ?? (value instanceof Error ? value.message : "Non è stato possibile completare l’operazione. Riprova.");
}

function estimate(lines: IndividualLine[], store: IndividualStore | null, confirmed?: CartPriceView["lineAmounts"]): number | null {
  if (!store) return null;
  let total = 0;
  for (const [index, line] of lines.entries()) {
    const amount = confirmed?.find(item => item.lineIndex === index);
    if (amount) {
      if (amount.unitCents === null) return null;
      total += amount.unitCents * line.quantity;
      continue;
    }
    const product = store.products.find(item => item.id === line.productId);
    if (!product) return null;
    const preview = isCatalogBundle(product)
      ? resolveMealComposition(product, line.mealSelections ?? [], store.products)
      : resolveMenuComposition(product, line.selections ?? line.optionIds.map(optionId => ({ optionId, quantity: 1 })));
    total += preview.unitCents * line.quantity;
  }
  return total;
}

function LineNote({ title, personName, value, disabled, onSave }: { title: string; personName: string; value: string; disabled: boolean; onSave: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  const draftRef = useRef(value);
  const serverValue = useRef(value);
  useEffect(() => {
    if (serverValue.current === value) return;
    if (draftRef.current === serverValue.current || draftRef.current === value) {
      draftRef.current = value; setDraft(value);
    }
    serverValue.current = value;
  }, [value]);
  return <OrderNoteLabel>Note per {title}<OrderNoteInput aria-label={`Note per ${title} di ${personName}`} maxLength={500} value={draft} disabled={disabled}
    onChange={event => { draftRef.current = event.target.value; setDraft(event.target.value); }} onBlur={() => { if (draftRef.current !== value) onSave(draftRef.current); }} /></OrderNoteLabel>;
}

function ParticipantChoices({ person, store, editable, busy, avoid, onReplace, onRemove, storePromotionsApi, issues = [], lineAmounts }: {
  person: GroupParticipant; store: IndividualStore | null; editable: boolean; busy: boolean; avoid: string[]; issues?: GroupCartIssue[];
  onReplace: (lines: IndividualLine[]) => void; onRemove?: () => void;
  storePromotionsApi?: StorePromotionsClientApi;
  lineAmounts?: CartPriceView["lineAmounts"];
}) {
  const contexts = usePromotionLineContexts(storePromotionsApi, store?.id ?? "", person.lines);
  if (!store && person.lines.some((_, index) => !lockedPayment(person.payment) || !person.quotedLines?.[index]?.name)) {
    return <section aria-label={person.name}><PizzaLoading compact label="Caricamento del menu…" /></section>;
  }
  return <section aria-label={person.name} className={person.lines.length ? styles.choices : `${styles.choices} ${styles.emptyChoices}`}>
    {person.lines.length === 0 && <p className={styles.small}>Nessun articolo scelto.</p>}
    <div>{person.lines.map((line, index) => {
      const context = line.promotionActivationId ? contexts[line.promotionActivationId] : undefined;
      const catalog = context ? promotionPreviewCatalog(context.catalog, context.promotion) : store;
      const product = catalog?.products.find(item => item.id === line.productId);
      const frozen = lockedPayment(person.payment) ? person.quotedLines?.[index] : undefined;
      const issue = issues.find(item => item.lineIndex === index);
      const title = frozen?.name ?? product?.name ?? "Prodotto non più nel menu";
      const confirmed = lineAmounts?.find(item => item.lineIndex === index);
      const estimateCents = confirmed ? confirmed.unitCents === null ? null : confirmed.unitCents * line.quantity : estimate([line], catalog);
      const price = frozen ? frozen.quantity * frozen.unitCents : lockedPayment(person.payment) || line.promotionActivationId && !context ? null
        : context && estimateCents !== null ? promotionUnitPrice(context.catalog, context.promotion, estimateCents) : estimateCents;
      return <CartProductRow key={line.promotionActivationId ?? `${line.productId}-${index}`} name={title} title={<>{line.quantity} × {title}</>} quantity={line.quantity} amount={price} disabled={busy} ariaSuffix={` di ${person.name}`}
        onQuantity={editable && !line.promotionActivationId ? next => onReplace(next === 0 ? person.lines.filter((_, i) => i !== index) : person.lines.map((item, i) => i === index ? { ...item, quantity: next } : item)) : undefined}
        onRemove={editable ? () => onReplace(person.lines.filter((_, i) => i !== index)) : undefined} details={<>
        {lockedPayment(person.payment) ? frozen?.composition && <><MealCompositionDetails composition={frozen.composition} />{frozen.composition.choices.length > 0 && <p className={styles.small}>{frozen.composition.choices.map(choice => `${choice.quantity > 1 ? `${choice.quantity} × ` : ""}${choice.name}`).join(", ")}</p>}</>
          : <MenuLineDetails product={product} line={line} products={catalog?.products} avoid={avoid} showUnknown={Boolean(store?.menu)} />}
        {line.promotionActivationId && <p className={styles.small}>{context?.promotion.title ?? "Promozione attivata"}</p>}
        {!editable && (frozen?.notes ?? line.notes) && <p className={styles.small}>{frozen?.notes ?? line.notes}</p>}
        </>}>
        {issue && <div className={styles.cartIssue} role="alert" tabIndex={-1} data-group-cart-issue>
          <strong>{issue.productName} · {issue.participantName}</strong>
          <ul>{issue.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
        </div>}
        {editable ? <LineNote title={title} personName={person.name} value={line.notes} disabled={busy}
          onSave={notes => onReplace(person.lines.map((item, i) => i === index ? { ...item, notes } : item))} /> : null}
        {editable && <div className={styles.row}>
          {line.promotionActivationId && store && storePromotionsApi && <PromotionLineEditor api={storePromotionsApi} storeId={store.id} line={line} disabled={busy} avoid={avoid} onSave={updated => onReplace(person.lines.map((item, i) => i === index ? updated : item))} />}
          {!line.promotionActivationId && store && product && <MenuLineEditor className={cartPresentationStyles.removeButton} store={store} product={product} line={line} disabled={busy} avoid={avoid}
            onSave={updated => onReplace(person.lines.map((item, i) => i === index ? updated : item))} />}
        </div>}
      </CartProductRow>;
    })}</div>
    {editable && <Link className={styles.addLink} href={`/ordina?partecipante=${encodeURIComponent(person.id)}#il-menu`}>Aggiungi prodotto</Link>}
    {onRemove && <button type="button" className={styles.textButton} disabled={busy} onClick={onRemove}>Rimuovi partecipante {person.name}</button>}
  </section>;
}

export function PersistentGroupScreen({ api, individualApi, contactApi, promotionsApi, storePromotionsApi, preferencesApi, pushApi, groupId, inviteToken, refreshVersion = 0, connection: updatesConnection = "", view: requestedView = "share", initialGroup, onGroupEnded, onSnapshot, contextReady = true, initialCatalog, initialSession }: {
  storefront?: boolean; view?: SharedCartView; initialGroup?: GroupSnapshot;
  api: GroupOrderingApi; individualApi: IndividualApi; contactApi?: CustomerContactApi; promotionsApi?: PromotionsApi; preferencesApi?: FoodPreferencesApi; pushApi?: OrderPushApi; groupId?: string; inviteToken?: string; refreshVersion?: number; connection?: string;
  onGroupEnded?: (group: GroupSnapshot) => void;
  onSnapshot?: (group: GroupSnapshot) => void;
  storePromotionsApi?: StorePromotionsClientApi;
  contextReady?: boolean;
  initialCatalog?: IndividualStore;
  initialSession?: IndividualSession;
}) {
  const contextReadyRef = useRef(contextReady);
  contextReadyRef.current = contextReady;
  const activeId = groupId ?? initialGroup?.id;
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const [leftGroup, setLeftGroup] = useState(false);
  const transitionAttempt = useRef<{ revision: number; idempotencyKey: string } | null>(null);
  const [group, setGroup] = useState<GroupSnapshot | null>(initialGroup ?? null);
  const [session, setSession] = useState<IndividualSession | null>(initialSession ?? null);
  const [sessionError, setSessionError] = useState("");
  const [sessionLoading, setSessionLoading] = useState(!initialSession);
  const [liveStore, setStore] = useState<IndividualStore | null>(() =>
    initialCatalog && initialCatalog.id === initialGroup?.storeId ? publicGroupCatalog(initialCatalog) : null);
  const store = group?.prices?.catalog ?? liveStore;
  useStoreClientTheme(store);
  const [fulfillment, setFulfillment] = useState<GroupFulfillment>(initialGroup?.fulfillment ?? initialFulfillment);
  const [preview, setPreview] = useState<{ input: typeof fulfillment; advice: import("@pizzaos/domain").IndividualQuote["planningAdvice"]; key: string }>();
  const [quote, setQuote] = useState<GroupQuote | null>(null);
  const shareDocuments = useOrderDocuments(session, individualApi);
  const contact = useCustomerContact(contactApi, session?.actor?.id);
  const { phone } = contact;
  const [preferredMethod, setMethod] = useState<"cash" | "card">("cash");
  const cashAllowed = quote?.quote.cashAllowed !== false;
  const method = cashAllowed ? preferredMethod : "card";
  const [busy, setBusy] = useState(false);
  const [refund, setRefund] = useState<{ groupId: string; revision: number; paymentId: string } | null>(null);
  const refundDialog = useRef<HTMLDialogElement>(null);
  const refundTrigger = useRef<HTMLButtonElement | null>(null);
  const refundFocusReturn = useRef<HTMLElement | null>(null);
  const refundTitleId = useId();
  const refundPayment = refund?.groupId === group?.id && refund?.revision === group?.revision
    ? group?.payments?.find(payment => payment.id === refund?.paymentId && payment.canRefund)
      ?? group?.participants.find(person => person.payment?.id === refund?.paymentId && person.payment?.canRefund)?.payment
    : undefined;
  const refundOpen = Boolean(refundPayment);
  useEffect(() => {
    if (!refundOpen) return;
    const panel = refundDialog.current;
    const trigger = refundTrigger.current ?? document.activeElement;
    panel?.showModal();
    return () => { panel?.close(); if (trigger instanceof HTMLElement) refundFocusReturn.current = trigger; };
  }, [refundOpen]);
  useEffect(() => {
    if (refundOpen || !contextReady || busy) return;
    const trigger = refundFocusReturn.current;
    refundFocusReturn.current = null;
    if (trigger?.isConnected && (document.activeElement === document.body || document.activeElement === trigger)) {
      trigger.focus({ preventScroll: true });
    }
  }, [refundOpen, contextReady, busy]);
  const [localPending, setLocalPending] = useState(false);
  const [error, setError] = useState("");
  const [errorRecovery, setErrorRecovery] = useState<"cart" | "retry" | null>(null);
  const [outsideDeliveryArea, setOutsideDeliveryArea] = useState(false);
  const [connection, setConnection] = useState("");
  const [inviteCopied, setInviteCopied] = useState(false);
  const [cardReady, setCardReady] = useState(false);
  const [name, setName] = useState("");
  const [editingName, setEditingName] = useState(false);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [result, setResult] = useState<IndividualCheckoutResult | null>(null);
  const [showSharePayment, setShowSharePayment] = useState(false);
  const [sharePriceChange, setChangedSharePayment] = useState<GroupPaymentResult | null>(null);
  const [sharePaymentInFlight, setSharePaymentInFlight] = useState<"pay" | "changed" | "recover" | null>(null);
  const preferences = useMenuPreferences(preferencesApi, session?.actor?.id);
  const groupRef = useRef<GroupSnapshot | null>(initialGroup ?? null);
  const storeRef = useRef<IndividualStore | null>(liveStore);
  const busyRef = useRef(false);
  const quoteRequest = useRef(0);
  const quoteQueued = useRef(false);
  useEffect(() => () => { quoteRequest.current++; }, []);
  const [quoteRetry, setQuoteRetry] = useState(0);
  const initialDetails = useRef(Boolean(initialGroup));
  const fulfillmentRef = useRef(fulfillment);
  const confirmPayment = useRef<ConfirmIndividualPayment | null>(null);
  const [selectedWallet, setShareWallet] = useState<"satispay">();
  const shareAttempt = useRef<string | null>(null);
  const sharePaymentRef = useRef<HTMLDivElement>(null);
  const [cartAttemptedFor, setCartAttemptedFor] = useState<string | null>(null);
  const [blockedCheckoutFor, setBlockedCheckoutFor] = useState<string | null>(null);
  const [checkoutAdmittedFor, setCheckoutAdmittedFor] = useState<string | null>(null);
  const cartIssueRoot = useRef<HTMLElement>(null);
  const promotionContexts = usePromotionLineContexts(storePromotionsApi, group?.storeId ?? "", group?.participants.flatMap(person => person.lines) ?? [], refreshVersion);
  const promotionCatalogs = Object.fromEntries(Object.entries(promotionContexts).map(([id, context]) => [id, promotionPreviewCatalog(context.catalog, context.promotion)]));
  const cartReadiness = group ? inspectGroupCart(group, store, promotionCatalogs) : { pending: true, issues: [] };
  const needsCart = Boolean(group && group.role === "host" && checkoutAdmittedFor !== group.id && !busy && !localPending && !group.checkoutPending
    && !["submitted", "cancelled"].includes(group.status) && cartReadiness.issues.length);
  const view = requestedView === "checkout" && (needsCart || blockedCheckoutFor === group?.id) ? "cart" : requestedView;
  const showCartIssues = Boolean(group && (cartAttemptedFor === group.id || requestedView === "checkout"));
  useEffect(() => {
    if (requestedView === "checkout" && needsCart && group) setBlockedCheckoutFor(group.id);
    if (requestedView === "checkout" && group && !cartReadiness.pending && !cartReadiness.issues.length && blockedCheckoutFor !== group.id) setCheckoutAdmittedFor(group.id);
  }, [requestedView, needsCart, group, cartReadiness.pending, cartReadiness.issues.length, blockedCheckoutFor]);
  const focusCartIssue = () => {
    requestAnimationFrame(() => {
      const panel = cartIssueRoot.current?.querySelector<HTMLElement>("[data-group-cart-issue]");
      const details = panel?.closest("details");
      if (details) details.open = true;
      panel?.focus({ preventScroll: true });
      panel?.scrollIntoView?.({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "auto" : "smooth", block: "center" });
    });
  };
  const identityGeneration = useRef(0);
  const identityMounted = useRef(false);
  const loadIdentity = useCallback(async () => {
    const request = ++identityGeneration.current;
    setSessionLoading(true); setSessionError("");
    try {
      const identity = await individualApi.session();
      if (identityMounted.current && request === identityGeneration.current) setSession(identity);
    } catch (failure) {
      if (identityMounted.current && request === identityGeneration.current) setSessionError(errorText(failure));
    } finally { if (identityMounted.current && request === identityGeneration.current) setSessionLoading(false); }
  }, [individualApi]);
  const onCardReady = useCallback((confirm: ConfirmIndividualPayment | null) => { confirmPayment.current = confirm; setCardReady(Boolean(confirm)); }, []);
  const invalidateQuote = useCallback(() => {
    quoteRequest.current++; setQuote(null); setQuoteRetry(value => value + 1);
    if (busyRef.current) quoteQueued.current = true;
  }, []);
  const applyGroup = useCallback((next: GroupSnapshot) => {
    if (!identityMounted.current || next.id !== activeIdRef.current) return;
    if (storeRef.current && storeRef.current.id !== next.storeId) { storeRef.current = null; setStore(null); }
    const previous = groupRef.current;
    if (previous?.id === next.id && previous.revision > next.revision) return;
    if (previous?.role === "participant" && next.role === "visitor" && !next.participantId && next.status !== "submitted") {
      onGroupEnded?.(previous); setLeftGroup(true); return;
    }
    if (!previous || previous.revision !== next.revision || previous.status !== next.status
      || previous.prices?.revision !== next.prices?.revision || previous.prices?.reviewRequired !== next.prices?.reviewRequired) invalidateQuote();
    if (next.payments?.some(payment => payment.own && payment.status === "failed"
      && !previous?.payments?.some(old => old.id === payment.id && old.status === "failed"))) shareAttempt.current = null;
    groupRef.current = next; setGroup(next); setLocalPending(Boolean(next.checkoutPending)); onSnapshot?.(next);
    if (!initialDetails.current) {
      initialDetails.current = true;
      const details = next.fulfillment ?? initialFulfillment;
      fulfillmentRef.current = details; setFulfillment(details);
    }
  }, [invalidateQuote, onGroupEnded, onSnapshot]);
  const refreshRequest = useRef(0);
  const refreshQueued = useRef(false);
  const cancelRefresh = useCallback(() => { refreshRequest.current++; }, []);
  const refresh = useCallback(async () => {
    if (!identityMounted.current || !activeId || activeId !== activeIdRef.current) return;
    const request = ++refreshRequest.current;
    const knownStoreId = groupRef.current?.storeId;
    const loadCatalog = individualApi.publicCatalog ?? individualApi.catalog;
    const catalogRequest = knownStoreId ? loadCatalog(knownStoreId) : null;
    void catalogRequest?.catch(() => { /* Preserve early failures for the owning await below. */ });
    const next = await api.read(activeId, inviteToken);
    if (request !== refreshRequest.current || activeId !== activeIdRef.current) return;
    const previous = groupRef.current;
    if (previous?.exitStatus && next.role === "visitor" && !next.participantId) {
      onGroupEnded?.(previous); setLeftGroup(true); return;
    }
    if (previous && next.status === "cancelled" && previous.status !== "cancelled") onGroupEnded?.(next);
    applyGroup(next);
    const catalog = publicGroupCatalog(await (knownStoreId === next.storeId && catalogRequest ? catalogRequest : loadCatalog(next.storeId)));
    if (request !== refreshRequest.current || groupRef.current?.id !== next.id) return;
    if (storeRef.current && terms(storeRef.current) !== terms(catalog)) invalidateQuote();
    storeRef.current = catalog; setStore(catalog);
  }, [activeId, api, individualApi, inviteToken, applyGroup, invalidateQuote, onGroupEnded]);
  const refreshPrices = useCallback(() => {
    if (busyRef.current) { refreshQueued.current = true; return; }
    void refresh().catch(() => setConnection("Non è stato possibile aggiornare i prezzi del gruppo."));
  }, [refresh]);
  const hasUnpaidLines = Boolean(group?.participants.some(person => person.lines.length && !lockedPayment(person.payment)));
  const hasPriceGuarantee = hasUnpaidLines && Boolean(group?.prices?.expiresAt || group?.prices?.reviewRequired);
  const priceExpired = useCartPriceExpiry(hasPriceGuarantee ? group?.prices?.expiresAt : null, refreshPrices);
  const pricesBlocked = hasUnpaidLines && Boolean(group?.prices?.reviewRequired || priceExpired);
  useEffect(() => {
    if (!hasPriceGuarantee) return;
    const refreshVisible = () => { if (!document.hidden) refreshPrices(); };
    window.addEventListener("focus", refreshVisible);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => { window.removeEventListener("focus", refreshVisible); document.removeEventListener("visibilitychange", refreshVisible); };
  }, [hasPriceGuarantee, refreshPrices]);

  useEffect(() => {
    identityMounted.current = true;
    setTargetId(new URLSearchParams(window.location.search).get("partecipante"));
    void loadIdentity();
    return () => { identityMounted.current = false; };
  }, [loadIdentity]);
  useEffect(() => {
    if (!activeId) return;
    let alive = true;
    let inFlight = false;
    const poll = async () => {
      if (!alive || inFlight) return;
      if (busyRef.current) { refreshQueued.current = true; return; }
      inFlight = true;
      try { await refresh(); if (alive) setConnection(""); }
      catch { if (alive) setConnection("Aggiornamenti interrotti. Riprovo automaticamente."); }
      finally { inFlight = false; }
    };
    void poll();
    return () => { alive = false; cancelRefresh(); };
  }, [activeId, refreshVersion, refresh, cancelRefresh]);

  async function run(work: () => Promise<void>) {
    if (busyRef.current || !contextReadyRef.current) return;
    busyRef.current = true; setBusy(true); setError(""); setErrorRecovery(null); setOutsideDeliveryArea(false);
    try { await work(); }
    catch (failure) {
      if (failure && typeof failure === "object" && "code" in failure && failure.code === "documents_required") await loadIdentity();
      setOutsideDeliveryArea(Boolean(failure && typeof failure === "object" && "code" in failure && failure.code === "outside_delivery_area"));
      if (failure && typeof failure === "object" && "code" in failure && failure.code === "revision_conflict") transitionAttempt.current = null;
      setError(errorText(failure)); setErrorRecovery(checkoutRecovery(failure)); invalidateQuote();
      if (activeId) await refresh().catch(() => {});
    }
    finally {
      busyRef.current = false; setBusy(false);
      if (quoteQueued.current && identityMounted.current) {
        quoteQueued.current = false; setQuoteRetry(value => value + 1);
      }
      if (refreshQueued.current && identityMounted.current) {
        refreshQueued.current = false;
        void refresh().catch(() => setConnection("Aggiornamenti interrotti. Riprovo automaticamente."));
      }
    }
  }
  async function runSharePayment(phase: "pay" | "changed" | "recover", work: () => Promise<void>) {
    await run(async () => {
      setSharePaymentInFlight(phase);
      try { await work(); }
      finally { setSharePaymentInFlight(null); }
    });
  }
  async function replace(participantId: string, lines: IndividualLine[]) {
    const current = groupRef.current;
    if (!current) return;
    const first = Boolean(api.prices && !current.prices?.expiresAt && !current.participants.some(person => person.lines.length));
    applyGroup(await api.replaceLines(current.id, { participantId, revision: current.revision, lines,
      ...(first ? { expectedPrices: lines.map(line => cartLineUnitPrice(line, store)) } : {}) }));
  }
  async function changePrices(action: "extend" | "renew" | "review", participantId?: string, lineIndex?: number) {
    const current = groupRef.current;
    if (!api.prices || !current?.prices) return;
    cancelRefresh();
    applyGroup(await api.prices(current.id, { action, revision: current.prices.revision,
      ...(participantId !== undefined ? { participantId } : {}), ...(lineIndex !== undefined ? { lineIndex } : {}) }));
  }
  function changeFulfillment(next: GroupFulfillment) {
    if (outsideDeliveryArea) { setError(""); setErrorRecovery(null); setOutsideDeliveryArea(false); }
    fulfillmentRef.current = next; setFulfillment(next); invalidateQuote();
  }
  async function acceptResult(next: IndividualCheckoutResult, expectedGroupId: string) {
    if (!identityMounted.current || expectedGroupId !== activeIdRef.current) return;
    setResult(next);
    if (next.clientSecret && confirmPayment.current) {
      await confirmPayment.current(next.clientSecret, ...(next.stripeAccount ? [{ stripeAccount: next.stripeAccount }] as const : []));
      if (!identityMounted.current || expectedGroupId !== activeIdRef.current) return;
      setResult(await individualApi.reconcile(next.order.id));
    }
    await refresh();
    if (identityMounted.current && expectedGroupId === activeIdRef.current && next.order.simulatedCard && next.order.payment === "failed") setError(paymentLabels.failed);
  }
  async function submit(simulation?: GroupCheckoutInput["simulation"]) {
    const current = groupRef.current;
    if (!current || !quote || !phone.trim() || contact.loading || pricesBlocked) return;
    const request = ++quoteRequest.current;
    const details = fulfillmentRef.current;
    let next: GroupQuote;
    try { next = await api.quote(current.id, { revision: current.revision, fulfillment: details }); }
    catch (failure) { if (request === quoteRequest.current) throw failure; return; }
    // This command already started with a ready context. A same-epoch background
    // reread must not cancel it; request/revision/details and the service still gate the write.
    if (!identityMounted.current || current.id !== activeIdRef.current || request !== quoteRequest.current
      || details !== fulfillmentRef.current || next.revision !== groupRef.current?.revision) return;
    setQuote(next);
    if (next.quote.cashAllowed === false) setMethod("card");
    if (confirmedTerms(next) !== confirmedTerms(quote)) {
      const amountChanged = next.quote.totalCents !== quote.quote.totalCents || (next.prepaidCents ?? 0) !== (quote.prepaidCents ?? 0)
        || (next.remainingCents ?? next.quote.totalCents) !== (quote.remainingCents ?? quote.quote.totalCents);
      setError(amountChanged ? "Il totale è cambiato. Controlla il riepilogo e conferma di nuovo."
        : "Il riepilogo è cambiato. Controlla le scelte e conferma di nuovo."); return;
    }
    const input: GroupCheckoutInput = { revision: next.revision, fingerprint: next.quote.fingerprint, fulfillment: details,
      phone, method, ...(simulation ? { simulation } : {}), idempotencyKey: crypto.randomUUID() };
    setLocalPending(true);
    await acceptResult(await api.checkout(current.id, input), current.id);
  }
  async function recover() {
    const current = groupRef.current;
    if (!current) return;
    setLocalPending(true);
    await acceptResult(await api.recover(current.id), current.id);
  }
  async function confirmShare(result: GroupPaymentResult) {
    if (!result.clientSecret || !confirmPayment.current) return;
    if (result.payment.wallet) await confirmPayment.current(result.clientSecret, {
      wallet: result.payment.wallet, reference: result.payment.id, stripeAccount: result.stripeAccount, authenticationRequired: result.authenticationRequired
    });
    else if (result.stripeAccount) await confirmPayment.current(result.clientSecret, { stripeAccount: result.stripeAccount });
    else await confirmPayment.current(result.clientSecret);
  }
  async function payShare(simulation?: GroupCheckoutInput["simulation"]) {
    const current = groupRef.current;
    if (!current || pricesBlocked || amount === null) return;
    shareAttempt.current ??= crypto.randomUUID();
    const next = await api.payShare(current.id, { revision: current.revision, idempotencyKey: shareAttempt.current, ...(simulation ? { simulation, expectedCents: amount } : shareWallet ? { wallet: shareWallet } : {}) });
    if (!identityMounted.current || current.id !== activeIdRef.current) return;
    if (next.payment.simulatedCard) {
      shareAttempt.current = null;
      applyGroup(next.group);
      if (next.payment.status === "failed") setError(paymentLabels.failed);
      return;
    }
    // Keep the current Elements mounted until its confirmation, including 3DS, completes.
    if (next.payment.amountCents !== amount) { applyGroup(next.group); setChangedSharePayment(next); return; }
    await confirmShare(next);
    if (!identityMounted.current || current.id !== activeIdRef.current) return;
    const reconciled = await api.reconcileShare(current.id, next.payment.id);
    applyGroup(reconciled.group);
    if (["paid", "failed"].includes(reconciled.payment.status)) shareAttempt.current = null;
  }
  async function confirmChangedShare() {
    if (!changedSharePayment || !groupRef.current) return;
    const currentId = groupRef.current.id;
    // Another tab can already have completed the authorization for this attempt.
    if (changedCharge?.status === "requires_action" && changedSharePayment.group.revision === groupRef.current.revision) {
      await confirmShare(changedSharePayment);
    }
    if (!identityMounted.current || currentId !== activeIdRef.current) return;
    const next = await api.reconcileShare(currentId, changedSharePayment.payment.id);
    applyGroup(next.group); setChangedSharePayment(null);
    if (["paid", "failed"].includes(next.payment.status)) shareAttempt.current = null;
  }
  async function reconcileShare(payment: GroupSharePayment) {
    if (!groupRef.current) return;
    const currentId = groupRef.current.id;
    const next = await api.reconcileShare(currentId, payment.id);
    if (!identityMounted.current || currentId !== activeIdRef.current) return;
    applyGroup(next.group);
    if (next.clientSecret && confirmPayment.current) {
      await confirmShare(next);
      if (!identityMounted.current || currentId !== activeIdRef.current) return;
      applyGroup((await api.reconcileShare(currentId, payment.id)).group);
    }
  }
  async function shareInvitation(invitation: string) {
    setInviteCopied(false);
    if (navigator.share) {
      try { await navigator.share({ title: "Ordine di gruppo", url: invitation }); return; }
      catch (failure) { if (failure instanceof Error && failure.name === "AbortError") return; }
    }
    if (!navigator.clipboard) throw new Error("Seleziona il link e copialo per condividerlo.");
    try { await navigator.clipboard.writeText(invitation); setInviteCopied(true); }
    catch { throw new Error("Non è stato possibile copiare il link. Selezionalo e copialo per condividerlo."); }
  }

  const quoteGroupId = group?.id;
  const quoteGroupRevision = group?.revision;
  const quoteGroupReady = group?.role === "host" && !group.checkoutPending && !["submitted", "cancelled"].includes(group.status)
    && group.participants.some(person => person.lines.length > 0);
  const quoteAccountId = session?.actor?.id;
  const quoteStoreAcceptingOrders = store?.acceptingOrders;
  const previewKey = JSON.stringify([quoteGroupId,quoteGroupRevision,store?.id,store?.plannedWindows?.discount]);
  const previewOnly = Boolean(store?.plannedWindows && (fulfillment.slotId === "" || fulfillment.flexibleSlotId === ""));
  useEffect(() => {
    if (busyRef.current || !contextReady || pricesBlocked || view !== "checkout" || cartReadiness.pending || !quoteGroupId || quoteGroupRevision === undefined || !quoteGroupReady || !quoteAccountId || sessionLoading || sessionError ||
      !quoteStoreAcceptingOrders || localPending ||
      (!previewOnly && (fulfillment.slotId === "" || fulfillment.flexibleSlotId === "")) ||
      (fulfillment.mode === "delivery" && !hasDeliveryPoint(fulfillment.address))) return;
    const request = ++quoteRequest.current;
    let active = true;
    setError(""); setErrorRecovery(null); setOutsideDeliveryArea(false);
    const timer = setTimeout(() => {
      void api.quote(quoteGroupId, { revision: quoteGroupRevision, fulfillment:previewOnly ? {...fulfillment,slotId:null,flexibleSlotId:undefined} : fulfillment }).then(next => {
        if (active && request === quoteRequest.current && next.revision === groupRef.current?.revision) {
          if(previewOnly) { setPreview({key:previewKey,input:fulfillment,advice:next.quote.planningAdvice}); return; }
          setQuote(next);
          if (next.quote.cashAllowed === false) setMethod("card");
        }
      }).catch(failure => {
        if (!active || request !== quoteRequest.current) return;
        setQuote(null);
        const alternatives=planningFailure(failure);
        if(alternatives)setPreview({key:previewKey,input:fulfillment,advice:alternatives});
        setError(errorText(failure)); setErrorRecovery(checkoutRecovery(failure));
        setOutsideDeliveryArea(Boolean(failure && typeof failure === "object" && "code" in failure && failure.code === "outside_delivery_area"));
      });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [api, view, contextReady, pricesBlocked, cartReadiness.pending, quoteGroupId, quoteGroupRevision, quoteGroupReady, quoteAccountId, sessionLoading, sessionError, quoteStoreAcceptingOrders, fulfillment, localPending, quoteRetry, previewOnly, previewKey]);

  const host = group?.role === "host";
  const pending = localPending || Boolean(group?.checkoutPending);
  const own = group?.participants.find(person => person.id === group.participantId);
  const ownPayment = own?.payment ?? group?.payments?.find(payment => payment.participantId === own?.id && payment.status !== "refunded" && payment.status !== "failed")
    ?? group?.payments?.slice().reverse().find(payment => payment.own && payment.participantId === own?.id && payment.simulatedCard && payment.status === "refunded");
  const ownLocked = lockedPayment(ownPayment);
  const shareNeedsRecovery = Boolean(ownPayment && ["requires_action", "processing"].includes(ownPayment.status));
  // The command can return the reserved payment before the snapshot includes it.
  // A newer snapshot or a terminal record supersedes that provisional result.
  const changedCharge = sharePriceChange && (ownPayment
    ?? group?.payments?.find(payment => payment.id === sharePriceChange.payment.id)
    ?? (group?.id === sharePriceChange.group.id && group.revision === sharePriceChange.group.revision ? sharePriceChange.payment : undefined));
  const changedSharePayment = changedCharge && changedCharge.id === sharePriceChange?.payment.id
    && ["processing", "requires_action"].includes(changedCharge.status) ? sharePriceChange : null;
  useEffect(() => {
    if (!group || busy || !window.location.hash.startsWith("#ritorno-satispay=")) return;
    const reference = new URLSearchParams(window.location.hash.slice(1)).get("ritorno-satispay");
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    if (!ownPayment?.wallet || !shareNeedsRecovery || ownPayment.id !== reference) return;
    const id = group.id;
    void api.reconcileShare(id, ownPayment.id).then(result => {
      if (identityMounted.current && activeIdRef.current === id) applyGroup(result.group);
    }).catch(() => { /* Keep explicit recovery available. */ });
  }, [api, group, ownPayment, shareNeedsRecovery, busy, applyGroup]);
  const sharePaymentAction = sharePaymentInFlight ?? (changedSharePayment ? "changed" : shareNeedsRecovery ? "recover" : !ownLocked ? "pay" : null);
  const open = group?.status === "open";
  const editable = (person: GroupParticipant) => Boolean(!(group?.exitStatus && person.id === own?.id) && (open || host && group?.status === "closed") && !pending && !lockedPayment(person.payment) && (host || person.id === own?.id));
  const target = host && targetId ? group?.participants.find(person => person.id === targetId) ?? own : own;
  const invitationToken = group?.inviteToken ?? inviteToken;
  const invitation = group && invitationToken ? `${typeof window === "undefined" ? "" : window.location.origin}/ordina/gruppo/${encodeURIComponent(group.id)}#invito=${encodeURIComponent(invitationToken)}` : "";
  const validQuote = quote && quote.revision === group?.revision && !pending && !pricesBlocked;
  const remaining = quote?.remainingCents ?? quote?.quote.totalCents ?? 0;
  const canConfirm = host && session?.actor && validQuote && phone.trim()
    && (method === "cash" && cashAllowed || remaining === 0 || remaining >= 50 && (store?.simulatedCard || cardReady));
  const amountsFor = (id: string) => group?.prices?.lineAmounts?.filter(item => item.participantId === id);
  const amount = ownPayment && ownLocked ? ownPayment.amountCents : estimate(own?.lines ?? [], store, own && amountsFor(own.id));
  const displayedShareAmount = changedSharePayment?.payment.amountCents ?? amount;
  const participantAmounts = group?.participants.map(person => person.payment && lockedPayment(person.payment) ? person.payment.amountCents : estimate(person.lines, store, amountsFor(person.id))) ?? [];
  const groupEstimate = participantAmounts.every(value => value !== null) ? participantAmounts.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null;
  const prepaidCents = group?.participants.reduce((sum, person) => sum + (person.payment?.status === "paid" ? person.payment.amountCents : 0), 0) ?? 0;
  const ownCount = own?.lines.reduce((sum, line) => sum + line.quantity, 0) ?? 0;
  const acceptsSatispay = !store?.simulatedCard && liveStore?.acceptsSatispay && liveStore.checkoutCard === store?.checkoutCard && liveStore.id === group?.storeId && amount !== null && amount >= 50 && amount <= 99_999_999;
  const shareWallet = acceptsSatispay ? selectedWallet : undefined;
  const shareCardUnavailable = !store?.simulatedCard && store?.acceptingCards === false;
  const showShareFields = Boolean(session?.actor && (sharePaymentInFlight || changedSharePayment || shareNeedsRecovery
    || !shareCardUnavailable && showSharePayment && open && ownCount > 0 && !ownLocked && amount !== null && amount >= 50));
  const hasLines = Boolean(group?.participants.some(person => person.lines.length));
  const active = group && !["submitted", "cancelled"].includes(group.status);
  const leaveGroup = () => void run(async () => {
    const current = groupRef.current;
    if (!current) return;
    if (current.exitStatus === "refund_failed") transitionAttempt.current = null;
    transitionAttempt.current ??= { revision: current.revision, idempotencyKey: crypto.randomUUID() };
    const next = await api.leave(current.id, transitionAttempt.current);
    if (!identityMounted.current || current.id !== activeIdRef.current) return;
    const remaining = next.groups.find(item => item.id === next.activeId);
    if (remaining) applyGroup(remaining);
    else { onGroupEnded?.(current); setLeftGroup(true); }
  });
  const cancelGroup = () => void run(async () => {
    const current = groupRef.current;
    if (!current) return;
    transitionAttempt.current ??= { revision: current.revision, idempotencyKey: crypto.randomUUID() };
    const next = await api.cancel(current.id, transitionAttempt.current);
    if (!identityMounted.current || current.id !== activeIdRef.current) return;
    applyGroup(next); onGroupEnded?.(next);
  });
  const signIn = `/accesso?ritorno=${encodeURIComponent(view === "checkout" && group ? "/ordina/checkout?sede=" + encodeURIComponent(group.storeId) : "/ordina/carrello")}`;
  const beginSharePayment = () => {
    setShowSharePayment(true);
    requestAnimationFrame(() => { sharePaymentRef.current?.scrollIntoView?.({ behavior: "smooth", block: "center" }); sharePaymentRef.current?.focus({ preventScroll: true }); });
  };

  if (host && result?.order.submittedAt && !["pending_payment", "cancelled"].includes(result.order.status) && group?.status !== "cancelled") {
    return <OrderConfirmation simulatedCard={result.order.simulatedCard} orderId={result.order.id} storeId={result.order.storeId} accountId={session?.actor?.id}
      pushApi={pushApi} awaitingAcceptance={result.order.status === "awaiting_acceptance"} />;
  }
  if (leftGroup) return <main className={styles.page}><h1>Hai lasciato il gruppo</h1><p>Il tuo carrello è vuoto.</p><a className={styles.primaryLink} href="/ordina">Sfoglia il menu</a></main>;
  if (!error && !sessionError && !connection && (!group && Boolean(activeId) || !session && sessionLoading || group && !store && (view === "menu" || view === "checkout" || view === "cart" && !group.participants.some(person => lockedPayment(person.payment) && person.quotedLines?.some(line => Boolean(line.name)))))) {
    return <PizzaLoading label="Caricamento del gruppo…" />;
  }
  return <>
    {view === "menu" && <OrderingCover store={store ?? undefined} profilePending={sessionLoading || !!sessionError} profileHref={session?.actor ? "/ordina/profilo" : signIn} profileLabel={!session || session.actor ? "Apri profilo" : "Accedi"} />}
    <main ref={cartIssueRoot} inert={!contextReady && !busy ? true : undefined} className={view === "share" ? `${styles.page} ${styles.sharePage}` : `${styles.orderingPage} ${view === "menu" ? styles.menuPage : view === "cart" ? styles.cartPage : styles.checkoutPage}`}>
    {view === "share" && <header className={styles.header}><span className={styles.eyebrow}>PizzaOS · Insieme a tavola</span>
      <h1>Ordine di gruppo</h1>
      {group && <div className={styles.groupIdentity}><span>Gruppo</span><strong>{group.name}</strong></div>}
      {view === "share" && <p className={styles.lead}>Pensa solo a cosa vuoi mangiare, mentre i tuoi amici scelgono.</p>}
    </header>}
    {view === "menu" && <OrderingMenuHeader store={store} showActions={false} />}
    {view === "menu" && store && storePromotionsApi && <StorePromotionsCarousel api={storePromotionsApi} storeId={store.id} refreshVersion={refreshVersion} />}
    {view === "cart" && <header className={styles.cartHeader}>
      <Link className={styles.backButton} href="/ordina#il-menu">← Menu</Link><div className={styles.cartTitleRow}><h1>Carrello condiviso</h1>
        {group?.prices?.expiresAt && hasPriceGuarantee && active && group.role !== "visitor" && !pending && <CartPriceTimer key={group.prices.expiresAt} expiresAt={group.prices.expiresAt} expired={priceExpired} />}</div>
      <p>Rivedi prodotti, quantità e totale prima del checkout.</p>
    </header>}
    {error && <div role="alert" className={styles.error}>{error}</div>}
    {sessionError && <div role="alert" className={styles.error}><p>{sessionError}</p><button type="button" disabled={busy || sessionLoading} onClick={() => void run(async () => { await Promise.all([loadIdentity(), refresh()]); })}>Riprova accesso</button></div>}
    {!session && sessionLoading && <p role="status" className={styles.srOnly}>Verifica dell’accesso…</p>}
    {(connection || updatesConnection) && <div role="status" className={styles.small}>{connection || updatesConnection}{connection && (!group || !store) && <button type="button" disabled={busy} onClick={() => void run(async () => { await refresh(); setConnection(""); })}>Riprova</button>}</div>}

    {group && view !== "checkout" && <PrivacyLinks storeId={group.storeId} />}
    {group && <>
      {group.prices && hasPriceGuarantee && active && group.role !== "visitor" && !pending && <CartPrices prices={group.prices} expired={priceExpired}
        busy={busy || !contextReady}
        onRenew={() => void run(() => changePrices("renew"))}
        onReview={change => void run(() => changePrices("review", change.participantId, change.lineIndex))}
        canReview={change => change.lineIndex !== undefined && Boolean(host || change.participantId === group.participantId)}
        participantName={id => group.participants.find(person => person.id === id)?.name}
        reviewLink={view !== "cart" ? "/ordina/carrello" : undefined} />}
      {view === "share" && <>
        {invitation && <section className={styles.invitation} aria-label="Invita al gruppo">
          <div className={styles.qrFrame}><QRCodeSVG value={invitation} size={256} level="M" marginSize={4} fgColor="#0A384F" bgColor="#FFFFFF" role="img" aria-label="QR code per entrare nel gruppo" /></div>
          <div className={styles.inviteRow}><label className={styles.linkField}><span className={styles.srOnly}>Link invito</span><input readOnly value={invitation} onFocus={event => event.currentTarget.select()} /></label>
            <button type="button" className={styles.shareButton} aria-label="Condividi link" disabled={busy} onClick={() => void run(() => shareInvitation(invitation))}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 10.5 6.8-4m-6.8 7 6.8 4" /></svg>
            </button></div>
          {inviteCopied && <p role="status" className={styles.copyStatus}>Link copiato</p>}
        </section>}
        {group.participants.length > 0 && <section className={styles.people} aria-label="Partecipanti">{group.participants.map(person => <details className={styles.person} key={person.id}>
          <summary><span className={styles.avatar} aria-hidden="true">{person.name.slice(0, 1).toLocaleUpperCase("it")}</span><span className={styles.personName}>{person.name}<small>{person.payment ? paymentLabel(person.payment) : person.lines.length ? productCount(person.lines) : "Sta scegliendo"}</small></span><span className={styles.chevron} aria-hidden="true">⌄</span></summary>
          <ParticipantChoices person={person} store={store} editable={false} busy={busy} avoid={preferences.avoid} onReplace={() => {}} lineAmounts={amountsFor(person.id)} />
        </details>)}</section>}
      </>}
      {view === "menu" && <div className={styles.menuContext}>
        <section className={styles.groupCard} aria-label="Ordine di gruppo">
          <div className={styles.groupDescription}>
            <span className={styles.groupIcon} aria-hidden="true">
              <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="7" r="3" /><path d="M6 21v-2a6 6 0 0 1 12 0v2M5 5a3 3 0 0 0 0 6M19 5a3 3 0 0 1 0 6M2 19v-1a5 5 0 0 1 3-4.6M22 19v-1a5 5 0 0 0-3-4.6" />
              </svg>
            </span>
            <div><h2>Stai ordinando in gruppo</h2><div className={styles.groupIdentity}><span>Gruppo</span><strong>{group.name}</strong></div><p>Le tue scelte vanno nel carrello condiviso.</p></div>
          </div>
          <a className={styles.openGroup} href={`/ordina/gruppo/${encodeURIComponent(group.id)}`}>Apri il gruppo <span aria-hidden="true">→</span></a>
        </section>
      </div>}
      {(view === "cart" || view === "checkout") && <section className={styles.context} aria-label="Gruppo corrente">
        <div className={styles.groupIdentity}><span>Gruppo</span><strong>{group.name}</strong><a href={`/ordina/gruppo/${encodeURIComponent(group.id)}`}>Ordine di gruppo →</a></div>
      </section>}
      {group.exitStatus && <div role="status" className={styles.notice}><p>{group.exitStatus === "refund_pending" ? "Rimborso in corso. Al termine uscirai dal gruppo e il tuo carrello sarà vuoto." : "Il rimborso non è riuscito. Ritenta l’uscita: le tue scelte restano bloccate."}</p></div>}
      {view === "share" && active && <section className={styles.management} aria-label="Gestione gruppo">
        {host ? <>
          <p>Annullando il gruppo elimini le scelte di tutti e richiedi il rimborso degli anticipi.</p>
          <button type="button" className={styles.secondary} disabled={busy || pending} onClick={() => { if (window.confirm(`Annullare ${group.name} per tutti? Le scelte verranno eliminate e verrà richiesto il rimborso degli anticipi.`)) cancelGroup(); }}>Annulla il gruppo</button>
        </> : own && <>
          <p>{ownPayment?.status === "paid" || group.exitStatus ? "Per uscire richiedi il rimborso della tua quota. Il carrello tornerà individuale e vuoto solo al termine del rimborso." : "Lasciando il gruppo elimini le tue scelte e riparti con un carrello vuoto."}</p>
          <button type="button" className={styles.secondary} disabled={busy || pending || group.exitStatus === "refund_pending"} onClick={() => { if (window.confirm(`Lasciare ${group.name}? Le tue scelte verranno eliminate. Se hai già pagato, sarà prima richiesto il rimborso della tua quota.`)) leaveGroup(); }}>{group.exitStatus === "refund_failed" ? "Ritenta rimborso e uscita" : "Lascia il gruppo"}</button>
        </>}
      </section>}
      {view === "share" && group.status === "cancelled" && <div className={styles.notice}><p>Gruppo annullato. I rimborsi restano consultabili in questa pagina.</p>{host && group.payments?.some(payment => payment.status === "refund_failed") && <button type="button" disabled={busy} onClick={() => { transitionAttempt.current = null; cancelGroup(); }}>Ritenta i rimborsi</button>}<a href="/ordina">Sfoglia il menu</a></div>}
      {group.role === "visitor" && <p>Apri il link invito per entrare nel carrello condiviso.</p>}
      {group.payments?.some(payment => payment.own && payment.participantId !== own?.id) && <section className={styles.stack} aria-label="I tuoi pagamenti">
        {group.payments.filter(payment => payment.own && payment.participantId !== own?.id).map(payment => <article key={payment.id}><p>{money(payment.amountCents)} · <span role="status">{paymentLabel(payment)}</span></p>
          {payment.canRefund && <button type="button" className={styles.secondary} disabled={busy || !contextReady} aria-haspopup="dialog" onClick={event => { refundTrigger.current = event.currentTarget; setRefund({ groupId: group.id, revision: group.revision, paymentId: payment.id }); }}>Rimborsa la mia quota</button>}
        </article>)}
      </section>}
      {view === "menu" && <>
        {target && target.id !== own?.id && <p>Stai scegliendo per <strong>{target.name}</strong>.</p>}
        <section id="il-menu" tabIndex={-1}><h2>Il menu</h2>
        {store && !store.acceptingOrders && <p className={styles.error}>Gli ordini sono temporaneamente sospesi.</p>}
        {store && target && <OperationalMenu key={store.id} store={store} preferences={preferences} followCategoryLink={view === "menu"} disabled={busy || !contextReady || !editable(target)} onAdd={line => void run(() => replace(target.id, appendMenuLine(target.lines, line)))} />}
        </section>
        {ownLocked && <p className={styles.notice}>Le tue scelte sono bloccate dal pagamento.</p>}
        <MenuCartEntry count={ownCount} />
      </>}
      {view === "cart" && <>
        {own && <section className={styles.personal} aria-label="Le mie scelte"><div className={styles.sectionHeading}><h2>Le mie scelte</h2>{session && !session.actor && <button type="button" className={styles.textButton} disabled={busy} onClick={() => { setName(own.name); setEditingName(current => !current); }}>Modifica nome</button>}</div>
          <p className={styles.accountIdentity}>{session?.actor?.name ?? own.name}</p>
          {editingName && !session?.actor && <form className={styles.nameForm} onSubmit={event => { event.preventDefault(); void run(async () => { applyGroup(await api.rename(group.id, { name, revision: groupRef.current?.revision ?? group.revision })); setEditingName(false); }); }}><label>Nome<input maxLength={120} required value={name} onChange={event => setName(event.target.value)} /></label><button type="submit" disabled={busy || !name.trim()}>Salva nome</button></form>}
          <ParticipantChoices person={own} store={store} editable={editable(own)} busy={busy || !contextReady} avoid={preferences.avoid} storePromotionsApi={storePromotionsApi} issues={showCartIssues ? cartReadiness.issues.filter(issue => issue.participantId === own.id) : []} onReplace={lines => void run(() => replace(own.id, lines))} lineAmounts={amountsFor(own.id)} />
          {displayedShareAmount !== null && <p className={styles.total}>La tua quota <strong>{money(displayedShareAmount)}</strong></p>}
          {ownPayment && <p role="status">{paymentLabel(ownPayment)}</p>}
          {ownPayment?.canRefund && <button type="button" className={styles.secondary} disabled={busy || !contextReady} aria-haspopup="dialog" onClick={event => { refundTrigger.current = event.currentTarget; setRefund({ groupId: group.id, revision: group.revision, paymentId: ownPayment.id }); }}>Rimborsa la mia quota</button>}
          {open && own.lines.length > 0 && !ownLocked && <>
            {shareCardUnavailable ? <p className={styles.small}>La carta è temporaneamente indisponibile. La quota resta nel residuo dell’organizzatore.</p>
              : amount !== null && amount < 50 ? <p className={styles.small}>La quota resta nel residuo dell’organizzatore: il pagamento anticipato con carta richiede almeno 0,50 €.</p>
              : session?.actor ? <>{host && <button type="button" className={styles.secondary} disabled={busy || pricesBlocked} onClick={beginSharePayment}>Paga la mia quota</button>}</>
                : session && host ? <a href={signIn}>Accedi per pagare la tua quota</a> : null}
          </>}
          {showShareFields && sharePaymentAction === "pay" && shareDocuments}
          {showShareFields && <div ref={sharePaymentRef} tabIndex={-1} className={changedSharePayment ? styles.notice : styles.stripe}>
            {changedSharePayment && <p role="status">Il prezzo aggiornato della tua quota è <strong>{money(changedSharePayment.payment.amountCents)}</strong>. Conferma questo importo per pagare.</p>}
            {sharePaymentAction === "pay" && acceptsSatispay &&
              <select aria-label="Come paghi?" disabled={busy} value={shareWallet ?? "card"} onChange={event => {
                setShareWallet(event.target.value === "satispay" ? "satispay" : undefined);
              }}><option value="card">Carta</option><option value="satispay">Satispay</option></select>}
            {store?.simulatedCard && !shareNeedsRecovery && !changedSharePayment ? <>
              <p>Pagamento carta simulato: non inserire dati di carte. Non verrà effettuato alcun addebito.</p>
              <button type="button" disabled={!!shareDocuments || busy || pending || pricesBlocked} onClick={() => void runSharePayment("pay", () => payShare("declined"))}>Simula rifiuto</button>
              <button type="button" disabled={busy} onClick={() => setShowSharePayment(false)}>Annulla</button>
            </> : <IndividualStripeFields wallet={changedSharePayment ? changedSharePayment.payment.wallet : shareNeedsRecovery ? ownPayment?.wallet : shareWallet} onReady={onCardReady} stripeAccount={changedSharePayment?.stripeAccount ?? ownPayment?.stripeAccount ?? store?.checkoutCard ?? undefined} />}
            {host && (sharePaymentAction === "changed" && sharePriceChange ? <button type="button" disabled={busy || !cardReady} onClick={() => void runSharePayment("changed", confirmChangedShare)}>Conferma pagamento quota · {money(sharePriceChange.payment.amountCents)}</button>
              : sharePaymentAction === "recover" && ownPayment ? <button type="button" disabled={busy || ownPayment.status === "requires_action" && !cardReady} onClick={() => void runSharePayment("recover", () => reconcileShare(ownPayment))}>{ownPayment.wallet ? "Riprendi pagamento" : "Recupera pagamento quota"}</button>
                : sharePaymentAction === "pay" && <button type="button" disabled={!!shareDocuments || busy || pricesBlocked || !store?.simulatedCard && !cardReady} onClick={() => void runSharePayment("pay", () => payShare(store?.simulatedCard ? "paid" : undefined))}>{store?.simulatedCard ? "Simula pagamento" : "Conferma pagamento quota"}</button>)}
          </div>}
        </section>}
        <section className={styles.stack} aria-label="Le scelte del gruppo">{group.participants.filter(person => person.id !== own?.id).map(person => <details className={styles.person} key={person.id}>
          <summary><span className={styles.personName}>{person.name}<small>{person.payment ? paymentLabel(person.payment) : "Non pagato"}</small></span><span aria-hidden="true">⌄</span></summary>
          <ParticipantChoices person={person} store={store} editable={editable(person)} busy={busy || !contextReady} avoid={preferences.avoid} storePromotionsApi={storePromotionsApi} issues={showCartIssues ? cartReadiness.issues.filter(issue => issue.participantId === person.id) : []} onReplace={lines => void run(() => replace(person.id, lines))} lineAmounts={amountsFor(person.id)}
            onRemove={host && editable(person) ? () => void run(async () => applyGroup(await api.removeParticipant(group.id, { participantId: person.id, revision: groupRef.current?.revision ?? group.revision }))) : undefined} />
        </details>)}</section>
        {!host && <p className={styles.small}>L’organizzatore conferma un solo ordine e copre il residuo.</p>}
        {active && host && hasLines && <OrderActionDock label="Da pagare" amount={groupEstimate === null ? null : Math.max(0, groupEstimate - prepaidCents)}
          message={showCartIssues && cartReadiness.issues.length ? cartReadiness.issues.map(issue => `${issue.productName} · ${issue.participantName}`).join("; ")
            : cartReadiness.pending ? "" : "Consegna, disponibilità e totale saranno verificati al checkout."}
          breakdown={<><div><span>Totale stimato</span><strong>{groupEstimate === null ? "—" : money(groupEstimate)}</strong></div><div><span>Quote già pagate:</span><strong>{money(prepaidCents)}</strong></div></>}>
          {showCartIssues && cartReadiness.issues.length ? <button type="button" disabled={busy || pending} onClick={focusCartIssue}>Correggi il carrello</button>
            : <Link href="/ordina/checkout" aria-disabled={!contextReady || cartReadiness.pending || busy || pending || pricesBlocked || undefined} onClick={event => {
              if (!contextReady || cartReadiness.pending || busy || pending || pricesBlocked || cartReadiness.issues.length) {
                event.preventDefault();
                if (group && cartReadiness.issues.length) { setCartAttemptedFor(group.id); focusCartIssue(); }
              }
            }}>Vai al checkout →</Link>}
        </OrderActionDock>}
        {active && !host && own && ownCount > 0 && <OrderActionDock label="La tua quota" amount={displayedShareAmount}
          message={changedSharePayment ? <>Il prezzo aggiornato della tua quota è <strong>{money(changedSharePayment.payment.amountCents)}</strong>.</>
            : ownPayment && ownLocked ? paymentLabel(ownPayment)
              : amount !== null && amount < 50 ? "La quota resta nel residuo dell’organizzatore: il pagamento anticipato con carta richiede almeno 0,50 €."
                : "L’organizzatore conferma un solo ordine e copre il residuo."}>
          {sharePaymentAction === "changed" && sharePriceChange ? <button type="button" disabled={busy || !cardReady} onClick={() => void runSharePayment("changed", confirmChangedShare)}>Conferma pagamento quota · {money(sharePriceChange.payment.amountCents)}</button>
            : sharePaymentAction === "recover" && ownPayment ? session?.actor
              ? <button type="button" disabled={busy || ownPayment.status === "requires_action" && !cardReady} onClick={() => void runSharePayment("recover", () => reconcileShare(ownPayment))}>{ownPayment.wallet ? "Riprendi pagamento" : "Recupera pagamento quota"}</button>
              : session ? <a href={signIn}>Accedi per pagare la tua quota</a> : <button type="button" disabled>Paga la mia quota</button>
            : ownLocked && !sharePaymentInFlight ? <a href="/ordina#il-menu">Sfoglia il menu →</a>
              : shareCardUnavailable || !session || sessionLoading || sessionError ? <button type="button" disabled>Paga la mia quota</button>
                : !session.actor ? <a href={signIn}>Accedi per pagare la tua quota</a>
                  : showSharePayment ? <button type="button" disabled={!!shareDocuments || busy || pending || pricesBlocked || !store?.simulatedCard && !cardReady} onClick={() => void runSharePayment("pay", () => payShare(store?.simulatedCard ? "paid" : undefined))}>{store?.simulatedCard ? "Simula pagamento" : "Conferma pagamento quota"}</button>
                  : <button type="button" disabled={busy || pending || pricesBlocked || !open || amount === null || amount < 50} onClick={beginSharePayment}>Paga la mia quota</button>}
        </OrderActionDock>}
      </>}
      {view === "checkout" && host && cartReadiness.pending && checkoutAdmittedFor !== group.id && !pending && <PizzaLoading label="Caricamento del carrello…" />}
      {view === "checkout" && host && (!cartReadiness.pending || checkoutAdmittedFor === group.id || pending) && !["submitted", "cancelled"].includes(group.status) && <GroupCheckout preview={(!quote || previewOnly) && preview?.input===fulfillment && preview.key===previewKey ? preview.advice : undefined} contextReady={contextReady} pricesBlocked={pricesBlocked}
        group={group} store={store} session={session} sessionLoading={sessionLoading} sessionError={sessionError}
        fulfillment={fulfillment} quote={validQuote ? quote : null} estimate={groupEstimate} prepaidCents={prepaidCents}
        phone={phone} method={method} busy={busy} pending={pending} error={errorRecovery === "cart" && cartReadiness.issues.length ? cartReadiness.issues.map(issue => `${issue.productName} · ${issue.participantName}: ${issue.reasons.join(". ")}`).join("; ") : error || contact.error} errorRecovery={error ? errorRecovery : null} outsideDeliveryArea={outsideDeliveryArea} cardReady={cardReady} canConfirm={Boolean(canConfirm)}
        signIn={signIn} promotionsApi={promotionsApi} individualApi={individualApi} refreshVersion={refreshVersion}
        onFulfillment={changeFulfillment} onMethod={setMethod} onCardReady={onCardReady} onTermsChange={invalidateQuote}
        onVerify={() => setQuoteRetry(value => value + 1)} onSubmit={simulation => void run(() => submit(simulation))} onRecover={() => void run(recover)} />}
      {view === "checkout" && !host && <p>Solo l’organizzatore può confermare l’ordine e il residuo.</p>}
      {group.status === "submitted" && <section className={styles.notice}><p>{result?.order.payment === "requires_action" ? "Pagamento carta da completare nei tuoi ordini." : "Ordine di gruppo inviato."}</p>{host && <a href="/ordina/ordini">Apri i tuoi ordini</a>}</section>}
      {group.status === "cancelled" && <p role="status">Ordine di gruppo annullato. I rimborsi restano consultabili.</p>}
      {view === "share" && <a className={styles.backLink} href="/ordina#il-menu">Sfoglia il menu →</a>}
    </>}
    {group && refundPayment && <dialog ref={refundDialog} className={styles.refundDialog} aria-labelledby={refundTitleId} aria-describedby={`${refundTitleId}-description`}
      onCancel={event => { event.preventDefault(); setRefund(null); }}>
      <h2 id={refundTitleId}>Conferma rimborso</h2>
      <p id={`${refundTitleId}-description`}>Vuoi richiedere il rimborso della tua quota di {money(refundPayment.amountCents)}?{group.status !== "submitted" && (group.role === "host" ? " Le tue scelte verranno eliminate." : " Le tue scelte verranno eliminate e uscirai dal gruppo.")}</p>
      <div className={styles.refundActions}>
        <button type="button" className={styles.secondary} onClick={() => setRefund(null)}>Annulla</button>
        <button type="button" disabled={busy || !contextReady} onClick={() => {
          if (busy || !contextReadyRef.current) return;
          setRefund(null);
          void run(async () => applyGroup(await api.refundShare(group.id, { paymentId: refundPayment.id, idempotencyKey: crypto.randomUUID() })));
        }}>Conferma rimborso</button>
      </div>
    </dialog>}
  </main></>;
}

export { PersistentGroupScreen as SharedCartScreen };
