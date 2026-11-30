"use client";

import type { UpdateScope, UpdateSignal, UpdatesState } from "@pizzaos/domain";
import { useUpdates, type LiveSubscription } from "@pizzaos/realtime";
import { useCallback, useState } from "react";

export function usePilotUpdates(scopes: readonly UpdateScope[], changed: (signals: readonly UpdateSignal[]) => void) {
  const [state, setState] = useState<UpdatesState>("connecting");
  const key = JSON.stringify(scopes);
  const authorize = useCallback(async (): Promise<LiveSubscription> => {
    const response = await fetch("/api/pilot/v1/pilot/realtime/subscriptions", {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ scopes: JSON.parse(key) }),
    });
    if (!response.ok) throw Object.assign(new Error("Aggiornamenti temporaneamente non disponibili."), { status: response.status });
    return response.json() as Promise<LiveSubscription>;
  }, [key]);
  useUpdates({ authorize, enabled: scopes.length > 0, onChange: changed, onState: setState, onRefresh: () => changed([]) });
  return state;
}

export function updatesMessage(state: UpdatesState) {
  return state === "live" ? "" : state === "connecting" ? "Connessione agli aggiornamenti in corso"
    : "Aggiornamenti interrotti. Riprovo al ritorno della connessione.";
}
