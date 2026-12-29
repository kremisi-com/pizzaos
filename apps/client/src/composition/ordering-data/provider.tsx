"use client";

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { createIndividualApi } from "../api/individual-api";
import { createGroupOrderingApi } from "../api/group-ordering-api";
import { createOrderingData, type OrderingData } from "./resources";

const Context = createContext<OrderingData | null>(null);

export function OrderingDataProvider({ enabled, children, sandboxActor }: { enabled: boolean; children: ReactNode; sandboxActor?: string }) {
  const [retired, setRetired] = useState(false);
  const [documentActor] = useState(sandboxActor);
  const data = useMemo(() => createOrderingData({ individual: createIndividualApi(), groups: createGroupOrderingApi() },
    documentActor ? { actorId: documentActor, onChange: () => setRetired(true) } : undefined), [documentActor]);
  useEffect(() => {
    if (!enabled) { data.reset(); return; }
    const reconcile = () => {
      if (document.visibilityState === "hidden") return;
      data.invalidate();
      void data.individual.session().catch(() => { /* Consumers retain their explicit error/retry states. */ });
    };
    window.addEventListener("focus", reconcile); window.addEventListener("online", reconcile);
    document.addEventListener("visibilitychange", reconcile);
    return () => {
      window.removeEventListener("focus", reconcile); window.removeEventListener("online", reconcile);
      document.removeEventListener("visibilitychange", reconcile);
    };
  }, [data, enabled]);
  if (retired || documentActor !== sandboxActor) return <a href="/">Controlla la sessione</a>;
  return <Context.Provider value={enabled ? data : null}>{children}</Context.Provider>;
}

export function useOptionalOrderingData() { return useContext(Context); }

/** Isolated fallback keeps standalone contract tests and compositions independent of the root layout. */
export function useOrderingData() {
  const shared = useOptionalOrderingData();
  const local = useMemo(() => shared ?? createOrderingData({ individual: createIndividualApi(), groups: createGroupOrderingApi() }), [shared]);
  useSyncExternalStore(local.subscribeSession, local.getSessionEpoch, () => 0);
  return local;
}
