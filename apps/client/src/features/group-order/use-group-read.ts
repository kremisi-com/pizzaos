"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { GroupOrderingApi, GroupSnapshot, IndividualApi, IndividualStore } from "@pizzaos/domain";

const terms = (store: IndividualStore) => JSON.stringify({ menu: store.menu, products: store.products, ingredients: store.ingredients,
  slots: store.slots, deliveryBands: store.deliveryBands, acceptingOrders: store.acceptingOrders });
export function publicGroupCatalog(store: IndividualStore): IndividualStore {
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

interface GroupReadContext {
  activeId?: string;
  inviteToken?: string;
  api: GroupOrderingApi;
  individualApi: IndividualApi;
  refreshVersion: number;
  activeIdRef: RefObject<string | undefined>;
  identityMounted: RefObject<boolean>;
  busyRef: RefObject<boolean>;
  groupRef: RefObject<GroupSnapshot | null>;
  storeRef: RefObject<IndividualStore | null>;
  applyGroup: (next: GroupSnapshot) => void;
  invalidateQuote: () => void;
  onGroupEnded?: (group: GroupSnapshot) => void;
  setLeftGroup: (left: boolean) => void;
  setStore: (catalog: IndividualStore) => void;
}

const interrupted = "Aggiornamenti interrotti. Riprovo automaticamente.";

/** A write can invalidate an in-flight read. Defer external refreshes until the write settles. */
export function useGroupRead({
  activeId, api, individualApi, inviteToken, refreshVersion, activeIdRef, identityMounted, busyRef,
  groupRef, storeRef, applyGroup, invalidateQuote, onGroupEnded, setLeftGroup, setStore
}: GroupReadContext) {
  const [connection, setConnection] = useState("");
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
  }, [activeId, api, individualApi, inviteToken, applyGroup, invalidateQuote, onGroupEnded, identityMounted, activeIdRef, groupRef, storeRef, setLeftGroup, setStore]);
  const refreshInBackground = useCallback(async (failure: string) => {
    if (busyRef.current) { refreshQueued.current = true; return; }
    // refresh reserves its request number synchronously before the first await.
    const pending = refresh();
    const request = refreshRequest.current;
    try {
      await pending;
      if (request === refreshRequest.current && identityMounted.current) setConnection("");
    } catch {
      if (request === refreshRequest.current && identityMounted.current) setConnection(failure);
    }
  }, [refresh, busyRef, identityMounted]);

  const refreshPrices = useCallback(() => {
    void refreshInBackground("Non è stato possibile aggiornare i prezzi del gruppo.");
  }, [refreshInBackground]);

  useEffect(() => {
    if (!activeId) return;
    void refreshInBackground(interrupted);
    return cancelRefresh;
  }, [activeId, refreshVersion, refreshInBackground, cancelRefresh]);

  function flushRefresh() {
    if (!refreshQueued.current || !identityMounted.current) return;
    refreshQueued.current = false;
    void refreshInBackground(interrupted);
  }

  return { connection, setConnection, refresh, refreshPrices, cancelRefresh, flushRefresh };
}
