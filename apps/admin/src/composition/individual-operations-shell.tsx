"use client";

import type { InventoryMutation, GroupOperationalOrder, IndividualAction, IndividualOrder, IndividualSession, IndividualStore, UpdateTopic } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAdminNavigation, useAdminSearch } from "./use-admin-navigation";
import { rememberActiveStore, resolveActiveStore } from "./active-store";
import { useAdminToast } from "./admin-toast";
import { OperationalCatalog } from "../features/catalog";
import { SignOutButton } from "../features/identity/components/sign-in-screen";
import { StoreConfiguration, sameStoreValue, inventoryChanges, reconcileStoreChanges, type StoreConfigurationSection } from "../features/individual-ordering";
import { OperationalOrders } from "../features/orders";
import { StoreSwitcher } from "../features/store-switch/components/store-switcher";
import { AdminFrame, type AdminTab } from "./admin-frame";
import { createReviewedSave } from "./api/reviewed-save";
import { createIndividualApi } from "./api/individual-api";
import { createGroupOperationsApi } from "./api/group-operations-api";
import { createDeliveryDispatchOptionsApi } from "./api/rider-delivery-api";
import { ManualOnboarding } from "../features/restaurant-onboarding/manual-onboarding";
import { OnboardingRules } from "./operational-board-shell";
import { OperationalDashboard } from "./operational-dashboard";
import { PilotOperationalPanels } from "./pilot-operational-panels";
import { usePilotUpdates } from "./use-pilot-updates";
import { UnsavedChangesProvider, useConfirmNavigation } from "../features/unsaved-changes";
import { StoreBillingNotice, StoreStripePanel, StoreSubscriptionPanel } from "../features/restaurant-onboarding/store-panels";
import { AgreementsPanel, AgreementPrompt } from "../features/restaurant-onboarding/agreements";
import { restaurantOnboardingApi } from "./api/restaurant-onboarding-api";
import { useRestaurantStore } from "./use-restaurant-store";
import { adminHref, operationalBoardHref } from "./admin-navigation";
import styles from "./admin-shell.module.css";

const titles: Record<AdminTab, string> = {
  dashboard: "Dashboard", orders: "Ordini", catalog: "Menu", inventory: "Magazzino",
  customers: "Clienti", marketing: "Marketing", analytics: "Analytics & AI", delivery: "Consegne",
  integrations: "Integrazioni", subscription: "Abbonamento", agreements: "Accordi della pizzeria", profile: "Profilo"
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

type ShellOptions = { riderHref?: string; orderingDomain?: string; requireSuperadminStore?: boolean; initialStoreId?: string };

export function IndividualOperationsShell(options: ShellOptions) {
  return <UnsavedChangesProvider><OperationalShell {...options} /></UnsavedChangesProvider>;
}

function OperationalShell({ riderHref, orderingDomain, requireSuperadminStore = false, initialStoreId }: ShellOptions) {
  const confirmNavigation = useConfirmNavigation();
  const showToast = useAdminToast();
  const api = useMemo(() => createIndividualApi(), []);
  const saveReviewed = useMemo(() => createReviewedSave(api), [api]);
  const groupsApi = useMemo(() => createGroupOperationsApi(), []);
  const dispatchApi = useMemo(() => createDeliveryDispatchOptionsApi(), []);
  const refundBusy = useRef(false);
  const refundKeys = useRef(new Map<string, string>());
  const [tab, setTab] = useAdminNavigation();
  const search = useAdminSearch();
  const parameters = new URLSearchParams(search);
  const requestedStoreId = parameters.get("sede") ?? "";
  const explicitIntegration = (tab === "integrations" || tab === "agreements") && parameters.has("sede");
  const manualCreation = parameters.get("nuova") === "1";
  const requestedMenuId = parameters.get("menu");
  const requestedProductId = parameters.get("prodotto");
  const initialProduct = requestedMenuId && requestedProductId
    ? { menuId: requestedMenuId, productId: requestedProductId, published: parameters.get("pubblicato") === "1" } : undefined;
  const [session, setSession] = useState<IndividualSession | null>(null);
  const [stores, setStores] = useState<IndividualStore[]>([]);
  const [storeId, setStoreId] = useState("");
  const [catalog, setCatalog] = useState<IndividualStore | null>(null);
  const [productionSetup, setProductionSetup] = useState<{ storeId: string; configured: boolean } | null>(null);
  const [queue, setQueue] = useState<{ storeId: string; orders: IndividualOrder[] } | null>(null);
  const [groupQueue, setGroupQueue] = useState<{ storeId: string; groups: GroupOperationalOrder[] } | null>(null);
  const [groupError, setGroupError] = useState("");
  const [creating, setCreating] = useState(false);
  const [operationBusy, setBusy] = useState(false);
  const [configurationPending, setConfigurationPending] = useState(0);
  const busy = operationBusy || configurationPending > 0;
  const [catalogReload, setCatalogReload] = useState(0);
  const mounted = useRef(true);
  const savesByStore = useRef(new Map<string, number>());
  const totalSaves = useRef(0);
  const catalogEpochs = useRef(new Map<string, number>());
  const dirtyCatalogs = useRef(new Set<string>());
  const editorKey = `${storeId}:${tab}:${creating}`;
  const activeEditor = useRef({ key: editorKey, storeId, generation: 0 });
  if (activeEditor.current.key !== editorKey) activeEditor.current = { key: editorKey, storeId, generation: activeEditor.current.generation + 1 };
  const renderedEditor = activeEditor.current;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const invalidateCatalog = useCallback((id: string) => {
    dirtyCatalogs.current.add(id);
    if (mounted.current && activeEditor.current.storeId === id && !savesByStore.current.get(id)) {
      dirtyCatalogs.current.delete(id);
      setCatalogReload(version => version + 1);
    }
  }, []);
  const [loading, setLoading] = useState(true);
  const loadGeneration = useRef(0);
  const retryAccess = useRef(true);
  const lastSelection = useRef<{ actorId: string; storeId: string } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [orderError, setOrderError] = useState("");
  const [catalogError, setCatalogError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [configurationVersion, setConfigurationVersion] = useState(0);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [topicVersions, setTopicVersions] = useState<Partial<Record<UpdateTopic, number>>>({});
  const restaurantState = useRestaurantStore(requireSuperadminStore ? storeId : "", refreshVersion + (topicVersions.access ?? 0));
  const readingQueue = useRef(false);
  const orderUpdates = refreshVersion + (topicVersions.orders ?? 0);
  const groupUpdates = refreshVersion + (topicVersions.groups ?? 0);
  const catalogUpdates = refreshVersion + (topicVersions.catalog ?? 0) + (topicVersions.configuration ?? 0);
  const refresh = useCallback(() => setRefreshVersion(value => value + 1), []);

  const closeAccess = useCallback((failure: unknown) => {
    ++loadGeneration.current;
    retryAccess.current = true;
    setLoading(false);
    setLoadError(errorText(failure));
    setSession(null); setStores([]); setStoreId("");
    setCatalog(null); setQueue(null); setGroupQueue(null);
  }, []);

  const load = useCallback(async (background = false) => {
    const generation = ++loadGeneration.current;
    const recovering = retryAccess.current ? lastSelection.current : null;
    if (!background) setLoading(true);
    try {
      const current = await api.session();
      const available = current.actor
        ? (await api.stores()).filter(item => current.superadmin || current.storeIds.includes(item.id))
        : [];
      if (!mounted.current || generation !== loadGeneration.current) return;
      retryAccess.current = false;
      setLoadError("");
      setSession(current);
      setStores(available);
      const scoped = current.superadmin && requireSuperadminStore;
      if (background && !explicitIntegration) {
        setStoreId(previous => scoped
          ? (available.some(item => item.id === previous) ? previous : "")
          : resolveActiveStore(available, previous));
        return;
      }
      const restored = recovering && recovering.actorId === current.actor?.id ? recovering.storeId : "";
      setStoreId(previous => scoped || explicitIntegration
        ? (available.some(item => item.id === requestedStoreId) ? requestedStoreId : "")
        : resolveActiveStore(available, restored || requestedStoreId || previous));
      if (scoped && manualCreation) setCreating(true);
      setCatalog(null);
      setCatalogError("");
      refresh();
    } catch (failure) {
      if (!mounted.current || generation !== loadGeneration.current) return;
      closeAccess(failure);
    } finally {
      if (mounted.current && generation === loadGeneration.current) setLoading(false);
    }
  }, [api, refresh, requestedStoreId, requireSuperadminStore, manualCreation, explicitIntegration, closeAccess]);
  useEffect(() => { void load(); }, [load]);
  // The store listener is absent before the first successful read and after access failures.
  useEffect(() => {
    const recover = () => { if (retryAccess.current) void load(); };
    window.addEventListener("online", recover);
    return () => window.removeEventListener("online", recover);
  }, [load]);

  useEffect(() => {
    if (loading || loadError) return;
    lastSelection.current = session?.actor && storeId ? { actorId: session.actor.id, storeId } : null;
    rememberActiveStore(storeId);
  }, [storeId, loading, loadError, session?.actor]);

  useEffect(() => {
    if (!storeId) return;
    let active = true;
    readingQueue.current = true;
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
    }).catch((failure: unknown) => {
      if (!active) return;
      if (failure && typeof failure === "object" && "status" in failure && (failure.status === 401 || failure.status === 403)) {
        closeAccess(failure);
      } else setOrderError(errorText(failure));
    })
      .finally(() => { if (active) readingQueue.current = false; });
    return () => { active = false; readingQueue.current = false; };
  }, [api, storeId, orderUpdates, closeAccess]);

  useEffect(() => {
    if (!storeId || tab !== "orders") return;
    let active = true;
    void api.setup(storeId).then(({ settings }) => {
      if (active) setProductionSetup({ storeId, configured: settings.departments.length > 0 });
    }, () => {
      if (active) setProductionSetup(null);
    });
    return () => { active = false; };
  }, [api, catalogUpdates, storeId, tab]);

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
    if (savesByStore.current.get(storeId)) { dirtyCatalogs.current.add(storeId); return; }
    dirtyCatalogs.current.delete(storeId);
    let active = true;
    const epoch = catalogEpochs.current.get(storeId) ?? 0;
    void api.catalog(storeId).then(store => {
      if (!active) return;
      if ((catalogEpochs.current.get(storeId) ?? 0) !== epoch) { invalidateCatalog(storeId); return; }
      setCatalog(store); setCatalogError("");
    }).catch(failure => {
      if (!active) return;
      if ((catalogEpochs.current.get(storeId) ?? 0) !== epoch) { invalidateCatalog(storeId); return; }
      setCatalogError(errorText(failure));
    });
    return () => { active = false; };
  }, [api, storeId, catalogUpdates, configurationVersion, catalogReload, invalidateCatalog]);

  const updateState = usePilotUpdates(storeId ? [{ kind: "store", id: storeId }] : [], signals => {
    if (!signals.length) refresh();
    else setTopicVersions(previous => {
      const next = { ...previous };
      for (const topic of new Set(signals.map(signal => signal.topic))) next[topic] = (next[topic] ?? 0) + 1;
      return next;
    });
    if (!signals.length || signals.some(signal => signal.topic === "access")) {
      void load(true);
    }
  }, false, () => {
    if (readingQueue.current) return;
    // Reload the order queue and dispatch without touching the catalog or active editor.
    setTopicVersions(previous => ({ ...previous, orders: (previous.orders ?? 0) + 1 }));
  });
  const connection = updateState === "live" ? "Aggiornamenti in tempo reale" : updateState === "connecting"
    ? "Connessione agli aggiornamenti in corso" : "Connessione interrotta. Riprovo al ritorno della connessione.";

  function navigate(next: AdminTab) {
    if (next === tab || !confirmNavigation()) return;
    if (session?.superadmin && requireSuperadminStore && !scopedStoreId) {
      window.location.assign("/piattaforma");
      return;
    }
    setTab(next, scopedStoreId);
    setCreating(false);
    setError("");
    setNotice("");
  }

  function selectStore(id: string) {
    if (id === storeId || !confirmNavigation()) return;
    setStoreId(id);
    if (explicitIntegration || session?.superadmin && requireSuperadminStore) setTab(tab, id);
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
    } catch (failure) {
      if (input.action === "dispatch") throw failure;
      setError(errorText(failure));
    } finally {
      setBusy(false);
      refresh();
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

  async function save(draft: IndividualStore, original: IndividualStore, addressConfirmation?: string, reviewed?: InventoryMutation) {
    const editor = activeEditor.current;
    if (!mounted.current || editor.key !== editorKey) {
      if (reviewed) throw new Error("Sede cambiata.");
      return original;
    }
    const mutation = !creating && tab === "inventory" ? reviewed ?? inventoryChanges(original, draft) : null;
    if (mutation && !mutation.updates.length && !mutation.creations.length && !mutation.extraOrder?.length) return original;
    const id = draft.id;
    savesByStore.current.set(id, (savesByStore.current.get(id) ?? 0) + 1);
    catalogEpochs.current.set(id, (catalogEpochs.current.get(id) ?? 0) + 1);
    totalSaves.current++;
    setConfigurationPending(totalSaves.current);
    setError(""); setNotice("");
    const currentEditor = () => mounted.current && activeEditor.current === editor;
    try {
      let saved: IndividualStore;
      if (creating) saved = await api.saveStore(draft, addressConfirmation);
      else if (mutation) saved = await saveReviewed(original.id, mutation, Boolean(reviewed));
      else {
        const current = await api.catalog(original.id);
        if (!currentEditor()) return current;
        const next = mergeStoreChanges(current, original, draft);
        const profile = { ...next };
        for (const field of ["ingredients", "products", "menu", "cashAllowed", "cashOnly"]) Reflect.deleteProperty(profile, field);
        saved = await api.saveProfile(profile, addressConfirmation);
      }
      if (!currentEditor()) {
        if (reviewed) { invalidateCatalog(id); throw new Error("Sede cambiata."); }
        return saved;
      }
      if (storeId !== saved.id) { setStoreId(saved.id); setQueue(null); setGroupQueue(null); }
      setCreating(false);
      setCatalog(saved); setCatalogError("");
      if (creating) setConfigurationVersion(value => value + 1);
      setStores(previous => previous.some(item => item.id === saved.id)
        ? previous.map(item => item.id === saved.id ? saved : item)
        : [...previous, saved]);
      if (creating) setNotice("Configurazione salvata.");
      if (creating && requireSuperadminStore) setTab("profile", saved.id);
      if (tab !== "inventory") refresh();
      return saved;
    } catch (failure) {
      if (reviewed) invalidateCatalog(id);
      if (currentEditor()) setError(errorText(failure));
      if (creating) return false;
      throw failure;
    } finally {
      catalogEpochs.current.set(id, (catalogEpochs.current.get(id) ?? 0) + 1);
      const remaining = (savesByStore.current.get(id) ?? 1) - 1;
      if (remaining) savesByStore.current.set(id, remaining); else savesByStore.current.delete(id);
      totalSaves.current--;
      if (mounted.current) setConfigurationPending(totalSaves.current);
      if (!remaining && dirtyCatalogs.current.has(id)) invalidateCatalog(id);
    }
  }

  async function reconcileSave(draft: IndividualStore, original: IndividualStore) {
    const editor = activeEditor.current;
    const current = await api.catalog(original.id);
    const result = reconcileStoreChanges(current, original, draft, tab === "inventory");
    if (mounted.current && activeEditor.current === editor && editor.key === editorKey) {
      setCatalog(current); setCatalogError("");
      setStores(previous => previous.map(item => item.id === current.id ? current : item));
      if (result.kind === "confirmed") setError("");
    }
    return result;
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
  const isPlatformContext = session?.superadmin === true && requireSuperadminStore;
  const scopedStoreId = isPlatformContext ? storeId || requestedStoreId : !session ? initialStoreId : undefined;
  const showSubscription = Boolean(restaurantState.overview?.billingStatus && restaurantState.overview.canManage);
  const activeStoreName = stores.find(item => item.id === storeId)?.name;
  const orders = useMemo(() => queue?.storeId === storeId
    ? queue.orders.filter(order => !order.settlement || Boolean(order.submittedAt)).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    : null, [queue, storeId]);
  const timeZone = store?.timeZone ?? stores.find(item => item.id === storeId)?.timeZone ?? "Europe/Rome";
  const groups = groupQueue?.storeId === storeId ? groupQueue.groups : [];
  const failure = error || loadError || ((tab === "orders" || tab === "dashboard" || tab === "delivery") ? orderError : "") ||
    (isSettings(tab) || tab === "marketing" ? catalogError : "");
  useEffect(() => { if (failure) showToast(failure, "error"); }, [failure, showToast]);
  useEffect(() => { if (notice) showToast(notice, "success"); }, [notice, showToast]);

  const configuration = (onPlanning?: () => void) => session?.actor && (tab === "inventory" || tab === "profile") && (creating || store) && <StoreConfiguration
    key={creating ? "new" : `${storeId}:${tab}:${configurationVersion}`}
    planningHref={!creating && storeId ? `${operationalBoardHref(storeId, true)}#pianificazione` : undefined}
    onPlanning={onPlanning}
    store={creating ? emptyStore : store ?? emptyStore} isNew={creating} section={tab} busy={busy}
    orderingDomain={orderingDomain} canPublish={session.superadmin && (!isPlatformContext || creating || restaurantState.overview?.registrationId === null)}
    loadMenuWorkspace={api.workspace} productHref={(menuId, productId, published) => `/operazioni/menu?${new URLSearchParams({
      sede: storeId, menu: menuId, prodotto: productId, ...(published ? { pubblicato: "1" } : {})
    })}`}
    generateAllergens={api.suggestAllergens} generateQuantities={api.suggestQuantities}
    onSearchAddress={api.searchStoreAddresses} onSave={save} onReconcile={reconcileSave}
    onSaved={() => { if (mounted.current && activeEditor.current === renderedEditor) setNotice("Configurazione salvata."); }}
    onUploadLogo={api.uploadLogo} onUploadHeader={api.uploadHeader}
    ingredientRemovalApi={api} onIngredientRemoved={saved => {
      catalogEpochs.current.set(saved.id, (catalogEpochs.current.get(saved.id) ?? 0) + 1);
      if (!mounted.current || activeEditor.current !== renderedEditor) { invalidateCatalog(saved.id); return; }
      setCatalog(saved);
      setCatalogError("");
      setStores(previous => previous.map(item => item.id === saved.id ? saved : item));
      setNotice("Ingrediente eliminato.");
      refresh();
    }} />;

  return <AdminFrame activeTab={tab} onTabChange={navigate} showSubscription={showSubscription}
    scopedStoreId={scopedStoreId}
    topBar={isPlatformContext && <aside className={styles.platformContext} aria-label="Contesto super admin">
      {activeStoreName ? <strong>Pizzeria: {activeStoreName}</strong> : <strong>{creating ? "Nuova sede" : "Nessuna pizzeria selezionata"}</strong>}
      <a href="/piattaforma">Torna alla dashboard PizzaOS</a>
    </aside>}
    storeSelector={<StoreSwitcher stores={stores.map(item => ({ id: item.id, displayName: item.name }))}
      activeStoreId={storeId} onStoreChange={selectStore} disabled={busy || loading} />}
    sidebarFooter={session?.actor && <>
      <Button type="button" variant="secondary" onClick={() => { if (confirmNavigation()) void load(); }} disabled={busy || loading}>Ricarica sedi</Button>
      <div className={styles.operationalSignOut}><SignOutButton allowDemo={false} /></div>
    </>}>
    {tab !== "agreements" && restaurantState.overview?.agreements?.canSign && !restaurantState.overview.agreements.receipt &&
      <AgreementPrompt summary={restaurantState.overview.agreements} href={adminHref("agreements", false, storeId)} />}
    {session?.actor && !session.superadmin && <StoreBillingNotice overview={restaurantState.overview}
      subscriptionHref={tab === "subscription" ? undefined : adminHref("subscription", false, storeId)} />}
    {tab !== "catalog" && <header className={styles.operationalHeading}>
      <div>
        <h1>{titles[tab]}</h1>
        {tab === "orders" && <p>Gestione ordini · {connection}</p>}
      </div>
      {tab === "orders" && storeId && <a className={styles.operationalBoardLink} href={operationalBoardHref(storeId)}>
        Visualizzazione Operativa
      </a>}
    </header>}
    {loadError && <Button type="button" variant="secondary" onClick={() => { if (confirmNavigation()) void load(); }} disabled={loading}>Riprova caricamento</Button>}
    {loading && <p role="status">Caricamento dell’area operativa…</p>}
    {!loading && !session?.actor && !loadError && <p><a href="/accesso">Accedi all’area ristorante</a></p>}
    {!loading && session?.actor && !storeId && !creating && <p>Nessuna sede assegnata.</p>}
    {storeId && tab === "dashboard" && (orders
      ? <>{groupError && <p role="alert">{groupError}</p>}
          <OperationalDashboard key={storeId} storeId={storeId} orders={orders} groups={groups} connection={connection}
          refreshVersion={refreshVersion + (topicVersions.analytics ?? 0) + (topicVersions.access ?? 0)} timeZone={timeZone} onNavigate={navigate} /></>
      : <p role="status">Caricamento degli ordini…</p>)}
    {storeId && tab === "orders" && (orders
      ? <><p role={groupError ? "alert" : undefined}>{groupError}</p><OperationalOrders key={storeId} orders={orders} groups={groups} products={store?.products ?? []}
          timeZone={timeZone} busy={busy} onRefresh={refresh} onAction={action} onRefund={refundGroup} dispatchApi={dispatchApi}
          composer={store ? { api, store, surface: "orders", disabled: busy, onCreated: refresh } : undefined}
          operationalBoard={{ href: operationalBoardHref(storeId), configured: productionSetup?.storeId === storeId && productionSetup.configured }}
          dispatchVersion={orderUpdates + (topicVersions.deliveries ?? 0) + (topicVersions.access ?? 0)} /></>
      : <Button type="button" variant="secondary" onClick={refresh}>Aggiorna ordini</Button>)}
    {isSettings(tab) && session?.actor && <div className={styles.operationalSettings}>
      {tab === "profile" && session.superadmin && !creating && !isPlatformContext &&
        <Button type="button" variant="secondary" disabled={busy} onClick={() => { if (!confirmNavigation()) return; setCreating(true); setError(""); setNotice(""); }}>Nuova sede</Button>}
      {tab === "catalog" && store && <OperationalCatalog key={storeId} api={api} storeId={storeId}
        palette={store.clientPalette}
        initialProduct={storeId === requestedStoreId ? initialProduct : undefined}
        outOfStockBehavior={store.outOfStockBehavior} refreshVersion={catalogUpdates}
        loadIngredients={async id => (await api.catalog(id)).ingredients}
        ingredients={store.ingredients} onPublished={refresh} onInventory={() => navigate("inventory")} />}
      {tab === "profile" && store && !creating
        ? <ManualOnboarding key={storeId} onMenu={() => navigate("catalog")} profile={configuration} rules={<OnboardingRules storeId={storeId}
            refreshVersion={catalogUpdates + (topicVersions.access ?? 0) + (topicVersions.deliveries ?? 0)} />} />
        : configuration()}
      {storeId && !store && !creating && !catalogError && <p role="status">Caricamento configurazione…</p>}
      {tab === "profile" && creating && <Button type="button" variant="secondary" disabled={busy} onClick={() => {
        if (!confirmNavigation()) return;
        if (manualCreation) window.location.assign("/piattaforma");
        else setCreating(false);
      }}>Annulla creazione</Button>}
      {tab === "profile" && session.superadmin && storeId && !creating &&
        <form className={styles.operationalInvite} onSubmit={event => { event.preventDefault(); void invite(); }}>
          <h2>Invita un operatore</h2>
          <p id="operator-permissions">Un operatore è un collaboratore che può gestire ordini, menu, magazzino e impostazioni delle sedi assegnate e consultarne le statistiche.</p>
          <div className={styles.operationalInviteRow}>
            <label>Email operatore<input required type="email" aria-describedby="operator-permissions" value={inviteEmail} onChange={event => setInviteEmail(event.target.value)} /></label>
            <Button type="submit" disabled={busy}>Invita operatore</Button>
          </div>
        </form>}
    </div>}
    {storeId && (!explicitIntegration || (!loading && !loadError && parameters.getAll("sede").length === 1 && storeId === requestedStoreId))
      && (tab === "delivery" || tab === "analytics" || tab === "marketing" || tab === "customers" || tab === "integrations") &&
      <PilotOperationalPanels key={storeId} tab={tab} storeId={storeId} store={store} stores={stores} orders={orders}
        refreshVersion={refreshVersion + (topicVersions[tab === "integrations" ? "emails" : tab === "marketing" || tab === "customers" ? "promotions" : tab === "delivery" ? "deliveries" : "analytics"] ?? 0) + (topicVersions.access ?? 0) + (tab === "customers" ? topicVersions.orders ?? 0 : 0)} onChanged={refresh} riderHref={riderHref}
        stripePanel={requireSuperadminStore && <StoreStripePanel key={storeId} {...restaurantState} isSuperadmin={isPlatformContext}
          interrupted={parameters.get("stripe") === "interrotto"}
          onConnect={mode => restaurantOnboardingApi.connect(storeId, mode)} />} />}
    {storeId && tab === "agreements" && session?.actor &&
      (!explicitIntegration || (!loading && !loadError && parameters.getAll("sede").length === 1 && storeId === requestedStoreId)) &&
      <AgreementsPanel key={JSON.stringify([session.actor.id, storeId])} storeId={storeId} read={restaurantOnboardingApi.agreements}
        refresh={restaurantState.onRefresh} overview={restaurantState.overview?.agreements} />}
    {storeId && tab === "subscription" && <StoreSubscriptionPanel key={storeId} {...restaurantState} isSuperadmin={isPlatformContext}
      storeId={storeId} api={restaurantOnboardingApi} />}
  </AdminFrame>;
}
