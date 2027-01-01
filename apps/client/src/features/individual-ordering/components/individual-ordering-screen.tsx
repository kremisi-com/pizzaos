"use client";

import { orderStorageKey } from "../draft";
import { PrivacyLinks, useOrderDocuments } from "@/features/privacy";
import { OrderNoteLabel, OrderNoteInput, OrderNoteTextarea } from "@pizzaos/ui";
import {planningFailure} from "@pizzaos/domain";
import { fulfillmentWindow } from "@pizzaos/domain";

import { PizzaLoading } from "@/features/loading";
import { useStoreClientTheme, useCustomerContact } from "../../identity";

import { formatOrderWindow, productType } from "@pizzaos/domain";
import type { CartPriceView, CustomerContactApi, FoodPreferencesApi, IndividualApi, IndividualAvailability, IndividualCart, IndividualCheckout, IndividualLine, IndividualOrder, IndividualQuote, IndividualSession, IndividualStore, PromotionsApi, OrderPushApi, MenuTelemetryApi } from "@pizzaos/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { acknowledgeIndividualDraft, CartContextChangedError, copyIndividualCart, copyIndividualDraftCart, readIndividualDraft, writeIndividualDraft } from "../draft";
import { createCheckoutAttempt, readCheckoutAttempt, removeCheckoutAttempt, withCheckoutLock, writeCheckoutAttempt, type IndividualCheckoutAttempt, type RetainCheckoutLock } from "../checkout-attempt";
import { orderingValueSnapshot } from "../ordering-value";
import { IndividualStripeFields, confirmScopedCardPayment, type ConfirmIndividualPayment } from "./individual-stripe-fields";
import { IndividualAdditions } from "./individual-additions";
import { IndividualCheckout as OperationalCheckout } from "./individual-checkout";
import { OrderSlotSelect } from "./order-slot-select";
import { DeliveryAddressField, hasDeliveryPoint } from "./delivery-address-field";
import { PromotionSelectionPanel, PromotionSummary } from "../../promotions";
import { appendMenuLine, lineIssue, MealCompositionDetails, MenuLineDetails, MenuLineEditor, OperationalMenu, useMenuPreferences, OrderingCover, OrderingMenuHeader, MenuCartEntry } from "../../menu";
import { OrderTimeline } from "../../orders/components/operational-order-timeline";
import { CartPrices, CartPriceTimer, cartLineUnitPrice, IndividualCartScreen, useCartPriceExpiry } from "../../cart";
import { OrderPushPrompt } from "../../order-push";
import { OrderConfirmation } from "../../order-confirmation";
import styles from "./individual-ordering.module.css";
import checkoutStyles from "./individual-checkout.module.css";
import type { StorePromotionsClientApi } from "@pizzaos/domain";
import { StorePromotionsCarousel, PromotionLineEditor } from "../../store-promotions";

const EMPTY_CART: IndividualCart = { storeId: "", lines: [], mode: "pickup", slotId: null, notes: "" };
const changedDraftMessage = "Il carrello è stato modificato in un'altra scheda. Riapri il carrello per continuare.";
const catalogTerms = (store: IndividualStore) => orderingValueSnapshot({ id: store.id, acceptingOrders: store.acceptingOrders, cashAllowed: store.cashAllowed,
  menu: store.menu, products: store.products, ingredients: store.ingredients, slots: store.slots, deliveryBands: store.deliveryBands });
const confirmedTerms = (quote: IndividualQuote) => orderingValueSnapshot([quote.subtotalCents, quote.deliveryCents, quote.totalCents,
  quote.flexibleDiscountCents, quote.promotions, quote.lines, quote.slotId, quote.slotStartsAt, quote.slotEndsAt, quote.cashAllowed]);
const confirmedOrderWindow = (order: IndividualOrder) => {
  const { slotStartsAt, slotEndsAt, slotTimeZone } = fulfillmentWindow(order);
  return formatOrderWindow(slotStartsAt, slotEndsAt, slotTimeZone);
};
const money = (cents: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(cents / 100);
const statusLabels: Record<IndividualOrder["status"], string> = {
  pending_payment: "Pagamento da completare", awaiting_acceptance: "In attesa del ristorante", awaiting_customer: "Il ristorante attende una tua risposta",
  accepted: "Accettato", preparing: "In preparazione", ready: "Pronto", out_for_delivery: "In consegna", completed: "Completato", cancelled: "Annullato"
};
const paymentLabels: Record<IndividualOrder["payment"], string> = {
  requires_action: "Completa il pagamento sicuro", processing: "Pagamento in verifica: non effettuare un altro pagamento", failed: "Pagamento non riuscito",
  paid: "Pagato con carta", cash_due: "Da pagare in contanti al ritiro o alla consegna", cash_paid: "Contanti ricevuti", refund_pending: "Rimborso avviato, accredito in attesa",
  refunded: "Rimborso completato", refund_failed: "Il rimborso richiede un intervento del ristorante"
};

function errorText(error: unknown): string {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  const messages: Record<string, string> = {
    price_changed: "Il totale è cambiato. Controlla il riepilogo e conferma di nuovo.",
    customization_changed: "Una personalizzazione è cambiata. Modifica il prodotto evidenziato.",
    product_unavailable: "Alcuni prodotti non sono disponibili. Correggi il carrello.",
    inventory_changed: "Alcuni prodotti superano la disponibilità. Correggi le quantità indicate.",
    slot_unavailable: "La fascia non è più disponibile. Scegline un'altra.",
    outside_delivery_area: "L'indirizzo è fuori dalla zona di consegna. Puoi scegliere il ritiro.",
    minimum_not_met: "Non hai raggiunto il minimo per questa zona di consegna.",
    payment_unresolved: "Un pagamento è ancora in verifica. Recupera il tentativo esistente senza pagare di nuovo.",
    online_payment_required: "Per questo ordine è richiesto il pagamento online.",
    unauthorized: "Accedi per continuare con l'ordine.", forbidden: "Non puoi accedere a questo ordine.",
    invalid_input: "Controlla i dati dell'ordine.",
    service_unavailable: "Il servizio non è disponibile. Mantieni il tentativo esistente e riprova il recupero.",
    idempotency_conflict: "Il tentativo è già associato a un altro riepilogo. Recupera prima lo stato dell'ordine.",
    coupon_unavailable: "Coupon non applicabile. Controlla codice, validità, prodotti e spesa minima.",
    coupon_limit_reached: "Gli utilizzi del coupon sono terminati o impegnati. Rimuovilo.",
    loyalty_insufficient: "I punti disponibili non bastano per il premio. Togli il riscatto.",
    loyalty_unavailable: "Il premio non è applicabile a questo carrello. Togli il riscatto."
  };
  return messages[code] ?? "Non è stato possibile completare l'operazione. Riprova senza inviare un nuovo ordine.";
}

function readGeneration(storeId: string): string | null {
  try { return localStorage.getItem(orderStorageKey(`pizzaos.cart-generation.${storeId}`)); } catch { return null; }
}

export type IndividualOrderingView = "all" | "menu" | "cart" | "checkout";
export interface IndividualOrderingBootstrap {
  session: IndividualSession;
  stores: IndividualStore[];
  store: IndividualStore;
  cart: IndividualCart;
}

type OrderingScreenProps = { readOrderSession?: IndividualApi["session"]; orderPoll?: number; view?: IndividualOrderingView; api: IndividualApi; contactApi?: CustomerContactApi; promotionsApi?: PromotionsApi; storePromotionsApi?: StorePromotionsClientApi; preferencesApi?: FoodPreferencesApi; pushApi?: OrderPushApi; menuTelemetryApi?: MenuTelemetryApi; refreshVersion?: number; connection?: string; storefront?: boolean; onStoreChanged?: (storeId: string) => void; contextReady?: boolean; initialData?: IndividualOrderingBootstrap; preferredStoreId?: string };

export function IndividualOrderingScreen(props: OrderingScreenProps) {
  const [binding, setBinding] = useState({ api: props.api, generation: 0 });
  const [expired, setExpired] = useState(false);
  const expire = useCallback(() => setExpired(true), []);
  if (props.api !== binding.api) {
    setBinding({ api: props.api, generation: binding.generation + 1 });
    setExpired(false);
    return null;
  }
  if (expired) return <a className={styles.linkButton} href="/accesso">Accedi</a>;
  return <OrderingSession key={binding.generation} {...props} expire={expire} />;
}

function OrderingSession({ expire, readOrderSession, orderPoll = 0, view = "all", api, contactApi, promotionsApi, storePromotionsApi, preferencesApi, pushApi, menuTelemetryApi, refreshVersion = 0, connection = "", storefront = false, onStoreChanged, contextReady = true, initialData, preferredStoreId }: OrderingScreenProps & { expire: () => void }) {
  const contextReadyRef = useRef(contextReady);
  contextReadyRef.current = contextReady;
  const [session, setSession] = useState<IndividualSession | null>(initialData?.session ?? null);
  const [stores, setStores] = useState<IndividualStore[]>(initialData?.stores ?? []);
  const [liveStore, setStore] = useState<IndividualStore | null>(initialData?.store ?? null);
  const [cart, setCart] = useState<IndividualCart>(initialData?.cart ?? EMPTY_CART);
  const [priceResult, setPriceResult] = useState<{ token: string; lines: IndividualLine[]; value: CartPriceView; requestedAt: number } | null>(null);
  const priceView = priceResult?.token === cart.priceToken && priceResult?.lines === cart.lines ? priceResult.value : null;
  const store = priceView?.catalog ?? (cart.priceToken && priceResult?.token === cart.priceToken ? priceResult.value.catalog : undefined) ?? liveStore;
  useStoreClientTheme(store);
  const [priceBusy, setPriceBusy] = useState(false);
  const [priceReadFailed, setPriceReadFailed] = useState(false);
  const [priceActionFailure, setPriceActionFailure] = useState<{ token: string; revision: string; message: string; reconciling: boolean } | null>(null);
  const actionFailure = priceActionFailure?.token === cart.priceToken ? priceActionFailure : null;
  const [priceVersion, setPriceVersion] = useState(0);
  const requestPricingRefresh = useCallback(() => setPriceVersion(version => version + 1), []);
  const priceExpired = useCartPriceExpiry(priceView?.expiresAt, requestPricingRefresh);
  const expiryReviewReady = Boolean(priceView?.expiresAt && priceResult && priceResult.requestedAt >= Date.parse(priceView.expiresAt));
  const pricesBlocked = Boolean(api.cartPrices && cart.lines.length && (!priceView || priceBusy || priceReadFailed || priceExpired || priceView.reviewRequired || actionFailure?.reconciling));
  useEffect(() => { if (cart.storeId) onStoreChanged?.(cart.storeId); }, [cart.storeId, onStoreChanged]);
  const preferences = useMenuPreferences(preferencesApi, session?.actor?.id);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [confirmationOrder, setConfirmationOrder] = useState<IndividualOrder | null>(null);
  const [confirmationStoreId, setConfirmationStoreId] = useState("");
  const [orders, setOrders] = useState<IndividualOrder[]>([]);
  const ordersRef = useRef<IndividualOrder[]>([]);
  const [ordersReady, setOrdersReady] = useState(false);
  const ordersReadyRef = useRef(false);
  const [preview, setPreview] = useState<{ input: typeof cart; advice: import("@pizzaos/domain").IndividualQuote["planningAdvice"]; key: string }>();
  const [quote, setQuote] = useState<IndividualQuote | null>(null);
  const inlineDocuments = useOrderDocuments(session, api);
  const contact = useCustomerContact(contactApi, session?.actor?.id);
  const { phone } = contact;
  const [preferredMethod, setMethod] = useState<"card" | "cash" | "satispay">("cash");
  const cashAllowed = quote?.cashAllowed !== false && store?.cashAllowed !== false;
  const method = preferredMethod === "satispay" ? "card" : cashAllowed ? preferredMethod : "card";
  const acceptsSatispay = liveStore?.acceptsSatispay && liveStore.checkoutCard === store?.checkoutCard && liveStore.id === store?.id;
  const wallet = preferredMethod === "satispay" && acceptsSatispay && quote && quote.totalCents >= 50 && quote.totalCents <= 99_999_999 ? "satispay" : undefined;
  const [error, setError] = useState("");
  const [availabilityFailure, setAvailabilityFailure] = useState(false);
  const [availabilityResult, setAvailabilityResult] = useState<{ value: IndividualAvailability; request: number; refresh: number } | null>(null);
  const [couponError, setCouponError] = useState("");
  const [outsideDeliveryArea, setOutsideDeliveryArea] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [cardReady, setCardReady] = useState(false);
  const [loaded, setLoaded] = useState(Boolean(initialData && (view === "menu" || view === "cart")));
  const [checkoutOpen, setCheckoutOpen] = useState(view === "checkout");
  const [ordersOpen, setOrdersOpen] = useState(false);
  useEffect(() => {
    const syncOrders = () => setOrdersOpen(window.location.hash === "#i-tuoi-ordini" || window.location.hash.startsWith("#ordine-"));
    syncOrders();
    window.addEventListener("hashchange", syncOrders);
    window.addEventListener("popstate", syncOrders);
    return () => {
      window.removeEventListener("hashchange", syncOrders);
      window.removeEventListener("popstate", syncOrders);
    };
  }, []);
  const checkoutRef = useRef<HTMLElement>(null);
  const [editedNotes, setEditedNotes] = useState<Record<string, string>>({});
  const [resumeOrderId, setResumeOrderId] = useState<string | null>(null);
  const [paymentTarget, setPaymentTarget] = useState("");
  const orderAnchor = paymentTarget.replace(/^#ritorno-ordine=/, "#ordine-");
  const checkedReturn = useRef("");
  useEffect(() => {
    const sync = () => setPaymentTarget(view === "checkout" && /^#(?:ordine-|ritorno-ordine=)/.test(window.location.hash) ? window.location.hash : "");
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [view]);
  const [attempt, setAttempt] = useState<IndividualCheckoutAttempt | null>(() => {
    if (!initialData) return null;
    try { return readCheckoutAttempt(localStorage); } catch { return null; }
  });
  const [catalogReload, setCatalogReload] = useState(0);
  const [benefitsRefresh, setBenefitsRefresh] = useState(0);
  const confirmationRef = useRef<HTMLElement>(null);
  const attemptRef = useRef<IndividualCheckoutAttempt | null>(attempt);
  const unsavedAttempt = useRef(false);
  const checkoutLock = useRef<{ key: string; release: () => void } | null>(null);
  const unsavedCart = useRef(false);
  const cartRef = useRef<IndividualCart>(initialData?.cart ?? EMPTY_CART);
  const priceCommand = useRef(false);
  const priceRequest = useRef(0);
  const draftLoaded = useRef(false);
  const storeRef = useRef<IndividualStore | null>(initialData?.store ?? null);
  const cartGeneration = useRef<string | null>(initialData ? readGeneration(initialData.cart.storeId) : null);
  const quoteRequest = useRef(0);
  const quoteQueued = useRef(false);
  const latestRefreshVersion = useRef(refreshVersion);
  latestRefreshVersion.current = refreshVersion;
  const sending = useRef(false);
  const loadRequest = useRef(0);
  const ordersRequest = useRef(0);
  const orderActor = useRef(initialData?.session.actor?.id);
  const [pollError, setPollError] = useState("");
  const pendingOrderRead = useRef<number | null>(null);
  const screenMounted = useRef(true);
  const releaseCheckoutLock = useCallback(() => {
    unsavedAttempt.current = false;
    checkoutLock.current?.release(); checkoutLock.current = null;
  }, []);
  const retireScreen = useCallback(() => {
    releaseCheckoutLock();
    screenMounted.current = false; quoteRequest.current++; loadRequest.current++; ordersRequest.current++; priceRequest.current++;
  }, [releaseCheckoutLock]);
  useEffect(() => {
    screenMounted.current = true;
    return retireScreen;
  }, [retireScreen]);
  const [quoteRetry, setQuoteRetry] = useState(0);
  const clearAvailability = useCallback(() => { setAvailabilityResult(null); setAvailabilityFailure(false); }, []);
  const reportAvailability = useCallback((failure: unknown) => {
    const commercial = Boolean(failure && typeof failure === "object" && "code" in failure
      && ["inventory_changed", "product_unavailable"].includes(String(failure.code)));
    setAvailabilityFailure(commercial);
    const value = commercial && failure && typeof failure === "object" && "availability" in failure
      ? failure.availability as IndividualAvailability | undefined : undefined;
    setAvailabilityResult(value && value.storeId === cartRef.current.storeId
      && orderingValueSnapshot(value.lines) === orderingValueSnapshot(cartRef.current.lines)
      ? { value, request: quoteRequest.current, refresh: refreshVersion } : null);
  }, [refreshVersion]);
  const availability = availabilityResult?.request === quoteRequest.current && availabilityResult.refresh === refreshVersion
    && availabilityResult.value.storeId === cart.storeId && orderingValueSnapshot(availabilityResult.value.lines) === orderingValueSnapshot(cart.lines)
    ? availabilityResult.value : undefined;
  function correctAvailability(lineIndex: number) {
    if (!availability || busy || verifying || attemptRef.current || unresolved || !currentCart()) return;
    const issue = availability.issues.find(item => item.lineIndex === lineIndex);
    let current = cartRef.current;
    if (!issue || orderingValueSnapshot(current.lines) !== orderingValueSnapshot(availability.lines)) return;
    try {
      const saved = readIndividualDraft(localStorage);
      if (saved && (saved.storeId !== current.storeId || orderingValueSnapshot(saved.lines) !== orderingValueSnapshot(availability.lines))) {
        quoteRequest.current++; clearAvailability(); setQuote(null); setAvailabilityFailure(true);
        setError(changedDraftMessage); return;
      }
      if (saved) current = saved;
    } catch { /* The in-memory draft remains usable when browser storage is denied. */ }
    changeCart({ ...current, lines: current.lines.flatMap((line, index) => index !== lineIndex ? [line]
      : issue.availableQuantity > 0 ? [{ ...line, quantity: issue.availableQuantity }] : []) });
  }
  const confirmPayment = useRef<ConfirmIndividualPayment | null>(null);
  const [confirmingPayment, setConfirmingPayment] = useState(false);
  const onCardReady = useCallback((confirm: ConfirmIndividualPayment | null) => { confirmPayment.current = confirm; setCardReady(Boolean(confirm)); }, []);
  const invalidatePromotionQuote = useCallback(() => {
    quoteRequest.current++; setQuote(null); setQuoteRetry(value => value + 1);
    if (sending.current) quoteQueued.current = true;
  }, []);

  const reloadOrders = useCallback(async (poll = false) => {
    const actor = orderActor.current;
    if (!actor || !screenMounted.current) return [];
    const request = ++ordersRequest.current;
    pendingOrderRead.current = request;
    try {
      const next = await api.orders();
      const foreign = next.some(order => order.customerId !== actor);
      const changed = foreign || (poll && (await (readOrderSession ?? api.session)()).actor?.id !== actor);
      if (request !== ordersRequest.current || actor !== orderActor.current) return [];
      if (changed) {
        retireScreen(); expire();
        return [];
      }
      setPollError("");
      if (poll && orderingValueSnapshot(ordersRef.current) === orderingValueSnapshot(next)) return next;
      if (request === ordersRequest.current) {
        ordersRef.current = next; setOrders(next); ordersReadyRef.current = true; setOrdersReady(true); setBenefitsRefresh(value => value + 1);
      }
      return next;
    } catch (failure) {
      if (request === ordersRequest.current && failure && typeof failure === "object" && "code" in failure &&
          (failure.code === "unauthorized" || failure.code === "forbidden")) {
        retireScreen(); expire();
      }
      throw failure;
    } finally {
      if (pendingOrderRead.current === request) pendingOrderRead.current = null;
    }
  }, [api, expire, readOrderSession, retireScreen]);
  const load = useCallback(async () => {
    const request = ++loadRequest.current;
    setError(""); setOutsideDeliveryArea(false);
    try {
      const [nextSession, nextStores] = await Promise.all([api.session(), api.stores()]);
      if (request !== loadRequest.current) return;
      if (orderActor.current && orderActor.current !== nextSession.actor?.id) {
        retireScreen(); expire(); return;
      }
      orderActor.current = nextSession.actor?.id;
      setSession(nextSession); setStores(nextStores);
      let draft: IndividualCart | null = null;
      try {
        draft = readIndividualDraft(localStorage);
        const pending = attemptRef.current ?? readCheckoutAttempt(localStorage);
        attemptRef.current = pending; setAttempt(pending);
      } catch { /* Ordering remains usable when browser storage is unavailable. */ }
      const chosen = draftLoaded.current ? cartRef.current
        : draft && nextStores.some(item => item.id === draft.storeId) ? draft : { ...EMPTY_CART, storeId: nextStores.find(item => item.id === preferredStoreId)?.id ?? nextStores[0]?.id ?? "" };
      if (!draftLoaded.current || cartRef.current.storeId !== chosen.storeId) cartGeneration.current = readGeneration(chosen.storeId);
      draftLoaded.current = true;
      cartRef.current = chosen; setCart(chosen); setQuote(null); quoteRequest.current++;
      // Browsing the menu/cart does not depend on the account's order history.
      // Checkout still waits for history before allowing a new economic attempt.
      if (view === "menu" || view === "cart") setLoaded(true);
      if (nextSession.actor) await reloadOrders();
      else { ordersRef.current = []; setOrders([]); ordersReadyRef.current = true; setOrdersReady(true); }
      if (request !== loadRequest.current) return;
      setLoaded(true);
    } catch (failure) { if (request === loadRequest.current) { setError(errorText(failure)); setLoaded(true); } }
  }, [api, preferredStoreId, reloadOrders, view, retireScreen, expire]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (checkoutOpen) checkoutRef.current?.focus(); }, [checkoutOpen, loaded, stores.length]);
  useEffect(() => { if (confirmation) confirmationRef.current?.focus(); }, [confirmation]);
  useEffect(() => {
    if (!cart.storeId) { storeRef.current = null; setStore(null); return; }
    let current = true;
    if (storeRef.current?.id !== cart.storeId) { storeRef.current = null; setStore(null); }
    void api.catalog(cart.storeId).then(value => {
      if (!current) return;
      if (storeRef.current && catalogTerms(storeRef.current) !== catalogTerms(value)) {
        quoteRequest.current++; setQuote(null);
        if (sending.current) quoteQueued.current = true;
      }
      storeRef.current = value; setStore(value);
    }).catch(failure => { if (current) setError(errorText(failure)); });
    return () => { current = false; };
  }, [api, cart.storeId, refreshVersion, catalogReload]);
  useEffect(() => {
    if (!session?.actor || refreshVersion === 0) return;
    let active = true;
    void reloadOrders().catch(failure => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [reloadOrders, refreshVersion, session?.actor]);
  useEffect(() => {
    if (!session?.actor || !orderPoll || !ordersReadyRef.current || sending.current || pendingOrderRead.current !== null) return;
    const read = reloadOrders(true);
    const version = ordersRequest.current;
    void read.catch(failure => {
      if (screenMounted.current && ordersRequest.current === version) setPollError(errorText(failure));
    });
  }, [reloadOrders, orderPoll, session?.actor]);

  useEffect(() => {
    if (!api.cartPrices || !loaded || !cart.lines.length) return;
    const refresh = () => { if (!document.hidden) requestPricingRefresh(); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [api.cartPrices, cart.lines.length, loaded, requestPricingRefresh]);

  useEffect(() => {
    if (!api.cartPrices || !loaded || !contextReady || !cart.storeId || !cart.lines.length || priceCommand.current) return;
    if (!cart.priceToken) {
      const current = cartRef.current;
      if (cart.storeId !== current.storeId || cart.lines !== current.lines || current.priceToken) return;
      const restored = { ...current, priceToken: crypto.randomUUID() };
      try { writeIndividualDraft(localStorage, restored); unsavedCart.current = false; }
      catch (failure) { if (failure instanceof CartContextChangedError) return; unsavedCart.current = true; }
      cartRef.current = restored;
      setCart(restored);
      return;
    }
    const readPrices = api.cartPrices;
    const token = cart.priceToken;
    const request = ++priceRequest.current;
    let active = true;
    const timer = setTimeout(() => {
      const requestedAt = Date.now();
      void readPrices(cart.storeId, { token, action: "read", lines: cart.lines }).then(value => {
        if (!active || request !== priceRequest.current) return;
        setPriceReadFailed(false);
        setPriceResult({ token, lines: cart.lines, value, requestedAt });
        setPriceActionFailure(failure => failure?.token === token && failure.revision === value.revision
          ? { ...failure, reconciling: false } : null);
      }).catch(() => { if (active && request === priceRequest.current) setPriceReadFailed(true); });
    }, 140);
    return () => { active = false; clearTimeout(timer); };
  }, [api.cartPrices, cart.storeId, cart.priceToken, cart.lines, contextReady, loaded, priceBusy, priceVersion, refreshVersion, catalogReload]);

  useEffect(() => {
    if (view !== "checkout") return;
    const order = orders.find(item => `#ordine-${encodeURIComponent(item.id)}` === orderAnchor);
    if (order?.status === "pending_payment" && order.payment === "requires_action") {
      setResumeOrderId(order.id); setMethod("card"); setCheckoutOpen(true);
    }
  }, [view, orders, orderAnchor]);

  function currentCart(allowPendingContext = false): boolean {
    if (!screenMounted.current) return false;
    if (!contextReadyRef.current && !allowPendingContext) return false;
    try {
      if (localStorage.getItem(orderStorageKey("pizzaos.order-modification.v1"))) {
        setError("È in corso una modifica ordine. Riapri il carrello prima di continuare."); return false;
      }
      if (cartGeneration.current !== readGeneration(cartRef.current.storeId) || localStorage.getItem(orderStorageKey(`pizzaos.group-active.${cartRef.current.storeId}`)) || localStorage.getItem(orderStorageKey(`pizzaos.cart-transition.${cartRef.current.storeId}`))) {
        setError(new CartContextChangedError().message); return false;
      }
    } catch { /* In-memory ordering remains available when storage is denied. */ }
    return true;
  }
  function changeCart(next: IndividualCart, persist = true) {
    // A local input already delivered before the context became pending must not be lost.
    // Generation/group/transition checks still apply; economic actions require a ready context.
    if (next.storeId === cartRef.current.storeId && !currentCart(true)) return;
    if (!next.lines.length && next.priceToken) next = { ...next, priceToken: undefined };
    try { if (persist) writeIndividualDraft(localStorage, next); unsavedCart.current = false; }
    catch (failure) {
      if (failure instanceof CartContextChangedError) { setError(failure.message); return; }
      unsavedCart.current = true;
    }
    if (outsideDeliveryArea) { setError(""); setOutsideDeliveryArea(false); }
    cartGeneration.current = readGeneration(next.storeId);
    draftLoaded.current = true;
    clearAvailability(); setError("");
    setCouponError("");
    cartRef.current = next; quoteRequest.current++; setCart(next); setQuote(null);
    if (sending.current) quoteQueued.current = true;
    setNotice(unsavedCart.current ? "Il browser non consente il salvataggio locale: mantieni aperta questa pagina fino all'invio." : "");
    return !unsavedCart.current;
  }
  function add(line: IndividualLine) {
    const current = cartRef.current;
    const next = { ...current, lines: appendMenuLine(current.lines, line) };
    if (!api.cartPrices || current.lines.length) { changeCart(next); return; }
    if (priceCommand.current || !currentCart()) return;
    const expectedUnitCents = cartLineUnitPrice(line, store);
    const initial = { ...next, priceToken: crypto.randomUUID() };
    changeCart(initial);
    if (cartRef.current === initial) void changePrices("start", undefined, expectedUnitCents ?? undefined);
  }

  async function changePrices(action: "start" | "extend" | "renew" | "review", lineIndex?: number, expectedUnitCents?: number) {
    const current = cartRef.current;
    const token = current.priceToken;
    if (!api.cartPrices || !token || !currentCart() || priceCommand.current) return;
    if (action !== "start" && (!priceView || priceReadFailed || (priceActionFailure?.token === token && priceActionFailure.reconciling))) return;
    if (action === "extend" && (!priceView?.canExtend || !priceView.expiresAt || Date.parse(priceView.expiresAt) <= Date.now())) return;
    priceCommand.current = true;
    const request = ++priceRequest.current;
    const requestedAt = Date.now();
    setPriceBusy(true);
    setPriceReadFailed(false);
    setPriceActionFailure(null);
    try {
      const value = await api.cartPrices(current.storeId, { action, token, lines: current.lines,
        ...(action !== "start" && priceView ? { revision: priceView.revision } : {}),
        ...(lineIndex !== undefined ? { lineIndex } : {}),
        ...(expectedUnitCents !== undefined ? { expectedUnitCents } : {}) });
      if (request !== priceRequest.current || cartRef.current.priceToken !== token || cartRef.current.lines !== current.lines) return;
      setPriceResult({ token, lines: current.lines, value, requestedAt });
      quoteRequest.current++;
      setQuote(null);
    } catch (failure) {
      if (request === priceRequest.current && cartRef.current.priceToken === token && cartRef.current.lines === current.lines) {
        if (view === "cart" && action !== "start" && priceView) {
          setPriceActionFailure({ token, revision: priceView.revision, message: errorText(failure), reconciling: true });
        } else {
          setError(errorText(failure));
        }
        requestPricingRefresh();
      }
    } finally {
      priceCommand.current = false;
      if (screenMounted.current) {
        setPriceBusy(false);
        if (cartRef.current.lines !== current.lines) requestPricingRefresh();
      }
    }
  }

  function replaceLine(index: number, line: IndividualLine) {
    const current = cartRef.current;
    changeCart({ ...current, lines: current.lines.map((item, i) => i === index ? line : item) });
  }

  async function verifyQuote(candidate = cartRef.current) {
    if (!currentCart() || candidate !== cartRef.current || pricesBlocked) return;
    setCouponError(""); clearAvailability();
    setBusy(true); setVerifying(true); setError(""); setOutsideDeliveryArea(false); setQuote(null);
    const request = ++quoteRequest.current;
    try { const next = await api.quote(candidate); if (request === quoteRequest.current) setQuote(next); }
    catch (failure) {
      if (request !== quoteRequest.current) return;
      reportAvailability(failure);
      const code = failure && typeof failure === "object" && "code" in failure ? String(failure.code) : "";
      setCouponError(["coupon_unavailable", "coupon_limit_reached"].includes(code) ? errorText(failure) : "");
      setOutsideDeliveryArea(code === "outside_delivery_area");
      setError(view === "checkout" && ["service_unavailable", "internal_error", ""].includes(code)
        ? "Non è stato possibile verificare il totale. Riprova tra poco." : errorText(failure));
      setCatalogReload(current => current + 1);
    }
    finally { setBusy(false); setVerifying(false); }
  }
  const previewKey = JSON.stringify([store?.id,store?.plannedWindows?.discount]);
  const previewOnly = Boolean(store?.plannedWindows && (cart.slotId === "" || cart.flexibleSlotId === ""));
  useEffect(() => {
    if (sending.current || !contextReady || pricesBlocked || !ordersReady || view !== "checkout" || !session?.actor || !loaded || !store?.acceptingOrders || !cart.lines.length || attemptRef.current ||
      orders.some(order => order.status === "pending_payment" && ["requires_action", "processing"].includes(order.payment)) ||
      (!previewOnly && (cart.slotId === "" || cart.flexibleSlotId === "")) || (cart.mode === "delivery" && !hasDeliveryPoint(cart.address))) return;
    const request = ++quoteRequest.current;
    let active = true;
    clearAvailability();
    setVerifying(true); setError(""); setCouponError(""); setOutsideDeliveryArea(false);
    const timer = setTimeout(() => {
      if (!currentCart()) { setVerifying(false); return; }
      void api.quote(previewOnly ? {...cart,slotId:null,flexibleSlotId:undefined} : cart).then(next => {
        if (active && request === quoteRequest.current) {
          if(previewOnly) setPreview({key:previewKey,input:cart,advice:next.planningAdvice});
          else setQuote(next);
        }
      }).catch(failure => {
        if (!active || request !== quoteRequest.current) return;
        setQuote(null);
        const alternatives=planningFailure(failure);
        if(alternatives)setPreview({key:previewKey,input:cart,advice:alternatives});
        reportAvailability(failure);
        const code = failure && typeof failure === "object" && "code" in failure ? String(failure.code) : "";
        setError(["service_unavailable", "internal_error", ""].includes(code) ? "Non è stato possibile verificare il totale. Riprova tra poco." : errorText(failure)); setOutsideDeliveryArea(code === "outside_delivery_area");
        setCouponError(["coupon_unavailable", "coupon_limit_reached"].includes(code) ? errorText(failure) : "");
      }).finally(() => { if (active) setVerifying(false); });
    }, 250);
    return () => { active = false; clearTimeout(timer); setVerifying(false); };
  }, [api, view, contextReady, pricesBlocked, priceView?.revision, ordersReady, session?.actor, loaded, store, cart, orders, quoteRetry, refreshVersion, clearAvailability, reportAvailability, previewOnly, previewKey]);

  function draftMatches(candidate: IndividualCart) {
    try {
      const stored = readIndividualDraft(localStorage);
      return !!stored && orderingValueSnapshot(copyIndividualCart(stored)) === orderingValueSnapshot(copyIndividualDraftCart(candidate));
    } catch { return null; } // Browser storage can be denied.
  }
  function updateMarker<T>(submitted: IndividualCheckoutAttempt, change: (retain?: RetainCheckoutLock) => T, ifBusy?: () => void) {
    return checkoutLock.current?.key === submitted.key ? change() : withCheckoutLock(change, ifBusy);
  }
  function keepForPost(key: string, retain?: RetainCheckoutLock) {
    retain?.(new Promise<void>(release => { checkoutLock.current = { key, release }; }));
  }
  function showPendingAttempt() {
    let pending: IndividualCheckoutAttempt | null = null;
    try { pending = readCheckoutAttempt(localStorage); } catch { /* In-memory checkout. */ }
    if (pending) { attemptRef.current = pending; setAttempt(pending); }
    return pending;
  }
  function ownsAttempt(submitted: IndividualCheckoutAttempt) {
    if (!screenMounted.current || attemptRef.current?.key !== submitted.key) return false;
    try {
      const stored = readCheckoutAttempt(localStorage);
      if (stored ? stored.key === submitted.key && stored.actorId === submitted.actorId : unsavedAttempt.current) return true;
      releaseCheckoutLock();
      attemptRef.current = stored; setAttempt(stored);
      return false;
    } catch { return unsavedAttempt.current; }
  }
  function rememberAttempt(next: IndividualCheckoutAttempt) {
    if (!screenMounted.current) return;
    attemptRef.current = next; setAttempt(next);
    try { writeCheckoutAttempt(localStorage, next); releaseCheckoutLock(); }
    catch {
      // Failing to append an order ID does not erase the previously persisted key.
      if (!next.orderId) unsavedAttempt.current = true;
      setNotice("Il browser non consente il salvataggio del tentativo: mantieni aperta questa pagina e recuperalo qui.");
    }
  }
  function forgetAttempt(submitted: IndividualCheckoutAttempt) {
    if (!ownsAttempt(submitted)) return;
    attemptRef.current = null; setAttempt(null);
    try { removeCheckoutAttempt(localStorage); } catch { /* The completed attempt is also cleared in memory. */ }
    releaseCheckoutLock();
  }
  function clearSubmittedCart(order: IndividualOrder, submitted: IndividualCheckoutAttempt | null) {
    if (!submitted || !ownsAttempt(submitted) || submitted.actorId !== orderActor.current ||
      order.customerId !== submitted.actorId || order.storeId !== submitted.input?.cart.storeId || order.id !== submitted.orderId) return false;
    if (order.status !== "pending_payment" && order.payment !== "failed") {
      if (order.submittedAt && order.status !== "cancelled") { setConfirmationOrder(order); setConfirmationStoreId(order.storeId); setConfirmation(order.id); }
      setResumeOrderId(null);
      const current = copyIndividualCart(cartRef.current);
      // Reload may have removed non-persistable coordinates. Never discard a different address in memory.
      const expected = current.address ? submitted.input.cart : copyIndividualDraftCart(submitted.input.cart);
      if (orderingValueSnapshot(current) === orderingValueSnapshot(expected)) {
        const persist = draftMatches(submitted.input.cart) === true;
        const saved = changeCart({ ...cartRef.current, lines: [], notes: "", deliveryInstructions: undefined, benefits: undefined }, persist);
        if (persist && saved === false && currentCart()) {
          try { acknowledgeIndividualDraft(localStorage, copyIndividualDraftCart(submitted.input.cart)); } catch { /* Storage may also deny removal. */ }
        }
      }
      forgetAttempt(submitted);
    } else if (order.payment === "failed") forgetAttempt(submitted);
    return true;
  }
  async function sendOrder(simulation?: IndividualCheckout["simulation"]) {
    if (!currentCart() || !ordersReadyRef.current || sending.current || pricesBlocked
      || (priceView?.expiresAt && Date.parse(priceView.expiresAt) <= Date.now())) return;
    if (!quote || !session?.actor || !phone.trim() || contact.loading || busy || attemptRef.current) return;
    if (!cashAllowed && quote.totalCents > 0 && quote.totalCents < 50) { setError("Il pagamento online richiede almeno 0,50 €."); return; }
    if (method === "card" && quote.totalCents > 0 && !simulation && !confirmPayment.current) {
      setError(cashAllowed ? "Attendi il caricamento del pagamento sicuro o scegli i contanti." : "Attendi il caricamento del pagamento sicuro.");
      return;
    }
    const actorId = session.actor.id;
    sending.current = true; setBusy(true); setError(""); clearAvailability();
    const candidate = cartRef.current;
    const refresh = latestRefreshVersion.current;
    const request = ++quoteRequest.current;
    try {
      const next = view === "checkout" ? await api.quote(candidate) : quote;
      const current = () => ordersReadyRef.current && !ordersRef.current.some(order => order.status === "pending_payment" && ["requires_action", "processing"].includes(order.payment))
        && actorId === orderActor.current && refresh === latestRefreshVersion.current && request === quoteRequest.current && candidate === cartRef.current && currentCart();
      if (!current()) return;
      setQuote(next);
      if (confirmedTerms(next) !== confirmedTerms(quote)) {
        setError(next.totalCents !== quote.totalCents ? "Il totale è cambiato. Controlla il riepilogo e conferma di nuovo."
          : "Il riepilogo è cambiato. Controlla le scelte e conferma di nuovo."); return;
      }
      let submission: Promise<void> | undefined;
      await withCheckoutLock(retain => {
        if (!current() || attemptRef.current) return;
        if (showPendingAttempt()) return;
        if (!unsavedCart.current && draftMatches(candidate) === false) { setError(changedDraftMessage); return; }
        const input: IndividualCheckout = { cart: candidate, fingerprint: next.fingerprint, phone, method, ...(wallet ? { wallet } : {}), ...(simulation ? { simulation } : {}), idempotencyKey: crypto.randomUUID() };
        const submitted = createCheckoutAttempt(actorId, input);
        rememberAttempt(submitted);
        keepForPost(submitted.key, retain);
        submission = submitAttempt(submitted, true);
      }, () => { if (current() && !showPendingAttempt()) setError(errorText({ code: "payment_unresolved" })); });
      await submission;
    } catch (failure) {
      if (request === quoteRequest.current) {
        reportAvailability(failure);
        setQuote(null);
        const code = failure && typeof failure === "object" && "code" in failure ? String(failure.code) : "";
        setError(["service_unavailable", "internal_error", ""].includes(code) ? "Non è stato possibile verificare il totale. Riprova tra poco." : errorText(failure));
        setOutsideDeliveryArea(Boolean(failure && typeof failure === "object" && "code" in failure && failure.code === "outside_delivery_area"));
        setCatalogReload(value => value + 1);
      }
    } finally {
      sending.current = false; setBusy(false);
      if (refresh !== latestRefreshVersion.current) quoteQueued.current = true;
      if (quoteQueued.current && screenMounted.current) {
        quoteQueued.current = false; setQuoteRetry(value => value + 1);
      }
    }
  }
  async function submitAttempt(submitted: IndividualCheckoutAttempt, completePayment: boolean) {
    if (!submitted.input || submitted.actorId !== session?.actor?.id || busy) return;
    const input = submitted.input;
    const submittedStore = input.cart.storeId;
    setBusy(true); setError(""); setOutsideDeliveryArea(false);
    if (!unsavedAttempt.current) setNotice("");
    setConfirmingPayment(completePayment && submitted.input.method === "card" && quote?.totalCents !== 0);
    let receivedOrder = false;
    try {
      // Initial submission already runs inside the reservation. A visible retry may be stale.
      const request = completePayment ? { response: api.checkout(input) } : await updateMarker(submitted, retain => {
        if (orderActor.current !== submitted.actorId || !ownsAttempt(submitted)) return;
        keepForPost(submitted.key, retain);
        return { response: api.checkout(input) };
      }, () => { if (screenMounted.current) setError(errorText({ code: "payment_unresolved" })); });
      if (!request) { await reloadOrders(); return; }
      const result = await request.response;
      receivedOrder = true;
      if (!unsavedAttempt.current) releaseCheckoutLock();
      const known = { ...submitted, orderId: result.order.id };
      const active = await updateMarker(submitted, () => {
        const order = result.order;
        if (!screenMounted.current || orderActor.current !== submitted.actorId || order.customerId !== submitted.actorId
          || order.storeId !== submittedStore || (submitted.orderId && order.id !== submitted.orderId)) return false;
        if (ownsAttempt(submitted)) { rememberAttempt(known); return true; }
        // Another tab may already have cleared the marker after resolving this same request.
        if (!attemptRef.current && cartRef.current.storeId === submittedStore && currentCart()
          && order.submittedAt && !["pending_payment", "cancelled"].includes(order.status) && order.payment !== "failed") {
          const draft = readIndividualDraft(localStorage);
          if (draft && draft.storeId === submittedStore) {
            setConfirmationOrder(order); setConfirmationStoreId(order.storeId); setConfirmation(order.id);
          }
        }
        return false;
      });
      if (!active || !screenMounted.current) return;
      if (completePayment && result.clientSecret && submitted.input.method === "card") {
        try {
          if (!confirmPayment.current) throw new Error("Seleziona carta e completa i dati nel campo sicuro per riprendere questo pagamento.");
          await confirmPayment.current(result.clientSecret, ...(result.order.wallet ? [{ wallet: result.order.wallet, reference: result.order.id, stripeAccount: result.stripeAccount, authenticationRequired: result.authenticationRequired }] as const : result.stripeAccount ? [{ stripeAccount: result.stripeAccount }] as const : []));
        }
        catch (failure) { setError(errorText(failure)); }
      }
      if (!screenMounted.current) return;
      const settled = result.order.method === "card" && result.order.status === "pending_payment" ? await api.reconcile(result.order.id) : result;
      if (!screenMounted.current) return;
      const current = await updateMarker(known, () => clearSubmittedCart(settled.order, known));
      if (!current || !screenMounted.current) return;
      await reloadOrders();
      setCatalogReload(current => current + 1);
      if (settled.order.payment === "failed" || settled.order.status === "cancelled") setNotice("Il pagamento non è riuscito.");
      else setNotice(settled.order.status === "pending_payment" ? "Il tentativo è stato salvato. Verifica il pagamento qui sotto." : "Ordine inviato. Il ristorante deve ancora accettarlo.");
    } catch (failure) {
      if (!screenMounted.current) return;
      reportAvailability(failure);
      setError(errorText(failure));
      const code = failure && typeof failure === "object" && "code" in failure ? String(failure.code) : "";
      setCouponError(["coupon_unavailable", "coupon_limit_reached"].includes(code) ? errorText(failure) : "");
      setOutsideDeliveryArea(code === "outside_delivery_area");
      if (!receivedOrder && ["documents_required", "price_changed", "product_unavailable", "customization_changed", "inventory_changed", "slot_unavailable", "ordering_suspended", "payment_method_unavailable", "online_payment_required", "outside_delivery_area", "minimum_not_met", "invalid_input", "coupon_unavailable", "coupon_limit_reached", "loyalty_insufficient", "loyalty_unavailable"].includes(code)) {
        setQuote(null);
        await updateMarker(submitted, () => forgetAttempt(submitted));
        setCatalogReload(current => current + 1); setBenefitsRefresh(value => value + 1);
      }
      if (!receivedOrder && code === "documents_required") {
        await load();
        return;
      }
      const latest = await reloadOrders().catch(() => undefined);
      const known = attemptRef.current;
      const recovered = known?.key === submitted.key && known.orderId
        ? latest?.find(order => order.id === known.orderId && order.customerId === submitted.actorId) : undefined;
      if (recovered?.submittedAt && recovered.status !== "cancelled" && recovered.status !== "pending_payment") {
        if (await updateMarker(submitted, () => clearSubmittedCart(recovered, known))) setError("");
      }
    } finally {
      if (!unsavedAttempt.current && checkoutLock.current?.key === submitted.key) releaseCheckoutLock();
      setConfirmingPayment(false); setBusy(false);
    }
  }
  async function recover(order: IndividualOrder, completePayment: boolean) {
    const current = () => screenMounted.current && (view !== "checkout" ||
      window.location.hash === paymentTarget || (!paymentTarget && !/^#(?:ordine-|ritorno-ordine=)/.test(window.location.hash)));
    if (!current()) return;
    setBusy(true); setError(""); setOutsideDeliveryArea(false);
    setConfirmingPayment(completePayment);
    try {
      let result = await api.reconcile(order.id);
      if (!current()) return;
      // A different session may have paid this order and opened a separate addition.
      // Reconciliation can then return the addition's secret for the same order ID.
      const samePurchase = result.order.id === order.id && result.order.storeId === order.storeId
        && result.order.customerId === order.customerId && result.order.method === order.method
        && result.order.wallet === order.wallet && result.order.quote.totalCents === order.quote.totalCents
        && result.order.status === "pending_payment" && result.order.payment === "requires_action";
      if (completePayment && samePurchase && result.clientSecret) {
        if (!confirmPayment.current) throw new Error("Seleziona carta e completa i dati nel campo sicuro per riprendere questo pagamento.");
        const { stripeAccount, authenticationRequired } = result;
        if (result.order.wallet) {
          await confirmPayment.current(result.clientSecret, { wallet: result.order.wallet, reference: result.order.id,
            targetedOrder: Boolean(paymentTarget), stripeAccount, authenticationRequired });
        } else {
          await confirmScopedCardPayment(confirmPayment.current, result.clientSecret, { stripeAccount, authenticationRequired });
        }
        if (!current()) return;
        result = await api.reconcile(order.id);
      }
      if (!current()) return;
      const submitted = attemptRef.current?.orderId === result.order.id ? attemptRef.current : null;
      if (submitted) await updateMarker(submitted, () => { if (current()) clearSubmittedCart(result.order, submitted); });
      if (!submitted && result.order.submittedAt && !["pending_payment", "cancelled"].includes(result.order.status)) { setConfirmationOrder(result.order); setConfirmationStoreId(result.order.storeId); setConfirmation(result.order.id); }
      await reloadOrders();
    } catch (failure) { if (!current()) return; setError(errorText(failure)); await reloadOrders().catch(() => undefined); }
    finally { setConfirmingPayment(false); setBusy(false); }
  }
  useEffect(() => {
    if (view !== "checkout" || !ordersReady || busy) return;
    if (paymentTarget.startsWith("#ritorno-ordine=") && checkedReturn.current !== paymentTarget) {
      const returned = orders.find(item => item.wallet && orderAnchor === `#ordine-${encodeURIComponent(item.id)}`);
      if (returned) {
        checkedReturn.current = paymentTarget;
        void recover(returned, false);
      }
      return;
    }
    if (!window.location.hash.startsWith("#ritorno-satispay=")) return;
    const reference = new URLSearchParams(window.location.hash.slice(1)).get("ritorno-satispay");
    const returned = orders.find(item => item.wallet && item.id === reference && (!attempt || attempt.orderId === item.id));
    window.history.replaceState(window.history.state, "", window.location.pathname);
    if (returned) void recover(returned, false);
  });

  async function orderAction(order: IndividualOrder, action: "cancel" | "notes") {
    setBusy(true); setError(""); setOutsideDeliveryArea(false);
    try {
      if (action === "cancel") await api.action(order.id, { action });
      else await api.notes(order.id, editedNotes[order.id] ?? order.notes);
      await reloadOrders();
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  function repeat(order: IndividualOrder) {
    setConfirmation(null);
    changeCart({ ...order.cart, priceToken: undefined, slotId: null, flexibleSlotId: undefined, benefits: undefined, lines: order.cart.lines.filter(line => !order.unavailableProductIds.includes(line.productId)).map(line => {
      const repeated = { ...line }; delete repeated.promotionActivationId; return repeated;
    }) });
    setNotice("Carrello ricreato senza i prodotti segnalati indisponibili. Puoi modificarlo e verificare un nuovo totale.");
    document.getElementById("il-tuo-ordine")?.focus();
  }
  const cartCount = cart.lines.reduce((count, line) => count + line.quantity, 0);
  const unresolved = orders.some(order => (order.status === "pending_payment" && (order.payment === "requires_action" || order.payment === "processing")) || order.additions?.some(item => !item.applied && ["requires_action", "processing"].includes(item.payment)));
  const pendingOrder = orders.find(order => order.status === "pending_payment" && ["requires_action", "processing"].includes(order.payment)
    && (!paymentTarget || orderAnchor === `#ordine-${encodeURIComponent(order.id)}`)
    && (paymentTarget || !attempt || attempt.orderId === order.id));
  const checkoutStore = pendingOrder ? stores.find(item => item.id === pendingOrder.storeId) ?? null : store;
  const priceControlsBusy = priceBusy || busy || !contextReady || Boolean(attempt) || Boolean(actionFailure?.reconciling);
  const pricePanel = view !== "menu" && api.cartPrices && cart.lines.length > 0 && (priceView || priceReadFailed) && <CartPrices
    prices={priceReadFailed || (priceExpired && !expiryReviewReady) ? null : priceView} expired={priceExpired}
    busy={priceControlsBusy} noticesOnly={view === "cart"} error={actionFailure?.message}
    onRenew={() => void changePrices("renew")}
    onReview={change => { if (change.lineIndex !== undefined) void changePrices("review", change.lineIndex); }}
    onClear={view === "cart" ? undefined : () => changeCart({ ...cartRef.current, lines: [], notes: "", deliveryInstructions: undefined, benefits: undefined })}
    onRetry={priceReadFailed ? requestPricingRefresh : undefined}
    reviewLink={view === "checkout" ? "/ordina/carrello" : undefined} />;
  const expiresAt = priceView?.expiresAt;
  const expiryKey = `${cart.priceToken}:${expiresAt}`;
  const cartTimer = view === "cart" && expiresAt && cart.priceToken && <CartPriceTimer key={expiryKey}
    expiresAt={expiresAt} expired={priceExpired} />;

  if (confirmation && view !== "all" && (!paymentTarget || orderAnchor === `#ordine-${encodeURIComponent(confirmation)}`)) {
    const confirmedOrder = orders.find(order => order.id === confirmation) ?? confirmationOrder;
    return <OrderConfirmation orderId={confirmation} storeId={confirmationStoreId} accountId={session?.actor?.id}
      simulatedCard={confirmedOrder?.simulatedCard} pushApi={confirmedOrder?.status === "cancelled" ? undefined : pushApi}
      awaitingAcceptance={confirmedOrder?.status === "awaiting_acceptance"} />;
  }

  if (!error && (!loaded || !pendingOrder && !paymentTarget && stores.length > 0 && (!store || store.id !== cart.storeId))) {
    return <PizzaLoading label="Caricamento del menu…" />;
  }
  if (paymentTarget && !pendingOrder) {
    if (error) return <div role="alert">{error}<button type="button" onClick={() => void load()}>Riprova caricamento</button></div>;
    if (!ordersReady) return <PizzaLoading label="Caricamento del menu…" />;
    return <a className={styles.linkButton} href={`/ordina/ordini${orderAnchor}`}>Segui l&apos;ordine</a>;
  }
  if ((view === "cart" || view === "checkout" || !priceBusy) && api.cartPrices && cart.lines.length > 0 && (!priceResult || priceResult.token !== cart.priceToken)
    && !priceReadFailed && !attempt && !pendingOrder && !error) {
    return <PizzaLoading label="Verifica del carrello in corso…" />;
  }

  return <>
    {(view === "all" || view === "menu") && <OrderingCover store={store ?? undefined} profilePending={!session} profileHref={session?.actor ? "/ordina/profilo" : "/accesso"} profileLabel={!session || session.actor ? "Apri profilo" : "Accedi"} />}
    <div inert={!contextReady && !busy && !confirmingPayment ? true : undefined} className={view === "cart" ? styles.cartPage : view === "checkout" ? checkoutStyles.page : styles.page}>
    {(view === "all" || view === "menu") && <OrderingMenuHeader store={store} hasStores={stores.length > 0} />}
    {(view === "all" || view === "menu") && store && storePromotionsApi && <StorePromotionsCarousel api={storePromotionsApi} storeId={store.id} refreshVersion={refreshVersion} />}
    {pollError && !error && <div role="alert" className={styles.error}>{pollError}</div>}
    {connection && <p className={styles.connection} role="status">{connection}</p>}
    {error && !(view === "checkout" && (couponError || availability)) && <div className={styles.error} role="alert">{error}{(view !== "checkout" || !loaded || !ordersReady || stores.length === 0) && <div><button type="button" className={styles.secondary} disabled={busy} onClick={() => { setCatalogReload(value => value + 1); void load(); }}>Riprova caricamento</button></div>}</div>}
    {confirmation && <section ref={confirmationRef} tabIndex={-1} className={styles.confirmation} aria-labelledby="conferma-ordine">
      <div><h2 id="conferma-ordine">Ordine inviato</h2>{confirmationOrder?.simulatedCard && <p>Pagamento simulato</p>}<p>Segui lo stato aggiornato nei tuoi ordini.</p></div>
      <a className={styles.linkButton} href={`/ordina/ordini#ordine-${encodeURIComponent(confirmation)}`}>Segui l&apos;ordine</a>
      <button type="button" className={styles.secondary} onClick={() => setConfirmation(null)}>Chiudi riepilogo</button>
    </section>}
    {confirmation && !confirmationOrder?.simulatedCard && pushApi && session?.actor && !orders.some(order => order.id === confirmation && order.status === "cancelled") && <OrderPushPrompt key={`${session.actor.id}-${confirmation}`} api={pushApi} accountId={session.actor.id} storeId={confirmationStoreId} orderId={confirmation} />}
    {notice && <div className={styles.notice} role="status">{notice}</div>}
    {attempt && !paymentTarget && <aside className={styles.notice} aria-label="Tentativo ordine da recuperare"><p>L&apos;esito del tentativo precedente deve essere verificato prima di inviare un altro ordine. Il carrello attuale resta salvato.</p>
      {attempt.input && attempt.actorId === session?.actor?.id ? view !== "checkout" && <button type="button" disabled={busy} onClick={() => void submitAttempt(attempt, false)}>Recupera tentativo ordine</button>
        : <p>{attempt.input ? "Accedi con lo stesso account usato per il tentativo per recuperarlo." : "Questo tentativo precedente non contiene il riepilogo originale. Contatta il ristorante e verifica i tuoi ordini prima di continuare."}</p>}
    </aside>}

    {loaded && !error && stores.length === 0 && !pendingOrder && <section className={styles.card}><h2>Menu non ancora disponibile</h2><p>Non ci sono sedi disponibili per ordinare.</p><button type="button" onClick={() => void load()}>Riprova</button></section>}
    {(stores.length > 0 || view === "checkout" && pendingOrder) && <>
      {(view === "all" || view === "menu") && !storefront && <div className={styles.storeSelector}><label>Scegli la sede<select aria-label="Scegli la sede" value={cart.storeId} disabled={busy || unresolved} onChange={event => changeCart({ ...EMPTY_CART, storeId: event.target.value })}>{stores.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>}
      {view === "all" && pricePanel}
      {view === "cart" && loaded && store?.id === cart.storeId && <IndividualCartScreen cart={cart} store={store} avoid={preferences.avoid} disabled={busy || priceBusy || !contextReady} onChange={changeCart} storePromotionsApi={storePromotionsApi} refreshVersion={refreshVersion}
        pricing={pricePanel} priceTimer={cartTimer} checkoutBlocked={pricesBlocked} lineAmounts={priceView?.lineAmounts} />}
      {view === "checkout" && loaded && <OperationalCheckout key={paymentTarget} preview={(!quote || previewOnly) && preview?.input===cart && preview.key===previewKey ? preview.advice : undefined} api={api} cart={pendingOrder?.cart ?? cart} store={checkoutStore} session={session} quote={pendingOrder?.quote ?? (pricesBlocked && !attempt ? null : quote)} readyForSubmission={ordersReady} contextReady={contextReady}
        pricesBlocked={pricesBlocked} pricing={pricePanel} lineAmounts={priceView?.lineAmounts}
        availability={!attempt && !unresolved && !busy && !verifying ? availability : undefined} availabilityError={availabilityFailure}
        onCorrectAvailability={correctAvailability}
        phone={phone} acceptsSatispay={acceptsSatispay} method={wallet ?? method} busy={busy} confirmingPayment={confirmingPayment} verifying={verifying} cardReady={cardReady} couponError={couponError} error={error || contact.error} outsideDeliveryArea={outsideDeliveryArea} unresolved={unresolved}
        attempt={paymentTarget ? null : attempt} pendingOrder={pendingOrder} promotionsApi={promotionsApi} refreshVersion={refreshVersion + benefitsRefresh}
        onChange={changeCart} onMethod={setMethod} onVerify={() => setQuoteRetry(value => value + 1)} onSend={simulation => void sendOrder(simulation)}
        onRecoverAttempt={() => { if (attempt) void submitAttempt(attempt, false); }}
        onRecoverPayment={complete => { if (pendingOrder) void recover(pendingOrder, complete); }}
        onCardReady={onCardReady} onCatalogRefresh={() => setCatalogReload(current => current + 1)} onPromotionTermsChange={invalidatePromotionQuote} />}
      {view !== "cart" && view !== "checkout" && <fieldset className={`${styles.layout} ${view !== "all" ? styles.singleColumn : ""}`} disabled={busy} aria-label="Composizione dell'ordine">{(view === "all" || view === "menu") && <section id="il-menu" tabIndex={-1}><h2>Il menu</h2>{store && !store.acceptingOrders && <p className={styles.error}>Gli ordini sono temporaneamente sospesi.</p>}
        {store && <OperationalMenu key={store.id} store={store} preferences={preferences} followCategoryLink disabled={busy || priceBusy || !contextReady} onAdd={add} telemetryApi={menuTelemetryApi} />}
      </section>}{view !== "menu" && <div className={styles.orderPanel}>
      {view === "all" && <section className={styles.card} id="il-tuo-ordine" aria-labelledby="cart-title" tabIndex={-1}>
        <div className={styles.headingRow}><h2 id="cart-title">Il tuo ordine</h2>{cartCount > 0 && <span className={styles.cartCount}>{cartCount}</span>}</div>
        {cart.lines.length === 0 ? <p>Il carrello è vuoto. Scegli dal menu.</p> : <ul className={styles.cartLines}>{cart.lines.map((line, index) => {
          const product = store?.products.find(item => item.id === line.productId);
          const issue = store ? lineIssue(product, line, store.products) : undefined;
          const name = product?.name ?? line.productId;
          const adjust = (quantity: number) => {
            if (Number.isInteger(quantity) && quantity > 0 && quantity <= 100) replaceLine(index, { ...line, quantity });
          };
          return <li key={line.promotionActivationId ?? `${line.productId}-${index}`} className={issue ? styles.needsReview : undefined}><strong>{name}</strong>
            <MenuLineDetails product={product} line={line} products={store?.products} avoid={preferences.avoid} showUnknown={Boolean(store?.menu)} />
            {line.promotionActivationId && <p>Promozione attivata</p>}
            <div className={styles.quantity}><label>Quantità {name}<input type="number" min="1" max={line.promotionActivationId ? 1 : 100} disabled={Boolean(line.promotionActivationId)} value={line.quantity} onChange={event => adjust(Number(event.target.value))} /></label>
              <button type="button" className={styles.secondary} onClick={() => changeCart({ ...cart, lines: cart.lines.filter((_, i) => i !== index) })}>Rimuovi</button></div>
            {line.promotionActivationId && storePromotionsApi && <PromotionLineEditor api={storePromotionsApi} storeId={cart.storeId} line={line} avoid={preferences.avoid} onSave={next => replaceLine(index, next)} />}
            {!line.promotionActivationId && store && product && (product.options.length > 0 || product.meal || line.optionIds.length > 0 || Boolean(line.selections?.length)) && <MenuLineEditor store={store} product={product} line={line} avoid={preferences.avoid}
              onSave={next => replaceLine(index, next)} />}
            <OrderNoteLabel>Note per {name}<OrderNoteInput maxLength={500} value={line.notes} onChange={event => replaceLine(index, { ...line, notes: event.target.value })} /></OrderNoteLabel></li>;
        })}</ul>}
        {cartCount > 0 && <a className={styles.checkoutJump} href="#checkout-ordine" aria-expanded={checkoutOpen} aria-controls="checkout-ordine" onClick={event => { event.preventDefault(); setCheckoutOpen(true); checkoutRef.current?.focus(); }}>Vai a consegna e pagamento</a>}
      </section>}{checkoutOpen && <section ref={checkoutRef} tabIndex={-1} className={styles.card} id="checkout-ordine" aria-labelledby="checkout-title">
        <h2 id="checkout-title">Consegna e pagamento</h2>
        <label>Modalità<select aria-label="Modalità" value={cart.mode} onChange={event => changeCart({ ...cart, mode: event.target.value === "delivery" ? "delivery" : "pickup", deliveryInstructions: undefined, address: undefined })}><option value="pickup">Ritiro in pizzeria</option><option value="delivery">Consegna a domicilio</option></select></label>
        {cart.mode === "delivery" && <fieldset><legend>Dove consegniamo?</legend>
          <DeliveryAddressField key={cart.storeId} storeId={cart.storeId} address={cart.address} search={api.searchDeliveryAddresses}
            locate={api.locateDeliveryAddress} disabled={busy} onChange={address => changeCart({ ...cart, address })} />
        </fieldset>}
        <OrderSlotSelect store={store} value={cart.slotId} onChange={slotId => changeCart({ ...cart, slotId, flexibleSlotId: undefined })}
          onFocus={() => setCatalogReload(current => current + 1)} />
        <OrderNoteLabel>Note per l&apos;ordine<OrderNoteTextarea maxLength={1000} value={cart.notes} onChange={event => changeCart({ ...cart, notes: event.target.value })} /></OrderNoteLabel>
        {cart.mode === "delivery" && <OrderNoteLabel>Istruzioni per la consegna<OrderNoteTextarea maxLength={500} value={cart.deliveryInstructions ?? ""}
            onChange={event => changeCart({ ...cart, deliveryInstructions: event.target.value })} /></OrderNoteLabel>}
        {promotionsApi && session?.actor && <PromotionSelectionPanel api={promotionsApi} storeId={cart.storeId} selection={cart.benefits} disabled={busy || unresolved || !!attempt} refreshVersion={refreshVersion + benefitsRefresh} onChange={benefits => changeCart({ ...cart, benefits })} onTermsChange={invalidatePromotionQuote} />}
        <button type="button" disabled={busy || pricesBlocked || !cart.lines.length || !store?.acceptingOrders || unresolved || (cart.mode === "delivery" && !hasDeliveryPoint(cart.address))} onClick={() => void verifyQuote()}>Verifica disponibilità e totale</button>
        {quote && !pricesBlocked && <div className={styles.summary}><h3>Riepilogo da confermare</h3>{quote.lines.map((line, index) => <div className={styles.quoteLine} key={`${line.productId}-${index}`}>
          <span>{line.quantity} × {line.name}
            <MealCompositionDetails composition={line.composition} compactBox={store?.products.some(product => product.id === line.productId && productType(product) === "box")} />
            {Boolean(line.composition?.choices.length) && <small>{line.composition?.choices.map(choice => `${choice.quantity > 1 ? `${choice.quantity} × ` : ""}${choice.name}`).join(", ")}</small>}
            {Boolean(line.composition?.extraDiscountCents) && <small>Sconto extra {money((line.composition?.extraDiscountCents ?? 0) * line.quantity)}</small>}
          </span><strong>{money(line.unitCents * line.quantity)}</strong>
        </div>)}
          <PromotionSummary quote={quote} />
          {!quote.promotions && <><p><span>Consegna</span><strong>{money(quote.deliveryCents)}</strong></p><p className={styles.total}><span>Totale</span><strong>{money(quote.totalCents)}</strong></p></>}</div>}
        {!resumeOrderId && !attempt && inlineDocuments}
        {session?.actor ? <><p className={styles.small}>Ordine di {session.actor.name} · {session.actor.email}</p><p>{phone || <a href={`/accesso/telefono?ritorno=${encodeURIComponent("/ordina/checkout?sede=" + encodeURIComponent(cart.storeId))}`}>Telefono per l&apos;ordine</a>}</p>
          <label>Come paghi?<select aria-label="Come paghi?" value={method} onChange={event => setMethod(event.target.value === "card" ? "card" : "cash")}>{cashAllowed && <option value="cash">Contanti al ritiro o alla consegna</option>}<option value="card" disabled={!store?.simulatedCard && store?.acceptingCards === false && quote?.totalCents !== 0}>Carta</option></select></label>
          {!cashAllowed && quote?.totalCents !== 0 && <p>Per questo ordine è richiesto il pagamento online.</p>}
          {method === "card" && quote?.totalCents !== 0 && store?.simulatedCard && !resumeOrderId && <>
            <p>Pagamento carta simulato: non inserire dati di carte. Non verrà effettuato alcun addebito.</p>
            <button type="button" disabled={!!inlineDocuments || busy || !quote || unresolved || !!attempt} onClick={() => void sendOrder("declined")}>Simula rifiuto</button>
            <button type="button" disabled={busy} onClick={() => setCheckoutOpen(false)}>Annulla</button>
          </>}
          {method === "card" && quote?.totalCents !== 0 && (!store?.simulatedCard || resumeOrderId) && (store?.acceptingCards === false && !resumeOrderId ? <p>{cashAllowed ? "La carta è temporaneamente indisponibile. Puoi pagare in contanti." : "Il pagamento online è temporaneamente indisponibile."}</p> : <div className={styles.stripe}><IndividualStripeFields onReady={onCardReady} stripeAccount={orders.find(item => item.id === resumeOrderId)?.stripeAccount ?? store?.checkoutCard ?? undefined} /></div>)}
          {resumeOrderId && method === "card" && <button type="button" disabled={busy} onClick={() => { const order = orders.find(item => item.id === resumeOrderId); if (order) void recover(order, true); }}>Riprendi pagamento esistente</button>}
          <button type="button" disabled={!!inlineDocuments || busy || pricesBlocked || !quote || !phone.trim() || unresolved || !!attempt || (method === "card" && quote.totalCents > 0 && (!store?.simulatedCard && (store?.acceptingCards === false || !process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) || !cashAllowed && quote.totalCents < 50))} onClick={() => void sendOrder(store?.simulatedCard && method === "card" && quote?.totalCents ? "paid" : undefined)}>{busy ? "Verifica in corso…" : store?.simulatedCard && method === "card" && quote?.totalCents ? "Simula pagamento" : method === "card" && (cashAllowed || quote?.totalCents !== 0) ? `Conferma e paga${quote ? ` ${money(quote.totalCents)}` : ""}` : "Conferma e invia ordine"}</button>
          {!cashAllowed && quote && quote.totalCents > 0 && quote.totalCents < 50 && <p role="status">Il pagamento online richiede almeno 0,50 €.</p>}
          <p className={styles.small}>Il ristorante deve accettare l&apos;ordine. Se viene annullato, il rimborso della carta viene avviato automaticamente.</p>
        </> : <div className={styles.login}><h3>Accedi quando sei pronto</h3><p>Il carrello resta su questo dispositivo mentre accedi con Google o con un link via email.</p><a className={styles.linkButton} href="/accesso">Accedi per completare l&apos;ordine</a></div>}
        {unresolved && <p className={styles.notice}>Hai un pagamento da verificare. Recuperalo nei tuoi ordini prima di inviarne un altro.</p>}
      </section>}</div>}</fieldset>}
      {view !== "checkout" && <PrivacyLinks storeId={store?.id} />}
      {view === "menu" && <MenuCartEntry count={cartCount} />}
      {cartCount > 0 && view === "all" && <div className={styles.mobileCart}><a href="#il-tuo-ordine">Carrello · {cartCount} {cartCount === 1 ? "articolo" : "articoli"}</a></div>}
    </>}
    {session?.actor && (view === "all" || view === "menu") && <section className={styles.history} hidden={view === "menu" && !ordersOpen} id="i-tuoi-ordini"><div className={styles.headingRow}><h2>I tuoi ordini</h2><button type="button" className={styles.secondary} disabled={busy} onClick={() => void reloadOrders().catch(failure => setError(errorText(failure)))}>Aggiorna ordini</button></div>
      {orders.length === 0 && <p>Non hai ancora inviato ordini.</p>}
      {orders.map(order => <article id={`ordine-${encodeURIComponent(order.id)}`} key={order.id} className={`${styles.order} ${order.status === "awaiting_customer" ? styles.waiting : ""}`}><div className={styles.headingRow}><div><p className={styles.small}>Ordine {order.id}</p><h3>{statusLabels[order.status]}</h3></div><strong>{money(order.quote.totalCents)}</strong></div>
        <OrderTimeline status={order.status} mode={order.cart.mode} />
        <p>{order.simulatedCard && order.payment === "refunded" ? "Rimborso simulato" : order.simulatedCard && order.payment === "paid" ? "Pagamento simulato" : order.wallet && order.payment === "paid" ? "Pagato con Satispay" : paymentLabels[order.payment]}</p>{order.additions?.filter(item => item.payment === "refund_pending" || item.payment === "refund_failed").map(item => <p key={item.id} className={styles.notice}>Rimborso aggiunta {money(item.deltaCents)}: {paymentLabels[item.payment]}</p>)}<p className={styles.small}>{order.cart.mode === "delivery" ? "Consegna" : "Ritiro"} · {confirmedOrderWindow(order)}</p>
        {order.acceptanceDeadline && order.status === "awaiting_acceptance" && <p>Risposta del ristorante entro le {new Date(order.acceptanceDeadline).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}</p>}
        <ul>{order.quote.lines.map((line, index) => <li key={`${line.productId}-${index}`}>
          {line.quantity} × {line.name}{line.notes ? ` — ${line.notes}` : ""}
          <MealCompositionDetails composition={line.composition} />
            {Boolean(line.composition?.choices.length) && <p className={styles.small}>{line.composition?.choices.map(choice => `${choice.quantity > 1 ? `${choice.quantity} × ` : ""}${choice.name}`).join(", ")}</p>}
        </li>)}</ul>
        {order.status === "awaiting_customer" && <p className={styles.notice}>Il ristorante ti contatta via email o WhatsApp per un prodotto indisponibile. L&apos;ordine resta in attesa della tua risposta.</p>}
        {["pending_payment", "awaiting_acceptance", "awaiting_customer", "accepted"].includes(order.status) && <div><OrderNoteLabel>Note ordine {order.id}<OrderNoteTextarea maxLength={1000} value={editedNotes[order.id] ?? order.notes} onChange={event => setEditedNotes(current => ({ ...current, [order.id]: event.target.value }))} /></OrderNoteLabel><button type="button" className={styles.secondary} disabled={busy} onClick={() => void orderAction(order, "notes")}>Aggiorna note</button></div>}
        {!order.simulatedCard && <IndividualAdditions api={api} order={order} avoid={preferences.avoid} onChanged={async () => { await reloadOrders(); }} />}
        <div className={styles.actions}>
          {order.status === "pending_payment" && order.payment !== "failed" && <><button type="button" disabled={busy} onClick={() => void recover(order, false)}>Verifica pagamento</button>{order.payment === "requires_action" && (view === "menu" ? <a className={styles.linkButton} href={`/ordina/checkout#ordine-${encodeURIComponent(order.id)}`}>Completa pagamento esistente</a> : <button type="button" disabled={busy} onClick={() => { setCheckoutOpen(true); setMethod("card"); setResumeOrderId(order.id); setNotice("Completa i dati della carta nel pagamento sicuro e premi Riprendi pagamento."); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Completa pagamento esistente</button>)}</>}
          {["awaiting_acceptance", "awaiting_customer"].includes(order.status) && <button type="button" className={styles.secondary} disabled={busy} onClick={() => void orderAction(order, "cancel")}>Annulla ordine</button>}
          {(order.status === "cancelled" || order.status === "completed" || order.payment === "failed") && <button type="button" className={styles.secondary} disabled={busy || unresolved} onClick={() => repeat(order)}>{order.status === "cancelled" ? "Ripeti ordine annullato" : "Ripeti ordine"}</button>}
        </div>
        {["accepted", "preparing", "ready", "out_for_delivery"].includes(order.status) && <p className={styles.small}>Per chiedere l&apos;annullamento dopo l&apos;accettazione contatta il ristorante via email o WhatsApp.
          {stores.find(item => item.id === order.storeId)?.contactEmail && <> <a href={`mailto:${stores.find(item => item.id === order.storeId)?.contactEmail}`}>Scrivi al ristorante</a></>}
          {stores.find(item => item.id === order.storeId)?.contactPhone && <> · <a href={`https://wa.me/${stores.find(item => item.id === order.storeId)?.contactPhone?.replace(/[^0-9]/g, "")}`} target="_blank" rel="noreferrer">WhatsApp ristorante</a></>}
        </p>}
      </article>)}
    </section>}
    </div>
  </>;
}
