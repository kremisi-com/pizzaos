"use client";

import { getClientThemeStyleVariables } from "@pizzaos/brand";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StoreThemeContext, type ClientThemeStore } from "../features/identity";
import { createIndividualApi } from "./api/individual-api";
import { readSharedCartDraft, readSharedCartStoreId } from "./shared-cart-bootstrap";
import { usePilotUpdates } from "./use-pilot-updates";
import { useOptionalOrderingData } from "./ordering-data";

/** Apply the active store theme to body so navigation and modal portals share it. */
export function ClientThemeProvider({ initialStore, enabled, children }: { initialStore?: ClientThemeStore; enabled: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const data = useOptionalOrderingData();
  const api = useMemo(() => data?.individual ?? createIndividualApi(), [data]);
  const [store, setStore] = useState<ClientThemeStore | undefined>(initialStore);
  const [revision, setRevision] = useState(0);
  const previousPath = useRef(pathname);
  const owner = useRef<{ token: symbol; store: ClientThemeStore | null } | null>(null);
  const publish = useCallback((next: ClientThemeStore | null) => {
    const token = Symbol();
    owner.current = { token, store: next };
    setStore(next ?? initialStore);
    return () => { if (owner.current?.token === token) { owner.current = null; setStore(initialStore); } };
  }, [initialStore]);
  usePilotUpdates(enabled && store ? [{ kind: "public-store", id: store.id }] : [], () => setRevision(value => value + 1));
  useEffect(() => {
    if (!enabled) { setStore(undefined); return; }
    if (pathname === "/accesso" && !initialStore) { setStore(undefined); return; }
    let alive = true;
    const source = owner.current;
    // Features publish their loaded catalog; pages without one resolve the same store hint.
    if (!data && !owner.current && previousPath.current !== pathname) setStore(initialStore);
    previousPath.current = pathname;
    void api.stores().then(async stores => {
      const queryStore = new URLSearchParams(window.location.search).get("sede");
      const hint = source?.store?.id ?? initialStore?.id ?? queryStore ?? readSharedCartDraft()?.storeId ?? readSharedCartStoreId();
      const selected = stores.find(candidate => candidate.id === hint) ?? (initialStore || queryStore ? undefined : stores[0]);
      if (!selected) return undefined;
      return api.catalog(selected.id);
    }).then(next => { if (alive && owner.current === source) setStore(next); }).catch(() => { /* Keep the same-store theme during a transient catalog failure. */ });
    return () => { alive = false; };
  }, [api, data, enabled, initialStore, pathname, revision]);
  useLayoutEffect(() => {
    const variables = getClientThemeStyleVariables(enabled ? store?.clientPalette : null);
    for (const [key, value] of Object.entries(variables)) document.body.style.setProperty(key, value);
    return () => {
      for (const [key, value] of Object.entries(getClientThemeStyleVariables())) document.body.style.setProperty(key, value);
    };
  }, [enabled, store]);
  return <StoreThemeContext.Provider value={enabled ? publish : null}>{children}</StoreThemeContext.Provider>;
}
