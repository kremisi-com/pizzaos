"use client";

import type { GroupOperationalOrder, IndividualAction, IndividualOrder, IndividualSession, IndividualStore, UpdateTopic } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAdminNavigation, useAdminSearch } from "./use-admin-navigation";
import { rememberActiveStore, resolveActiveStore } from "./active-store";
import { useAdminToast } from "./admin-toast";
import { OperationalCatalog } from "../features/catalog";
import { SignOutButton } from "../features/identity/components/sign-in-screen";
import { StoreConfiguration, sameStoreValue, inventoryChanges, type StoreConfigurationSection } from "../features/individual-ordering";
import { OperationalGroupOrders, OperationalOrders } from "../features/orders";
import { StoreSwitcher } from "../features/store-switch/components/store-switcher";
import { AdminFrame, type AdminTab } from "./admin-frame";
import { createIndividualApi } from "./api/individual-api";
import { createGroupOperationsApi } from "./api/group-operations-api";
import { OperationalDashboard } from "./operational-dashboard";
import { PilotOperationalPanels } from "./pilot-operational-panels";
import { usePilotUpdates } from "./use-pilot-updates";
import { UnsavedChangesProvider, useConfirmNavigation } from "../features/unsaved-changes";
import styles from "./admin-shell.module.css";

const titles: Record<AdminTab, string> = {
  dashboard: "Dashboard", orders: "Ordini", catalog: "Menu", inventory: "Magazzino",
  marketing: "Marketing", analytics: "Analytics & AI", delivery: "Consegne",
  integrations: "Integrazioni", profile: "Profilo"
};
const emptyStore: IndividualStore = {
  id: "", name: "", latitude: 0, longitude: 0, acceptingOrders: false,
  products: [], ingredients: [], slots: [], deliveryBands: []
};

function errorText(failure: unknown) {
  return failure instanceof Error ? failure.message : "Operazione non riuscita. Riprova.";
}

function isSettings(tab: AdminTab): tab is StoreConfigurationSection | "catalog" {
  return tab === "catalog" || tab === "inventory" || tab === "profile";
}

function mergeStoreChanges(current: IndividualStore, original: IndividualStore, draft: IndividualStore): IndividualStore {
  const next = { ...current };
  function apply<K extends keyof IndividualStore>(key: K) {
    if (key === "configurationRevision") return;
    if (sameStoreValue(draft[key], original[key])) return;
    if (!sameStoreValue(current[key], original[key])) {
      throw new Error("La configurazione è cambiata. Ricarica la sede e ripeti la modifica.");
    }
    next[key] = draft[key];
  }
  (Object.keys(draft) as (keyof IndividualStore)[]).forEach(apply);
  return next;
}

export function IndividualOperationsShell({ riderHref, orderingDomain }: { riderHref?: string; orderingDomain?: string }) {
  return <UnsavedChangesProvider><OperationalShell riderHref={riderHref} orderingDomain={orderingDomain} /></UnsavedChangesProvider>;
}

function OperationalShell({ riderHref, orderingDomain }: { riderHref?: string; orderingDomain?: string }) {
  const confirmNavigation = useConfirmNavigation();
  const showToast = useAdminToast();
  const api = useMemo(() => createIndividualApi(), []);
  const groupsApi = useMemo(() => createGroupOperationsApi(), []);
  const refundBusy = useRef(false);
  const refundKeys = useRef(new Map<string, string>());
  const [tab, setTab] = useAdminNavigation();
  const search = useAdminSearch();
  const parameters = new URLSearchParams(search);
  const requestedStoreId = parameters.get("sede") ?? "";
  const requestedMenuId = parameters.get("menu");
  const requestedProductId = parameters.get("prodotto");
  const initialProduct = requestedMenuId && requestedProductId
    ? { menuId: requestedMenuId, productId: requestedProductId, published: parameters.get("pubblicato") === "1" } : undefined;
  const [session, setSession] = useState<IndividualSession | null>(null);
  const [stores, setStores] = useState<IndividualStore[]>([]);
  const [storeId, setStoreId] = useState("");
  const [catalog, setCatalog] = useState<IndividualStore | null>(null);
  const [queue, setQueue] = useState<{ storeId: string; orders: IndividualOrder[] } | null>(null);
  const [groupQueue, setGroupQueue] = useState<{ storeId: string; groups: GroupOperationalOrder[] } | null>(null);
  const [groupError, setGroupError] = useState("");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [orderError, setOrderError] = useState("");
  const [catalogError, setCatalogError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [configurationVersion, setConfigurationVersion] = useState(0);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [topicVersions, setTopicVersions] = useState<Partial<Record<UpdateTopic, number>>>({});
  const orderUpdates = refreshVersion + (topicVersions.orders ?? 0);
  const groupUpdates = refreshVersion + (topicVersions.groups ?? 0);
  const catalogUpdates = refreshVersion + (topicVersions.catalog ?? 0) + (topicVersions.configuration ?? 0);
  const refresh = useCallback(() => setRefreshVersion(value => value + 1), []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const current = await api.session();
      setSession(current);
      const available = current.actor
        ? (await api.stores()).filter(item => current.superadmin || current.storeIds.includes(item.id))
        : [];
      setStores(available);
      setStoreId(previous => resolveActiveStore(available, requestedStoreId || previous));
      setCatalog(null);
      setCatalogError("");
      refresh();
    } catch (failure) {
      setLoadError(errorText(failure));
    } finally {
      setLoading(false);
    }
  }, [api, refresh, requestedStoreId]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!loading && !loadError) rememberActiveStore(storeId);
  }, [storeId, loading, loadError]);

  useEffect(() => {
    if (!storeId) return;
    let active = true;
    void api.orders(storeId).then(orders => {
      if (!active) return;
      setQueue(previous => {
        const previousOrders = new Map(previous?.storeId === storeId ? previous.orders.map(order => [order.id, order]) : []);
        return { storeId, orders: orders.map(order => {
          const prior = previousOrders.get(order.id);
          return prior && prior.revision > order.revision ? prior : order;
        }) };
      });
      setOrderError("");
    }).catch(failure => { if (active) setOrderError(errorText(failure)); });
    return () => { active = false; };
  }, [api, storeId, orderUpdates]);

  useEffect(() => {
    if (!storeId || !["orders", "dashboard"].includes(tab)) return;
    let alive = true;
    let inFlight = false;
    const poll = async () => {
      if (!alive || inFlight || refundBusy.current) return;
      inFlight = true;
      try {
        const groups = await groupsApi.list(storeId);
        if (alive) {
          setGroupQueue(previous => {
            const prior = new Map(previous?.storeId === storeId ? previous.groups.map(group => [group.id, group]) : []);
            return { storeId, groups: groups.map(group => {
              const old = prior.get(group.id);
              return old && old.revision > group.revision ? old : group;
            }) };
          });
          setGroupError("");
        }
      } catch (failure) { if (alive) setGroupError(errorText(failure)); }
      finally { inFlight = false; }
    };
    void poll();
    return () => { alive = false; };
  }, [groupsApi, storeId, groupUpdates, tab]);

  useEffect(() => {
    if (!storeId) return;
    let active = true;
    void api.catalog(storeId).then(store => {
      if (active) { setCatalog(store); setCatalogError(""); }
    }).catch(failure => { if (active) setCatalogError(errorText(failure)); });
    return () => { active = false; };
  }, [api, storeId, catalogUpdates, configurationVersion]);

  const updateState = usePilotUpdates(storeId ? [{ kind: "store", id: storeId }] : [], signals => {
    if (!signals.length) refresh();
    else setTopicVersions(previous => {
      const next = { ...previous };
      for (const topic of new Set(signals.map(signal => signal.topic))) next[topic] = (next[topic] ?? 0) + 1;
      return next;
    });
    if (!signals.length || signals.some(signal => signal.topic === "access")) {
      void api.session().then(async identity => {
        const available = identity.actor ? (await api.stores()).filter(item => identity.superadmin || identity.storeIds.includes(item.id)) : [];
        setSession(identity); setStores(available);
        setStoreId(previous => resolveActiveStore(available, previous));
      }).catch(() => { setStores([]); setStoreId(""); setCatalog(null); setQueue(null); });
    }
  });
  const connection = updateState === "live" ? "Aggiornamenti in tempo reale" : updateState === "connecting"
    ? "Connessione agli aggiornamenti in corso" : "Connessione interrotta. Riprovo al ritorno della connessione.";

  function navigate(next: AdminTab) {
    if (next === tab || !confirmNavigation()) return;
    setTab(next);
    setCreating(false);
    setError("");
    setNotice("");
  }

  function selectStore(id: string) {
    if (id === storeId || !confirmNavigation()) return;
    setStoreId(id);
    setCatalog(null);
    setQueue(null);
    setGroupQueue(null);
    setGroupError("");
    setCreating(false);
    setInviteEmail("");
    setError("");
    setOrderError("");
    setCatalogError("");
    setNotice("");
  }

  async function action(orderId: string, input: IndividualAction) {
    setBusy(true);
    setError("");
    try {
      const updated = await api.action(orderId, input);
      setQueue(previous => previous?.storeId !== updated.storeId ? previous : {
        storeId: updated.storeId,
        orders: previous.orders.map(order => order.id === updated.id && order.revision <= updated.revision ? updated : order)
      });
      refresh();
    } catch (failure) {
      setError(errorText(failure));
      refresh();
    } finally {
      setBusy(false);
    }
  }

  async function refundGroup(groupId: string, paymentId?: string, cashReturned?: boolean) {
    if (refundBusy.current) return;
    refundBusy.current = true; setBusy(true); setError("");
    const operation = `${groupId}:${paymentId ?? "all"}`;
    const idempotencyKey = refundKeys.current.get(operation) ?? crypto.randomUUID();
    refundKeys.current.set(operation, idempotencyKey);
    try {
      const updated = await groupsApi.refund(groupId, { paymentId, idempotencyKey, ...(cashReturned ? { cashReturned } : {}) });
      refundKeys.current.delete(operation);
      setGroupQueue(previous => previous?.storeId !== updated.storeId ? previous : {
        storeId: updated.storeId, groups: previous.groups.map(group => group.id === updated.id && group.revision <= updated.revision ? updated : group)
      });
    } catch (failure) { setError(errorText(failure)); }
    finally { refundBusy.current = false; setBusy(false); refresh(); }
  }

  async function save(draft: IndividualStore, original: IndividualStore, addressConfirmation?: string) {
    const mutation = !creating && tab === "inventory" ? inventoryChanges(original, draft) : null;
    if (mutation && !mutation.updates.length && !mutation.creations.length && !mutation.extraOrder?.length) return original;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      let saved: IndividualStore;
      if (creating) saved = await api.saveStore(draft, addressConfirmation);
      else if (mutation) {
        saved = await api.saveInventory(original.id, mutation);
      } else {
        const next = mergeStoreChanges(await api.catalog(original.id), original, draft);
        const profile = { ...next };
        for (const field of ["ingredients", "products", "menu"]) Reflect.deleteProperty(profile, field);
        saved = await api.saveProfile(profile, addressConfirmation);
      }
      if (storeId !== saved.id) { setStoreId(saved.id); setQueue(null); setGroupQueue(null); }
      setCreating(false);
      setCatalog(saved);
      if (creating) setConfigurationVersion(value => value + 1);
      setStores(previous => previous.some(item => item.id === saved.id)
        ? previous.map(item => item.id === saved.id ? saved : item)
        : [...previous, saved]);
      setNotice("Configurazione salvata.");
      if (tab !== "inventory") refresh();
      return saved;
    } catch (failure) {
      setError(errorText(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function invite() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.invite(storeId, inviteEmail);
      setInviteEmail("");
      setNotice("Operatore invitato. Potrà accedere con questa email.");
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  const store = catalog?.id === storeId ? catalog : null;
  const orders = useMemo(() => queue?.storeId === storeId
    ? queue.orders.filter(order => !order.settlement || Boolean(order.submittedAt)).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    : null, [queue, storeId]);
  const timeZone = store?.timeZone ?? stores.find(item => item.id === storeId)?.timeZone ?? "Europe/Rome";
  const groups = groupQueue?.storeId === storeId ? groupQueue.groups : [];
  const failure = error || loadError || ((tab === "orders" || tab === "dashboard" || tab === "delivery") ? orderError : "") ||
    (isSettings(tab) || tab === "marketing" ? catalogError : "");
  useEffect(() => { if (failure) showToast(failure, "error"); }, [failure, showToast]);
  useEffect(() => { if (notice) showToast(notice, "success"); }, [notice, showToast]);

  return <AdminFrame activeTab={tab} onTabChange={navigate}
    storeSelector={<StoreSwitcher stores={stores.map(item => ({ id: item.id, displayName: item.name }))}
      activeStoreId={storeId} onStoreChange={selectStore} disabled={busy || loading} />}
    sidebarFooter={session?.actor && <>
      <strong>{session.actor.name || session.actor.email}</strong>
      <Button type="button" variant="secondary" onClick={() => { if (confirmNavigation()) void load(); }} disabled={busy || loading}>Ricarica sedi</Button>
      <div className={styles.operationalSignOut}><SignOutButton allowDemo={false} /></div>
    </>}>
    {tab !== "catalog" && <header className={styles.operationalHeading}>
      <h1>{titles[tab]}</h1>
      {tab === "orders" && <p>Gestione ordini · {connection}</p>}
    </header>}
    {loadError && <Button type="button" variant="secondary" onClick={() => { if (confirmNavigation()) void load(); }} disabled={loading}>Riprova caricamento</Button>}
    {loading && <p role="status">Caricamento dell’area operativa…</p>}
    {!loading && !session?.actor && !loadError && <p><a href="/accesso">Accedi all’area ristorante</a></p>}
    {!loading && session?.actor && !storeId && !creating && <p>Nessuna sede assegnata.</p>}
    {storeId && tab === "dashboard" && (orders
      ? <><OperationalGroupOrders groups={groups} products={store?.products ?? []} busy={busy} onRefund={refundGroup} />
          {groupError && <p role="alert">{groupError}</p>}
          <OperationalDashboard key={storeId} storeId={storeId} orders={orders} connection={connection}
          refreshVersion={refreshVersion + (topicVersions.analytics ?? 0) + (topicVersions.access ?? 0)} timeZone={timeZone} onNavigate={navigate} /></>
      : <p role="status">Caricamento degli ordini…</p>)}
    {storeId && tab === "orders" && (orders
      ? <><p role={groupError ? "alert" : undefined}>{groupError}</p><OperationalOrders key={storeId} orders={orders} groups={groups} products={store?.products ?? []}
          timeZone={timeZone} busy={busy} onRefresh={refresh} onAction={action} onRefund={refundGroup} /></>
      : <Button type="button" variant="secondary" onClick={refresh}>Aggiorna ordini</Button>)}
    {isSettings(tab) && session?.actor && <div className={styles.operationalSettings}>
      {tab === "profile" && session.superadmin && !creating &&
        <Button type="button" variant="secondary" disabled={busy} onClick={() => { if (!confirmNavigation()) return; setCreating(true); setError(""); setNotice(""); }}>Nuova sede</Button>}
      {tab === "catalog" && store && <OperationalCatalog key={storeId} api={api} storeId={storeId}
        initialProduct={storeId === requestedStoreId ? initialProduct : undefined}
        outOfStockBehavior={store.outOfStockBehavior} refreshVersion={catalogUpdates}
        loadIngredients={async id => (await api.catalog(id)).ingredients}
        ingredients={store.ingredients} onPublished={refresh} onInventory={() => navigate("inventory")} />}
      {tab !== "catalog" && (creating || store) && <StoreConfiguration key={creating ? "new" : `${storeId}:${tab}:${configurationVersion}`}
        store={creating ? emptyStore : store ?? emptyStore} isNew={creating} section={tab} busy={busy}
        orderingDomain={orderingDomain} canPublish={session.superadmin}
        loadMenuWorkspace={api.workspace} productHref={(menuId, productId, published) => `/operazioni/menu?${new URLSearchParams({
          sede: storeId, menu: menuId, prodotto: productId, ...(published ? { pubblicato: "1" } : {})
        })}`}
        onSearchAddress={api.searchStoreAddresses} onSave={save} onUploadLogo={api.uploadLogo} onUploadHeader={api.uploadHeader}
        ingredientRemovalApi={api} onIngredientRemoved={saved => {
          setCatalog(saved);
          setStores(previous => previous.map(item => item.id === saved.id ? saved : item));
          setNotice("Ingrediente eliminato.");
          refresh();
        }} />}
      {storeId && !store && !creating && !catalogError && <p role="status">Caricamento configurazione…</p>}
      {tab === "profile" && creating && <Button type="button" variant="secondary" disabled={busy} onClick={() => { if (confirmNavigation()) setCreating(false); }}>Annulla creazione</Button>}
      {tab === "profile" && session.superadmin && storeId && !creating &&
        <form className={styles.operationalInvite} onSubmit={event => { event.preventDefault(); void invite(); }}>
          <h2>Invita un operatore</h2>
          <label>Email operatore<input required type="email" value={inviteEmail} onChange={event => setInviteEmail(event.target.value)} /></label>
          <Button type="submit" disabled={busy}>Invita operatore</Button>
        </form>}
    </div>}
    {storeId && (tab === "delivery" || tab === "analytics" || tab === "marketing" || tab === "integrations") &&
      <PilotOperationalPanels key={storeId} tab={tab} storeId={storeId} store={store} orders={orders}
        refreshVersion={refreshVersion + (topicVersions[tab === "integrations" ? "emails" : tab === "marketing" ? "promotions" : tab === "delivery" ? "deliveries" : "analytics"] ?? 0) + (topicVersions.access ?? 0)} onChanged={refresh} riderHref={riderHref} />}
  </AdminFrame>;
}
