"use client";

import { PizzaLoading } from "@/features/loading";
import { useCallback, useEffect, useMemo, useState } from "react";
import { IndividualOrderingScreen, type IndividualOrderingView } from "../features/individual-ordering/components/individual-ordering-screen";
import { createIndividualApi } from "./api/individual-api";
import { createCustomerContactApi } from "./api/customer-contact-api";
import { createFoodPreferencesApi } from "./api/food-preferences-api";
import { createOrderPushApi } from "./api/order-push-api";
import { createPromotionsApi } from "./api/promotions-api";
import { createStorePromotionsApi } from "./api/store-promotions-api";
import type { GroupContext, GroupSnapshot, UpdateScope } from "@pizzaos/domain";
import { createGroupOrderingApi } from "./api/group-ordering-api";
import groupStyles from "../features/group-order/components/persistent-group-screen.module.css";
import { PersistentGroupScreen } from "../features/group-order/components/persistent-group-screen";
import { usePilotUpdates, updatesMessage } from "./use-pilot-updates";
import { readSharedCartDraft, readSharedCartStoreId, rememberActiveGroup, resetIndividualCart, openSharedCart } from "./shared-cart-bootstrap";
import { OrderModificationScreen, readOrderModification, type OrderModificationDraft } from "../features/individual-ordering";

export function IndividualOrderingShell({ storefront, view = "menu" }: { storefront?: boolean; view?: IndividualOrderingView }) {
  const api = useMemo(() => createIndividualApi(), []);
  const contactApi = useMemo(() => createCustomerContactApi(), []);
  const pushApi = useMemo(() => createOrderPushApi(), []);
  const [checkoutGroup, setCheckoutGroup] = useState<GroupSnapshot | null>(null);
  const preferencesApi = useMemo(() => createFoodPreferencesApi(), []);
  const promotionsApi = useMemo(() => createPromotionsApi(), []);
  const storePromotionsApi = useMemo(() => createStorePromotionsApi(), []);
  const groupsApi = useMemo(() => createGroupOrderingApi(), []);
  const [sharedContext, setSharedContext] = useState<GroupContext | null>(null);
  const [contextError, setContextError] = useState("");
  const [cartGeneration, setCartGeneration] = useState("");
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferError, setTransferError] = useState("");
  const [contextVersion, setContextVersion] = useState(0);
  const [hash, setHash] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [selectedStoreId, setSelectedStoreId] = useState("");
  const [modification, setModification] = useState<OrderModificationDraft | null>(null);
  const [modificationLoaded, setModificationLoaded] = useState(false);
  const [modificationError, setModificationError] = useState("");
  useEffect(() => {
    const sync = () => {
      try { setModification(readOrderModification(localStorage)); setModificationError(""); }
      catch { setModificationError("Non è stato possibile recuperare il carrello. Riprova."); }
      setModificationLoaded(true);
    };
    sync(); window.addEventListener("storage", sync); window.addEventListener("focus", sync);
    return () => { window.removeEventListener("storage", sync); window.removeEventListener("focus", sync); };
  }, []);
  const storeChanged = useCallback((id: string) => {
    if (!id || id === selectedStoreId) return;
    setSelectedStoreId(id); setContextVersion(value => value + 1);
  }, [selectedStoreId]);
  useEffect(() => {
    let alive = true;
    const sync = () => setHash(window.location.hash);
    sync();
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    const refreshContext = () => setContextVersion(value => value + 1);
    const storageChanged = (event: StorageEvent) => { if (event.key?.startsWith("pizzaos.group-active.") || event.key?.startsWith("pizzaos.cart-generation.")) refreshContext(); };
    window.addEventListener("focus", refreshContext);
    window.addEventListener("storage", storageChanged);
    setContextError("");
    void api.stores().then(async stores => {
      const draft = readSharedCartDraft();
      const hint = readSharedCartStoreId();
      const selected = draft && stores.some(store => store.id === draft.storeId) ? draft.storeId : stores.find(store => store.id === hint)?.id ?? stores[0]?.id;
      const context = selected ? await groupsApi.context(selected) : { activeId: null, groups: [] };
      if (alive) {
        if (selected) {
          setSelectedStoreId(selected);
          let previous: string | null = null;
          try { previous = localStorage.getItem(`pizzaos.group-active.${selected}`); } catch { /* Server context still works. */ }
          if (previous && !context.activeId) resetIndividualCart(selected);
          else rememberActiveGroup(selected, context.activeId);
          try { setCartGeneration(localStorage.getItem(`pizzaos.cart-generation.${selected}`) ?? ""); } catch { /* Context still loads without local storage. */ }
        }
        setSharedContext(context);
      }
    }).catch(failure => { if (alive) setContextError(failure instanceof Error ? failure.message : "Non è stato possibile recuperare il carrello."); });
    return () => { alive = false; window.removeEventListener("hashchange", sync); window.removeEventListener("popstate", sync); window.removeEventListener("focus", refreshContext); window.removeEventListener("storage", storageChanged); };
  }, [api, groupsApi, contextVersion]);
  const active = sharedContext?.groups.find(group => group.id === sharedContext.activeId && !["submitted", "cancelled"].includes(group.status));
  // Keep the confirming checkout mounted when submission clears the active group context.
  useEffect(() => {
    if (view !== "checkout") setCheckoutGroup(null);
    else if (active) setCheckoutGroup(active);
  }, [active, view]);
  const activeGroup = active ?? (view === "checkout" ? checkoutGroup : null);
  const scopes: UpdateScope[] = sharedContext ? [{ kind: "customer", id: "self" }] : [];
  if (selectedStoreId) scopes.push({ kind: "public-store", id: selectedStoreId });
  if (activeGroup?.role !== "visitor" && activeGroup?.id) scopes.push({ kind: "group", id: activeGroup.id });
  const updateState = usePilotUpdates(scopes, signals => {
    setRefreshVersion(value => value + 1);
    if (!signals.length || signals.some(signal => ["context", "groups", "access"].includes(signal.topic))) setContextVersion(value => value + 1);
  });
  const connection = updatesMessage(updateState);
  const history = view === "menu" && (hash === "#i-tuoi-ordini" || hash.startsWith("#ordine-"));
  if (contextError) return <div role="alert"><p>{contextError}</p><button type="button" onClick={() => setContextVersion(value => value + 1)}>Riprova</button></div>;
  if (!sharedContext || !modificationLoaded) return <PizzaLoading label="Caricamento del carrello…" />;
  if (modificationError) return <p role="alert">{modificationError}</p>;
  if (modification && !history) return <OrderModificationScreen key={`${modification.id}-${view}`} api={api} draft={modification} view={view}
    preferencesApi={preferencesApi} refreshVersion={refreshVersion} blocked={Boolean(activeGroup || sharedContext.conflicts?.length)}
    onExit={orderId => { window.location.assign(orderId ? `/ordina/ordini#ordine-${encodeURIComponent(orderId)}` : "/ordina/carrello"); }} />;
  if (sharedContext.conflicts?.length) return <main className={groupStyles.page}><h1>Hai già un gruppo</h1><p>Lascia o annulla uno dei gruppi prima di continuare. Le partecipazioni non verranno unite automaticamente.</p>{[...(activeGroup ? [activeGroup] : []), ...sharedContext.conflicts].map(group => <p key={group.id}><a href={`/ordina/gruppo/${encodeURIComponent(group.id)}`}>Gruppo {group.name}</a></p>)}</main>;
  const retainedDraft = readSharedCartDraft();
  if (activeGroup && retainedDraft?.storeId === activeGroup.storeId && retainedDraft.lines.length && !history) return <main className={groupStyles.page}>
    <span className={groupStyles.eyebrow}>Gruppo</span><h1>{activeGroup.name}</h1>
    <p>Hai delle scelte salvate su questo dispositivo. Puoi aggiungerle al tuo contributo nel gruppo corrente, conservando quantità, personalizzazioni e note.</p>
    {transferError && <p role="alert">{transferError}</p>}
    <button type="button" disabled={transferBusy} onClick={() => {
      if (transferBusy) return;
      setTransferBusy(true); setTransferError("");
      void openSharedCart(groupsApi, api, activeGroup.id, undefined, true).then(() => setContextVersion(value => value + 1)).catch(failure => setTransferError(failure instanceof Error ? failure.message : "Non è stato possibile trasferire le scelte.")).finally(() => setTransferBusy(false));
    }}>Aggiungi le mie scelte al gruppo</button>
    <p>Le scelte restano salvate finché non confermi il trasferimento o lasci il gruppo.</p>
    <a href={`/ordina/gruppo/${encodeURIComponent(activeGroup.id)}?gestione=1`}>Gestisci il gruppo senza trasferire</a>
  </main>;
  if (activeGroup && !history && view !== "all") return <PersistentGroupScreen key={`${activeGroup.id}-${view}`} view={view} api={groupsApi} individualApi={api}
    contactApi={contactApi} promotionsApi={promotionsApi} storePromotionsApi={storePromotionsApi} preferencesApi={preferencesApi} pushApi={pushApi} groupId={activeGroup.id} initialGroup={activeGroup} refreshVersion={refreshVersion} connection={connection} storefront={storefront} onGroupEnded={group => { setCheckoutGroup(null); resetIndividualCart(group.storeId); setContextVersion(value => value + 1); }} />;
  return <IndividualOrderingScreen key={`${view}-${cartGeneration}`} view={view} api={api} contactApi={contactApi} promotionsApi={promotionsApi} storePromotionsApi={storePromotionsApi} preferencesApi={preferencesApi} pushApi={pushApi} refreshVersion={refreshVersion} connection={connection} storefront={storefront} onStoreChanged={storeChanged} />;
}
