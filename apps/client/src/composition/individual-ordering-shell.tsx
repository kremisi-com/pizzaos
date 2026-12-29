"use client";

import { orderStorageKey } from "../features/individual-ordering";
import { PizzaLoading } from "@/features/loading";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IndividualOrderingScreen, type IndividualOrderingView } from "../features/individual-ordering/components/individual-ordering-screen";
import { useOrderingData, type OrderingData } from "./ordering-data";
import { createCustomerContactApi } from "./api/customer-contact-api";
import { createFoodPreferencesApi } from "./api/food-preferences-api";
import { createOrderPushApi } from "./api/order-push-api";
import { createMenuTelemetryApi } from "./api/menu-telemetry-api";
import { createPromotionsApi } from "./api/promotions-api";
import { createStorePromotionsApi } from "./api/store-promotions-api";
import type { GroupContext, GroupSnapshot, IndividualCart, UpdateScope } from "@pizzaos/domain";
import groupStyles from "../features/group-order/components/persistent-group-screen.module.css";
import { PersistentGroupScreen } from "../features/group-order/components/persistent-group-screen";
import { usePilotUpdates, updatesMessage } from "./use-pilot-updates";
import { readSharedCartDraft, readSharedCartStoreId, rememberSharedCartStore, rememberActiveGroup, resetIndividualCart, openSharedCart, SharedCartTransferConfirmation } from "./shared-cart-bootstrap";
import { TransferPriceChanges } from "../features/cart";
import { OrderModificationScreen, readOrderModification, type OrderModificationDraft } from "../features/individual-ordering";

const menuTelemetryApi = createMenuTelemetryApi();

/** Use only complete, currently valid snapshots; preserve the existing selection rules. */
function restoreCachedOrdering(data: OrderingData) {
  const stores = data.peekStores(); const session = data.peekSession();
  if (!stores?.length || !session) return null;
  const draft = readSharedCartDraft(); const hint = readSharedCartStoreId();
  const selected = draft && stores.some(store => store.id === draft.storeId) ? draft.storeId : stores.find(store => store.id === hint)?.id ?? stores[0].id;
  const cart: IndividualCart = draft && stores.some(store => store.id === draft.storeId) ? draft
    : { storeId: selected, mode: "pickup", slotId: null, notes: "", lines: [] };
  const context = data.peekContext(selected); const store = data.peekCatalog(selected);
  if (!context || !store) return null;
  try {
    return { selected, context, initialData: { session, stores, store, cart },
      modification: readOrderModification(localStorage), cartGeneration: localStorage.getItem(orderStorageKey(`pizzaos.cart-generation.${selected}`)) ?? "" };
  } catch { return null; }
}

export function IndividualOrderingShell({ storefront, view = "menu" }: { storefront?: boolean; view?: IndividualOrderingView }) {
  const data = useOrderingData();
  const api = data.individual;
  const epoch = data.getSessionEpoch();
  const [bootstrap] = useState(() => restoreCachedOrdering(data));
  const contextMustVerify = useRef(!bootstrap);
  const knownContextEpoch = useRef(bootstrap ? epoch : -1);
  const contextRequest = useRef(0);
  const contactApi = useMemo(() => createCustomerContactApi(), []);
  const pushApi = useMemo(() => createOrderPushApi(), []);
  const [checkoutGroup, setCheckoutGroup] = useState<{ group: GroupSnapshot; epoch: number } | null>(null);
  const preferencesApi = useMemo(() => createFoodPreferencesApi(), []);
  const promotionsApi = useMemo(() => createPromotionsApi(), []);
  const storePromotionsApi = useMemo(() => createStorePromotionsApi(), []);
  const groupsApi = data.groups;
  const [sharedContext, setSharedContext] = useState<GroupContext | null>(bootstrap?.context ?? null);
  const [contextEpoch, setContextEpoch] = useState(epoch);
  const [contextError, setContextError] = useState("");
  const [contextPending, setContextPending] = useState(false);
  const [cartGeneration, setCartGeneration] = useState(bootstrap?.cartGeneration ?? "");
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferReview, setTransferReview] = useState<SharedCartTransferConfirmation | null>(null);
  const [transferError, setTransferError] = useState("");
  const [contextVersion, setContextVersion] = useState(0);
  const [hash, setHash] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [selectedStoreId, setSelectedStoreId] = useState(bootstrap?.selected ?? "");
  const [modification, setModification] = useState<OrderModificationDraft | null>(bootstrap?.modification ?? null);
  const [modificationLoaded, setModificationLoaded] = useState(Boolean(bootstrap));
  const [modificationError, setModificationError] = useState("");
  const [modificationRetry, setModificationRetry] = useState(0);
  const resumedData = restoreCachedOrdering(data);
  useEffect(() => {
    const sync = () => {
      try { setModification(readOrderModification(localStorage)); setModificationError(""); }
      catch { setModificationError("Non è stato possibile recuperare il carrello. Riprova."); }
      setModificationLoaded(true);
    };
    sync(); window.addEventListener("storage", sync); window.addEventListener("focus", sync);
    return () => { window.removeEventListener("storage", sync); window.removeEventListener("focus", sync); };
  }, [modificationRetry]);
  const requestContext = useCallback((blocking: boolean) => {
    contextRequest.current++;
    if (blocking) { contextMustVerify.current = true; setContextPending(true); }
    setContextVersion(value => value + 1);
  }, []);
  const storeChanged = useCallback((id: string) => {
    if (!id || id === selectedStoreId) return;
    rememberSharedCartStore(id); setSelectedStoreId(id); requestContext(true);
  }, [selectedStoreId, requestContext]);
  const groupEnded = useCallback((group: GroupSnapshot) => {
    setCheckoutGroup(null); resetIndividualCart(group.storeId); data.invalidate(); requestContext(true);
  }, [data, requestContext]);
  useEffect(() => {
    let alive = true;
    const request = ++contextRequest.current;
    const sync = () => setHash(window.location.hash);
    sync();
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    const refreshContext = () => { data.invalidate(); requestContext(false); };
    const storageChanged = (event: StorageEvent) => {
      if (event.key?.startsWith(orderStorageKey("pizzaos.group-active.")) || event.key?.startsWith(orderStorageKey("pizzaos.cart-generation."))) {
        data.invalidate(); requestContext(true);
      }
    };
    window.addEventListener("focus", refreshContext);
    window.addEventListener("storage", storageChanged);
    setContextError("");
    if (knownContextEpoch.current !== epoch) contextMustVerify.current = true;
    setContextPending(contextMustVerify.current);
    // Independent identity/catalog work starts before the authoritative cart-mode gate.
    const identityRead = api.session();
    void identityRead.catch(() => { /* The cart-mode gate below owns bootstrap retry. */ });
    void api.stores().then(async stores => {
      const draft = readSharedCartDraft();
      const hint = readSharedCartStoreId();
      const selected = draft && stores.some(store => store.id === draft.storeId) ? draft.storeId : stores.find(store => store.id === hint)?.id ?? stores[0]?.id;
      if (selected) void api.catalog(selected).catch(() => { /* The screen owns catalog retry. */ });
      const [context] = await Promise.all([
        selected ? groupsApi.context(selected) : Promise.resolve({ activeId: null, groups: [] } satisfies GroupContext), identityRead,
      ]);
      if (alive && request === contextRequest.current) {
        if (selected) {
          rememberSharedCartStore(selected);
          setSelectedStoreId(selected);
          let previous: string | null = null;
          try { previous = localStorage.getItem(orderStorageKey(`pizzaos.group-active.${selected}`)); } catch { /* Server context still works. */ }
          if (previous && !context.activeId) resetIndividualCart(selected);
          else rememberActiveGroup(selected, context.activeId);
          try { setCartGeneration(localStorage.getItem(orderStorageKey(`pizzaos.cart-generation.${selected}`)) ?? ""); } catch { /* Context still loads without local storage. */ }
        }
        setSharedContext(context);
        setContextEpoch(epoch);
        knownContextEpoch.current = epoch; contextMustVerify.current = false; setContextPending(false);
      }
    }).catch(failure => {
      if (alive && request === contextRequest.current) {
        contextMustVerify.current = true; setContextPending(true);
        setContextError(failure instanceof Error ? failure.message : "Non è stato possibile recuperare il carrello.");
      }
    });
    return () => { alive = false; window.removeEventListener("hashchange", sync); window.removeEventListener("popstate", sync); window.removeEventListener("focus", refreshContext); window.removeEventListener("storage", storageChanged); };
  }, [api, data, groupsApi, requestContext, contextVersion, epoch]);
  const active = contextEpoch === epoch ? sharedContext?.groups.find(group => group.id === sharedContext.activeId && !["submitted", "cancelled"].includes(group.status)) : undefined;
  // Keep the confirming checkout mounted when submission clears the active group context.
  useEffect(() => {
    if (view !== "checkout") setCheckoutGroup(null);
    else if (active) setCheckoutGroup({ group: active, epoch });
  }, [active, view, epoch]);
  const activeGroup = active ?? (view === "checkout" && checkoutGroup?.epoch === epoch ? checkoutGroup.group : null);
  const scopes: UpdateScope[] = sharedContext && contextEpoch === epoch ? [{ kind: "customer", id: "self" }] : [];
  if (selectedStoreId && contextEpoch === epoch) scopes.push({ kind: "public-store", id: selectedStoreId });
  if (activeGroup?.role !== "visitor" && activeGroup?.id) scopes.push({ kind: "group", id: activeGroup.id });
  const [orderPoll, setOrderPoll] = useState(0);
  const updateState = usePilotUpdates(scopes, signals => {
    data.invalidate(signals);
    setRefreshVersion(value => value + 1);
    const modeChanged = signals.some(signal => ["context", "groups", "access"].includes(signal.topic));
    if (!signals.length || modeChanged) requestContext(false);
  }, () => setOrderPoll(value => value + 1));
  const connection = updatesMessage(updateState);
  const history = view === "menu" && (hash === "#i-tuoi-ordini" || hash.startsWith("#ordine-"));
  const contextFeedback = contextError ? <div role="alert"><p>{contextError}</p><button type="button" onClick={() => requestContext(true)}>Riprova</button></div>
    : null;
  const contextReady = !contextError && !contextPending;
  if (contextEpoch !== epoch) return contextError ? contextFeedback : <PizzaLoading label="Caricamento del carrello…" />;
  if (contextError && !sharedContext) return contextFeedback;
  if (!sharedContext || !modificationLoaded) return <PizzaLoading label="Caricamento del carrello…" />;
  const individual = <>{contextFeedback}<IndividualOrderingScreen readOrderSession={data.readOrderSession} orderPoll={orderPoll} key={`${epoch}-${view}-${cartGeneration}-${view === "checkout" ? hash : ""}`} preferredStoreId={selectedStoreId} initialData={contextEpoch === epoch ? resumedData?.initialData : undefined} contextReady={contextReady} view={view} api={api} contactApi={contactApi} promotionsApi={promotionsApi} storePromotionsApi={storePromotionsApi} preferencesApi={preferencesApi} pushApi={pushApi} refreshVersion={refreshVersion} connection={connection} storefront={storefront} onStoreChanged={storeChanged} menuTelemetryApi={menuTelemetryApi} /></>;
  if (view === "checkout" && (hash.startsWith("#ordine-") || hash.startsWith("#ritorno-ordine="))) return individual;
  if (modificationError) return <div role="alert"><p>{modificationError}</p><button type="button" onClick={() => setModificationRetry(value => value + 1)}>Riprova</button></div>;
  if (modification && !history) return <>{contextFeedback}<OrderModificationScreen key={`${epoch}-${modification.id}-${view}`} api={api} draft={modification} view={view}
    preferencesApi={preferencesApi} refreshVersion={refreshVersion} blocked={!contextReady || Boolean(activeGroup || sharedContext.conflicts?.length)}
    onExit={orderId => { window.location.assign(orderId ? `/ordina/ordini#ordine-${encodeURIComponent(orderId)}` : "/ordina/carrello"); }} /></>;
  if (sharedContext.conflicts?.length) return <main className={groupStyles.page}><h1>Hai già un gruppo</h1><p>Lascia o annulla uno dei gruppi prima di continuare. Le partecipazioni non verranno unite automaticamente.</p>{[...(activeGroup ? [activeGroup] : []), ...sharedContext.conflicts].map(group => <p key={group.id}><a href={`/ordina/gruppo/${encodeURIComponent(group.id)}`}>Gruppo {group.name}</a></p>)}</main>;
  const retainedDraft = readSharedCartDraft();
  const pendingReview = transferReview?.group.id === activeGroup?.id ? transferReview : null;
  if (activeGroup && retainedDraft?.storeId === activeGroup.storeId && retainedDraft.lines.length && !history) return <main className={groupStyles.page}>
    <span className={groupStyles.eyebrow}>Gruppo</span><h1>{activeGroup.name}</h1>
    <p>Hai delle scelte salvate su questo dispositivo. Puoi aggiungerle al tuo contributo nel gruppo corrente, conservando quantità, personalizzazioni e note.</p>
    {transferError && <p role="alert">{transferError}</p>}
    {contextFeedback}
    {pendingReview?.review && <TransferPriceChanges prices={pendingReview.review.prices} />}
    <button type="button" disabled={transferBusy || !contextReady || pendingReview?.review?.prices.some(price => price.after === null)} onClick={() => {
      if (transferBusy || !contextReady) return;
      setTransferBusy(true); setTransferError("");
      void openSharedCart(groupsApi, api, activeGroup.id, undefined, pendingReview ?? !api.cartPrices)
        .then(() => { setTransferReview(null); requestContext(true); })
        .catch(failure => {
          if (failure instanceof SharedCartTransferConfirmation) setTransferReview(failure);
          else setTransferError(failure instanceof Error ? failure.message : "Non è stato possibile trasferire le scelte.");
        }).finally(() => setTransferBusy(false));
    }}>{api.cartPrices && !pendingReview ? "Verifica le scelte da trasferire" : "Aggiungi le mie scelte al gruppo"}</button>
    <p>Le scelte restano salvate finché non confermi il trasferimento o lasci il gruppo.</p>
    <a href={`/ordina/gruppo/${encodeURIComponent(activeGroup.id)}?gestione=1`}>Gestisci il gruppo senza trasferire</a>
  </main>;
  if (activeGroup && !history && view !== "all") return <>{contextFeedback}<PersistentGroupScreen key={`${epoch}-${activeGroup.id}-${view}`} initialSession={resumedData?.initialData.session}
    initialCatalog={resumedData?.initialData.store.id === activeGroup.storeId ? resumedData.initialData.store : undefined} contextReady={contextReady} view={view} api={groupsApi} individualApi={api}
    contactApi={contactApi} promotionsApi={promotionsApi} storePromotionsApi={storePromotionsApi} preferencesApi={preferencesApi} pushApi={pushApi} groupId={activeGroup.id} initialGroup={activeGroup} refreshVersion={refreshVersion} connection={connection} storefront={storefront} onGroupEnded={groupEnded} /></>;
  return individual;
}
