"use client";

import { PizzaLoading } from "@/features/loading";
import { useStoreClientTheme } from "../features/identity";
import type { IndividualStore } from "@pizzaos/domain";
import { useEffect, useMemo, useState } from "react";
import { StoreInformationScreen } from "../features/store-information";
import { createIndividualApi } from "./api/individual-api";
import styles from "./store-information-shell.module.css";

export function StoreInformationShell({ storeId }: { storeId?: string }) {
  const api = useMemo(() => createIndividualApi(), []);
  const [store, setStore] = useState<IndividualStore | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "empty" | "missing" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setState("loading");
    void api.stores().then(async stores => {
      const selected = storeId !== undefined ? stores.find(candidate => candidate.id === storeId) : stores[0];
      if (!selected) { if (alive) setState(storeId !== undefined ? "missing" : "empty"); return; }
      const catalog = await api.catalog(selected.id);
      if (alive) { setStore(catalog); setState("ready"); }
    }).catch(() => { if (alive) setState("error"); });
    return () => { alive = false; };
  }, [api, storeId, attempt]);
  useStoreClientTheme(state === "ready" ? store : null);
  if (state === "ready" && store) return <StoreInformationScreen store={store} />;
  return <main className={styles.page}>
    <a className={styles.back} href="/ordina#il-menu">← Torna al menu</a>
    <h1>Informazioni sul locale</h1>
    <div className={styles.status}>
      {state === "loading" && <PizzaLoading label="Caricamento delle informazioni…" />}
      {state === "empty" && <p>Nessuna sede disponibile.</p>}
      {state === "missing" && <p>La sede richiesta non è disponibile.</p>}
      {state === "error" && <><p role="alert">Non è stato possibile caricare le informazioni del locale.</p><button type="button" onClick={() => setAttempt(value => value + 1)}>Riprova</button></>}
    </div>
  </main>;
}
